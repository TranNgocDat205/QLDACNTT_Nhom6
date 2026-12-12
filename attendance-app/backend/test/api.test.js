'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { issueQrToken, verifyQrToken } = require('../src/qr');

const TZ = 7 * 3600000;
const localMs = (date, hm) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi, s = 0] = hm.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h, mi, s) - TZ;
};

async function start(extra = {}) {
  const db = openDb(':memory:');
  const clock = { ms: localMs('2026-12-07', '08:00') };
  const app = createApp({ db, jwtSecret: 'test-secret', now: () => clock.ms, loginRateLimit: false, ...extra });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function api(method, path, { token, body } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  // quản lý đầu tiên, giống seed.js
  db.prepare(
    "INSERT INTO users (employee_code, full_name, role, password_hash, must_change_password) VALUES ('QL0001','Quan Ly','manager',?,1)",
  ).run(bcrypt.hashSync('TempPass123', 4));

  async function managerToken() {
    const login = await api('POST', '/api/auth/login', { body: { employee_code: 'QL0001', password: 'TempPass123' } });
    const ch = await api('POST', '/api/auth/change-password', {
      token: login.body.token,
      body: { old_password: 'TempPass123', new_password: 'ManagerPass99' },
    });
    return ch.body.token;
  }

  async function newEmployee(mgr, fullName = 'Tran Van B', hourlyRate = 300000) {
    const created = await api('POST', '/api/employees', { token: mgr, body: { full_name: fullName, hourly_rate: hourlyRate } });
    assert.equal(created.status, 201);
    const { employee, initial_password } = created.body;
    const login = await api('POST', '/api/auth/login', {
      body: { employee_code: employee.employee_code, password: initial_password },
    });
    const ch = await api('POST', '/api/auth/change-password', {
      token: login.body.token,
      body: { old_password: initial_password, new_password: 'EmployeePass1' },
    });
    return { employee, token: ch.body.token, initial_password };
  }

  async function qr(mgr) {
    const r = await api('GET', '/api/qr/current', { token: mgr });
    return r.body.token;
  }

  return { db, clock, api, managerToken, newEmployee, qr, close: () => server.close() };
}

test('đăng nhập: sai mật khẩu bị từ chối, quản lý phải đổi mật khẩu trước khi dùng API khác', async (t) => {
  const s = await start();
  t.after(s.close);
  const bad = await s.api('POST', '/api/auth/login', { body: { employee_code: 'QL0001', password: 'sai' } });
  assert.equal(bad.status, 401);
  const none = await s.api('POST', '/api/auth/login', { body: { employee_code: 'KHONGCO', password: 'x' } });
  assert.equal(none.status, 401);
  assert.equal(none.body.error, bad.body.error); // không lộ mã nào tồn tại

  const login = await s.api('POST', '/api/auth/login', { body: { employee_code: 'ql0001', password: 'TempPass123' } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.must_change_password, true);

  const blocked = await s.api('GET', '/api/employees', { token: login.body.token });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');

  const weak = await s.api('POST', '/api/auth/change-password', {
    token: login.body.token,
    body: { old_password: 'TempPass123', new_password: 'short' },
  });
  assert.equal(weak.status, 400);

  const ok = await s.api('POST', '/api/auth/change-password', {
    token: login.body.token,
    body: { old_password: 'TempPass123', new_password: 'ManagerPass99' },
  });
  assert.equal(ok.status, 200);
  // token cũ bị vô hiệu sau khi đổi mật khẩu
  assert.equal((await s.api('GET', '/api/me', { token: login.body.token })).status, 401);
  assert.equal((await s.api('GET', '/api/employees', { token: ok.body.token })).status, 200);
});

test('quản lý tạo nhân viên: mã NV + 8 số tự tăng, mật khẩu ngẫu nhiên, bắt buộc đổi lần đầu', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();

  const a = await s.api('POST', '/api/employees', { token: mgr, body: { full_name: 'A', hourly_rate: 250000 } });
  assert.equal(a.status, 201);
  assert.equal(a.body.employee.employee_code, 'NV23806001');
  assert.ok(a.body.initial_password.length >= 10);
  assert.notEqual(a.body.initial_password, a.body.employee.employee_code);
  assert.equal('password_hash' in a.body.employee, false);
  assert.equal(JSON.stringify(a.body.employee).includes(a.body.initial_password), false);

  const b = await s.api('POST', '/api/employees', { token: mgr, body: { full_name: 'B' } });
  assert.equal(b.body.employee.employee_code, 'NV23806002');

  const dup = await s.api('POST', '/api/employees', { token: mgr, body: { full_name: 'C', employee_code: 'NV23806001' } });
  assert.equal(dup.status, 409);
  const badFmt = await s.api('POST', '/api/employees', { token: mgr, body: { full_name: 'C', employee_code: 'ABC' } });
  assert.equal(badFmt.status, 400);
  const badRate = await s.api('POST', '/api/employees', { token: mgr, body: { full_name: 'C', hourly_rate: -5 } });
  assert.equal(badRate.status, 400);
  const floatRate = await s.api('POST', '/api/employees', { token: mgr, body: { full_name: 'C', hourly_rate: 1.5 } });
  assert.equal(floatRate.status, 400);

  // nhân viên đăng nhập bằng mật khẩu cấp, bị chặn tới khi đổi
  const login = await s.api('POST', '/api/auth/login', {
    body: { employee_code: 'NV23806001', password: a.body.initial_password },
  });
  assert.equal(login.status, 200);
  assert.equal((await s.api('GET', '/api/schedules', { token: login.body.token })).body.code, 'PASSWORD_CHANGE_REQUIRED');
  // mật khẩu mới không được trùng mã nhân viên
  const sameAsCode = await s.api('POST', '/api/auth/change-password', {
    token: login.body.token,
    body: { old_password: a.body.initial_password, new_password: 'nv23806001' },
  });
  assert.equal(sameAsCode.status, 400);
});

test('phân quyền: nhân viên không gọi được API quản lý và chỉ thấy dữ liệu của mình', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const e1 = await s.newEmployee(mgr, 'E1');
  const e2 = await s.newEmployee(mgr, 'E2');

  assert.equal((await s.api('GET', '/api/employees', { token: e1.token })).status, 403);
  assert.equal((await s.api('GET', '/api/qr/current', { token: e1.token })).status, 403);
  assert.equal(
    (await s.api('PUT', `/api/salary/${e1.employee.id}/2026-12-07`, { token: e1.token, body: { amount: 9999999 } })).status,
    403,
  );
  assert.equal((await s.api('GET', '/api/employees')).status, 401);

  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: e1.employee.id, shift_id: 1, work_date: '2026-12-07' } });
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: e2.employee.id, shift_id: 2, work_date: '2026-12-07' } });

  // nhân viên 1 cố xem lịch của nhân viên 2 qua user_id: vẫn chỉ thấy của mình
  const mine = await s.api('GET', `/api/schedules?user_id=${e2.employee.id}`, { token: e1.token });
  assert.equal(mine.body.schedules.length, 1);
  assert.equal(mine.body.schedules[0].user_id, e1.employee.id);
  assert.equal(mine.body.schedules[0].shift_name, 'Ca sáng');

  const all = await s.api('GET', '/api/schedules', { token: mgr });
  assert.equal(all.body.schedules.length, 2);
});

test('QR: chỉ có khi trong giờ ca, đổi theo thời gian, hết hạn và giả mạo bị từ chối', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr);
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: '2026-12-07' } });

  s.clock.ms = localMs('2026-12-07', '02:00');
  const off = await s.api('GET', '/api/qr/current', { token: mgr });
  assert.equal(off.body.token, null);
  assert.equal(off.body.active_shifts.length, 0);

  s.clock.ms = localMs('2026-12-07', '07:00:00');
  const first = await s.qr(mgr);
  assert.match(first, /^ATT1\.\d+\./);
  s.clock.ms += 31000;
  const second = await s.qr(mgr);
  assert.notEqual(first, second);

  // token cũ (1 cửa sổ trước) còn hợp lệ, cũ hơn nữa thì không
  assert.equal((await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: first } })).status, 200);
  s.clock.ms += 5 * 60000;
  const stale = await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: first } });
  assert.equal(stale.status, 400);
  assert.equal(stale.body.code, 'QR_INVALID');

  for (const bad of ['', 'abc', 'ATT1.1.x', null, 123, `${second.slice(0, -2)}xx`]) {
    const r = await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: bad } });
    assert.equal(r.status, 400, `token ${JSON.stringify(bad)}`);
  }
  // quản lý không chấm công được
  const asMgr = await s.api('POST', '/api/attendance/scan', { token: mgr, body: { token: await s.qr(mgr) } });
  assert.equal(asMgr.status, 403);
});

test('chấm công vào/ra: lương theo giờ trong khung ca, đi muộn, về sớm, chống quét đúp', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'B', 320000); // 320.000 đ/giờ
  const date = '2026-12-07';
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: date } });

  const scan = async (hm) => {
    s.clock.ms = localMs(date, hm);
    return s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } });
  };

  // 05:00: chưa tới giờ mở ca nên server không phát QR
  s.clock.ms = localMs(date, '05:00');
  assert.equal((await s.api('GET', '/api/qr/current', { token: mgr })).body.token, null);

  // 13:00: QR còn phát (cho chấm công ra) nhưng đã quá giờ chấm công vào ca sáng
  const tooLate = await scan('13:00');
  assert.equal(tooLate.status, 403);
  assert.equal(tooLate.body.code, 'OUT_OF_WINDOW');

  const inn = await scan('06:10:00');
  assert.equal(inn.status, 200);
  assert.equal(inn.body.action, 'check_in');
  assert.equal(inn.body.late_minutes, 10);
  assert.equal(inn.body.shift.name, 'Ca sáng');

  const dbl = await scan('06:10:20');
  assert.equal(dbl.status, 409);
  assert.equal(dbl.body.code, 'TOO_SOON');

  // chưa chấm công ra thì chưa có lương
  const before = await s.api('GET', `/api/salary?from=${date}&to=${date}`, { token: emp.token });
  assert.equal(before.body.days.length, 0);

  const out = await scan('11:00');
  assert.equal(out.status, 200);
  assert.equal(out.body.action, 'check_out');
  assert.equal(out.body.early_leave_minutes, 60);

  const again = await scan('11:30');
  assert.equal(again.status, 403);

  const att = await s.api('GET', `/api/attendance?from=${date}&to=${date}`, { token: emp.token });
  assert.equal(att.body.attendance.length, 1);
  assert.equal(att.body.attendance[0].late_minutes, 10);
  assert.ok(att.body.attendance[0].check_out_at);

  // 06:10 -> 11:00 = 4 giờ 50 phút = 17400 giây; 320000 * 17400 / 3600 = 1546666.67 -> làm tròn 1546667
  const sal = await s.api('GET', `/api/salary?from=${date}&to=${date}`, { token: emp.token });
  assert.deepEqual(
    sal.body.days.map((d) => [d.work_date, d.amount]),
    [[date, 1546667]],
  );
  assert.equal(sal.body.days[0].note, 'Tự tính: 4 giờ 50 phút');
  assert.equal(sal.body.total, 1546667);
});

test('lương theo giờ: giờ ngoài khung ca không được tính', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'B', 100000);
  const date = '2026-12-07';
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: date } });
  const scan = async (hm) => {
    s.clock.ms = localMs(date, hm);
    return (await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } })).body;
  };
  assert.equal((await scan('05:45')).action, 'check_in'); // vào sớm 15 phút
  assert.equal((await scan('12:30')).action, 'check_out'); // ra muộn 30 phút
  const sal = await s.api('GET', `/api/salary?from=${date}&to=${date}`, { token: emp.token });
  assert.equal(sal.body.days[0].amount, 600000); // chỉ tính 06:00-12:00 = 6 giờ
  assert.equal(sal.body.days[0].note, 'Tự tính: 6 giờ 0 phút');
});

test('chấm công: không có lịch thì từ chối; hai ca trong ngày cộng dồn vào một khoản lương ngày', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'B', 300000);
  const date = '2026-12-07';

  s.clock.ms = localMs(date, '08:00');
  const none = await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } });
  assert.equal(none.status, 403);
  assert.equal(none.body.code, 'NOT_SCHEDULED');

  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_dates: [date] } });
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 2, work_dates: [date] } });

  const scan = async (hm) => {
    s.clock.ms = localMs(date, hm);
    return (await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } })).body;
  };
  assert.equal((await scan('06:00')).action, 'check_in');
  assert.equal((await scan('12:00')).action, 'check_out');
  const c = await scan('12:20');
  assert.equal(c.action, 'check_in');
  assert.equal(c.shift.name, 'Ca chiều');
  assert.equal(c.late_minutes, 20);
  assert.equal((await scan('18:00')).action, 'check_out');

  // 6 giờ + 5 giờ 40 phút = 11 giờ 40 phút; 300000 * 11,6667 = 3.500.000
  const sal = await s.api('GET', `/api/salary?from=${date}&to=${date}`, { token: emp.token });
  assert.equal(sal.body.days.length, 1);
  assert.equal(sal.body.total, 3500000);
});

test('lương: quản lý sửa tay được giữ nguyên, nhân viên thấy giá trị mới, có nhật ký sửa', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'B', 300000);
  const date = '2026-12-07';
  for (const shift_id of [1, 2]) {
    await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id, work_date: date } });
  }
  const scan = async (hm) => {
    s.clock.ms = localMs(date, hm);
    return (await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } })).body;
  };
  await scan('06:00');
  await scan('08:00'); // 2 giờ * 300000 = 600000 tự tính
  const auto = await s.api('GET', `/api/salary?from=${date}&to=${date}`, { token: emp.token });
  assert.equal(auto.body.days[0].amount, 600000);

  const edit = await s.api('PUT', `/api/salary/${emp.employee.id}/${date}`, {
    token: mgr,
    body: { amount: 700000, note: 'Thưởng chuyên cần' },
  });
  assert.equal(edit.status, 200);
  // đổi mức lương giờ về sau không làm đổi ngày đã tính
  await s.api('PATCH', `/api/employees/${emp.employee.id}`, { token: mgr, body: { hourly_rate: 999000 } });

  // chấm công tiếp ca chiều: hệ thống tính lại nhưng không được đè lên giá trị quản lý đã sửa
  assert.equal((await scan('12:00')).action, 'check_in');
  assert.equal((await scan('14:00')).action, 'check_out');
  const sal = await s.api('GET', `/api/salary?from=${date}&to=${date}`, { token: emp.token });
  assert.equal(sal.body.days[0].amount, 700000);
  assert.equal(sal.body.days[0].note, 'Thưởng chuyên cần');

  // quản lý bù lương cho ngày chưa có bản ghi
  const extra = await s.api('PUT', `/api/salary/${emp.employee.id}/2026-12-08`, { token: mgr, body: { amount: 100000 } });
  assert.equal(extra.status, 200);
  const month = await s.api('GET', '/api/salary?from=2026-12-01&to=2026-12-31', { token: emp.token });
  assert.equal(month.body.total, 800000);

  for (const amount of [-1, 1.5, '100', null, 2e9]) {
    const r = await s.api('PUT', `/api/salary/${emp.employee.id}/${date}`, { token: mgr, body: { amount } });
    assert.equal(r.status, 400, `amount ${JSON.stringify(amount)}`);
  }
  assert.equal(
    (await s.api('PUT', `/api/salary/${emp.employee.id}/2026-02-30`, { token: mgr, body: { amount: 1 } })).status,
    400,
  );

  const audit = await s.api('GET', '/api/salary/audit?from=2026-12-01&to=2026-12-31', { token: mgr });
  assert.equal(audit.body.audit.length, 2);
  const first = audit.body.audit.find((a) => a.work_date === date);
  assert.equal(first.old_amount, 600000);
  assert.equal(first.new_amount, 700000);
  assert.equal(first.edited_by_code, 'QL0001');
  assert.equal((await s.api('GET', '/api/salary/audit', { token: emp.token })).status, 403);
});

test('migration: DB cũ dùng daily_rate được đổi sang hourly_rate và đặt về 0', () => {
  const Database = require('better-sqlite3');
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'att-')), 'old.db');
  const old = new Database(file);
  old.exec(`CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, employee_code TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL,
    role TEXT NOT NULL, password_hash TEXT NOT NULL, must_change_password INTEGER NOT NULL DEFAULT 1,
    daily_rate INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO users (employee_code, full_name, role, password_hash, daily_rate) VALUES ('NV23806001','A','employee','x',300000);`);
  old.close();
  const db = openDb(file);
  const row = db.prepare('SELECT * FROM users').get();
  assert.equal(row.hourly_rate, 0);
  assert.equal('daily_rate' in row, false);
  db.close();
});

test('bảng chấm công trực tiếp: quản lý thấy người vừa chấm công, nhân viên nhận tên khi thành công', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const e1 = await s.newEmployee(mgr, 'Nguyen An');
  const e2 = await s.newEmployee(mgr, 'Le Binh');
  const date = '2026-12-07';
  for (const e of [e1, e2]) {
    await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: e.employee.id, shift_id: 1, work_date: date } });
  }
  const scan = async (e, hm) => {
    s.clock.ms = localMs(date, hm);
    return s.api('POST', '/api/attendance/scan', { token: e.token, body: { token: await s.qr(mgr) } });
  };
  const live = async () => (await s.api('GET', '/api/attendance/live', { token: mgr })).body;

  s.clock.ms = localMs(date, '06:00');
  const l0 = await live();
  assert.equal(l0.scheduled, 2);
  assert.equal(l0.checked_in, 0);
  assert.deepEqual(l0.records, []);

  const r1 = await scan(e1, '06:00');
  assert.equal(r1.status, 200);
  assert.equal(r1.body.employee.full_name, 'Nguyen An');
  assert.equal(r1.body.employee.employee_code, e1.employee.employee_code);
  const l1 = await live();
  assert.equal(l1.checked_in, 1);
  assert.equal(l1.checked_out, 0);
  assert.equal(l1.records[0].full_name, 'Nguyen An');

  await scan(e2, '06:05');
  const l2 = await live();
  assert.deepEqual(l2.records.map((r) => r.full_name), ['Le Binh', 'Nguyen An']); // người vừa chấm ở đầu
  assert.equal(l2.records[0].late_minutes, 5);

  await scan(e1, '08:00'); // An chấm công ra: lên đầu bảng
  const l3 = await live();
  assert.equal(l3.records[0].full_name, 'Nguyen An');
  assert.ok(l3.records[0].check_out_at);
  assert.equal(l3.checked_out, 1);

  assert.equal((await s.api('GET', '/api/attendance/live', { token: e1.token })).status, 403);
  assert.equal((await s.api('GET', '/api/attendance/live')).status, 401);
});

test('khóa tài khoản và đặt lại mật khẩu vô hiệu hóa phiên đang dùng', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr);

  assert.equal((await s.api('GET', '/api/me', { token: emp.token })).status, 200);
  const reset = await s.api('POST', `/api/employees/${emp.employee.id}/reset-password`, { token: mgr });
  assert.equal(reset.status, 200);
  assert.equal((await s.api('GET', '/api/me', { token: emp.token })).status, 401);
  const relog = await s.api('POST', '/api/auth/login', {
    body: { employee_code: emp.employee.employee_code, password: reset.body.initial_password },
  });
  assert.equal(relog.body.user.must_change_password, true);

  await s.api('PATCH', `/api/employees/${emp.employee.id}`, { token: mgr, body: { active: false } });
  assert.equal((await s.api('GET', '/api/me', { token: relog.body.token })).status, 401);
  const denied = await s.api('POST', '/api/auth/login', {
    body: { employee_code: emp.employee.employee_code, password: reset.body.initial_password },
  });
  assert.equal(denied.status, 401);
});

test('định vị: ngoài bán kính bị từ chối, trong bán kính được chấm công', async (t) => {
  const s = await start({ geofence: { lat: 10.7769, lng: 106.7009, radiusMeters: 100 } });
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr);
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: '2026-12-07' } });
  s.clock.ms = localMs('2026-12-07', '06:00');
  const token = await s.qr(mgr);

  const noLoc = await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token } });
  assert.equal(noLoc.body.code, 'LOCATION_REQUIRED');
  const far = await s.api('POST', '/api/attendance/scan', {
    token: emp.token,
    body: { token, latitude: 10.79, longitude: 106.7 },
  });
  assert.equal(far.status, 403);
  assert.equal(far.body.code, 'OUT_OF_RANGE');
  const near = await s.api('POST', '/api/attendance/scan', {
    token: emp.token,
    body: { token, latitude: 10.7771, longitude: 106.7011 },
  });
  assert.equal(near.status, 200);
});

test('lịch/ngày: kiểm tra đầu vào và giới hạn khoảng ngày', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr);

  for (const body of [
    { user_id: emp.employee.id, shift_id: 1, work_date: '2026-13-01' },
    { user_id: emp.employee.id, shift_id: 1, work_date: 'hôm nay' },
    { user_id: emp.employee.id, shift_id: 99, work_date: '2026-12-07' },
    { user_id: 9999, shift_id: 1, work_date: '2026-12-07' },
  ]) {
    const r = await s.api('POST', '/api/schedules', { token: mgr, body });
    assert.ok([400, 404].includes(r.status), JSON.stringify(body));
  }
  assert.equal((await s.api('GET', '/api/schedules?from=2026-01-01&to=2026-12-31', { token: mgr })).status, 400);
  assert.equal((await s.api('GET', '/api/schedules?from=2026-12-10&to=2026-12-01', { token: mgr })).status, 400);

  // tạo lại cùng lịch không nhân đôi
  const body = { user_id: emp.employee.id, shift_id: 1, work_dates: ['2026-12-07', '2026-12-08'] };
  assert.equal((await s.api('POST', '/api/schedules', { token: mgr, body })).body.created, 2);
  assert.equal((await s.api('POST', '/api/schedules', { token: mgr, body })).body.created, 0);

  const list = await s.api('GET', '/api/schedules', { token: emp.token });
  const del = await s.api('DELETE', `/api/schedules/${list.body.schedules[0].id}`, { token: mgr });
  assert.equal(del.status, 204);
});

test('qr token: unit', () => {
  const now = Date.UTC(2026, 11, 7, 1, 0, 0);
  const { token } = issueQrToken('k1', now, 30);
  assert.ok(verifyQrToken('k1', token, now, 30));
  assert.ok(verifyQrToken('k1', token, now + 30000, 30));
  assert.ok(!verifyQrToken('k1', token, now + 60000, 30));
  assert.ok(!verifyQrToken('k2', token, now, 30));
  const [p, w, sg] = token.split('.');
  assert.ok(!verifyQrToken('k1', `${p}.${Number(w) + 1}.${sg}`, now + 30000, 30)); // sửa số cửa sổ
});
