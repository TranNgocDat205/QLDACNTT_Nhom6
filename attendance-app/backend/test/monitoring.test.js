'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { start, localMs } = require('./helpers');

const D = '2026-12-07';

async function setup() {
  const s = await start();
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Thai Dang Nguyen');
  // Ca sáng (06:00-12:00) hôm nay
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: D } });
  return { s, mgr, emp };
}

test('đăng xuất: ngoài giờ làm thì không cảnh báo, không thông báo nhưng vẫn ghi lịch sử', async (t) => {
  const { s, mgr, emp } = await setup();
  t.after(s.close);
  s.clock.ms = localMs(D, '05:00');
  const check = await s.api('GET', '/api/auth/logout-check', { token: emp.token });
  assert.equal(check.status, 200);
  assert.equal(check.body.warn, false);
  assert.equal(check.body.message, null);

  const out = await s.api('POST', '/api/auth/logout', { token: emp.token });
  assert.equal(out.status, 200);
  assert.equal(out.body.recorded, true);
  assert.equal(out.body.during_work, false);
  assert.equal(out.body.notified, 0);
  assert.equal((await s.api('GET', '/api/notifications', { token: mgr })).body.unread, 0);

  const ev = await s.api('GET', `/api/logout-events?from=${D}&to=${D}`, { token: mgr });
  assert.equal(ev.body.events.length, 1);
  assert.equal(ev.body.events[0].during_work, false);
});

test('đăng xuất trong giờ ca (chưa chấm công vào): cảnh báo nhân viên và báo quản lý giờ, ngày đăng xuất', async (t) => {
  const { s, mgr, emp } = await setup();
  t.after(s.close);
  s.clock.ms = localMs(D, '08:15');
  const check = await s.api('GET', '/api/auth/logout-check', { token: emp.token });
  assert.equal(check.body.warn, true);
  assert.equal(check.body.reason, 'during_shift');
  assert.equal(check.body.shift.name, 'Ca sáng');
  assert.match(check.body.message, /chưa chấm công vào/);
  assert.match(check.body.message, /08:15 ngày 07\/12\/2026/);

  const out = await s.api('POST', '/api/auth/logout', { token: emp.token });
  assert.equal(out.body.during_work, true);
  assert.equal(out.body.notified, 1);

  const list = await s.api('GET', '/api/notifications', { token: mgr });
  assert.equal(list.body.unread, 1);
  const n = list.body.notifications[0];
  assert.equal(n.type, 'logout_during_work');
  assert.equal(n.subject_code, emp.employee.employee_code);
  assert.match(n.body, /Thai Dang Nguyen/);
  assert.match(n.body, new RegExp(emp.employee.employee_code));
  assert.match(n.body, /đã đăng xuất lúc 08:15 ngày 07\/12\/2026/);
  assert.match(n.body, /Ca sáng \(06:00-12:00\)/);

  // bấm đăng xuất liên tục trong 5 phút không tạo thêm thông báo, nhưng vẫn ghi lịch sử
  s.clock.ms += 2 * 60000;
  assert.equal((await s.api('POST', '/api/auth/logout', { token: emp.token })).body.notified, 0);
  s.clock.ms += 4 * 60000;
  assert.equal((await s.api('POST', '/api/auth/logout', { token: emp.token })).body.notified, 1);
  assert.equal((await s.api('GET', '/api/notifications/unread-count', { token: mgr })).body.unread, 2);
  const ev = await s.api('GET', `/api/logout-events?from=${D}&to=${D}&user_id=${emp.employee.id}`, { token: mgr });
  assert.equal(ev.body.events.length, 3);
  assert.ok(ev.body.events.every((e) => e.during_work && e.reason === 'during_shift'));
});

test('đăng xuất khi đã chấm công vào mà chưa chấm ra, kể cả sau giờ ca; chấm ra rồi và hết ca thì không báo', async (t) => {
  const { s, mgr, emp } = await setup();
  t.after(s.close);
  s.clock.ms = localMs(D, '06:05');
  const scan = await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } });
  assert.equal(scan.body.action, 'check_in');

  s.clock.ms = localMs(D, '13:30'); // đã hết ca sáng nhưng chưa chấm công ra
  const check = await s.api('GET', '/api/auth/logout-check', { token: emp.token });
  assert.equal(check.body.reason, 'open_attendance');
  assert.match(check.body.message, /đã chấm công vào lúc 06:05 và chưa chấm công ra/);
  const out = await s.api('POST', '/api/auth/logout', { token: emp.token });
  assert.equal(out.body.notified, 1);
  const n = (await s.api('GET', '/api/notifications', { token: mgr })).body.notifications[0];
  assert.match(n.body, /đăng xuất lúc 13:30 ngày 07\/12\/2026/);
  assert.match(n.body, /chưa chấm công ra/);

  // quản lý bổ sung giờ ra -> hết "trong giờ làm"
  const att = (await s.api('GET', `/api/attendance?from=${D}&to=${D}`, { token: mgr })).body.attendance[0];
  await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_out: '12:00', reason: 'Quên chấm công ra' } });
  assert.equal((await s.api('GET', '/api/auth/logout-check', { token: emp.token })).body.warn, false);
});

test('đăng xuất trong giờ ca sau khi đã chấm công ra (về sớm) vẫn báo, với nội dung đúng', async (t) => {
  const { s, mgr, emp } = await setup();
  t.after(s.close);
  s.clock.ms = localMs(D, '06:00');
  await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } });
  s.clock.ms = localMs(D, '10:00');
  assert.equal((await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } })).body.action, 'check_out');
  s.clock.ms = localMs(D, '10:30');
  const check = await s.api('GET', '/api/auth/logout-check', { token: emp.token });
  assert.equal(check.body.reason, 'during_shift');
  assert.match(check.body.message, /đã chấm công ra lúc 10:00/);
});

test('thông báo: mọi quản lý đang hoạt động đều nhận; mỗi người chỉ thấy và đánh dấu được của mình', async (t) => {
  const { s, mgr, emp } = await setup();
  t.after(s.close);
  s.db.prepare(
    "INSERT INTO users (employee_code, full_name, role, password_hash, must_change_password) VALUES ('QL0002','Quan Ly 2','manager',?,0)",
  ).run(bcrypt.hashSync('Manager2Pass', 4));
  s.db.prepare(
    "INSERT INTO users (employee_code, full_name, role, password_hash, must_change_password, active) VALUES ('QL0003','Nghi Viec','manager',?,0,0)",
  ).run(bcrypt.hashSync('Manager3Pass', 4));
  const mgr2 = (await s.api('POST', '/api/auth/login', { body: { employee_code: 'QL0002', password: 'Manager2Pass' } })).body.token;

  s.clock.ms = localMs(D, '09:00');
  assert.equal((await s.api('POST', '/api/auth/logout', { token: emp.token })).body.notified, 2);

  const a = (await s.api('GET', '/api/notifications', { token: mgr })).body;
  const b = (await s.api('GET', '/api/notifications', { token: mgr2 })).body;
  assert.equal(a.unread, 1);
  assert.equal(b.unread, 1);
  // không đánh dấu được thông báo của người khác
  assert.equal((await s.api('POST', `/api/notifications/${b.notifications[0].id}/read`, { token: mgr })).status, 404);
  assert.equal((await s.api('POST', `/api/notifications/${a.notifications[0].id}/read`, { token: mgr })).status, 204);
  assert.equal((await s.api('GET', '/api/notifications/unread-count', { token: mgr })).body.unread, 0);
  assert.equal((await s.api('GET', '/api/notifications/unread-count', { token: mgr2 })).body.unread, 1);
  assert.equal((await s.api('POST', '/api/notifications/read-all', { token: mgr2 })).body.updated, 1);
  // nhân viên không có thông báo nào và không xem được lịch sử đăng xuất
  const own = (await s.api('GET', '/api/notifications', { token: emp.token })).body.notifications;
  assert.ok(own.every((n) => n.type !== 'logout_during_work'), 'nhân viên không thấy thông báo dành cho quản lý');
  assert.ok(own.some((n) => n.type === 'schedule_added'), 'nhân viên nhận thông báo lịch của mình (module H)');
  assert.equal((await s.api('GET', `/api/logout-events?from=${D}&to=${D}`, { token: emp.token })).status, 403);
  // quản lý đăng xuất không bị ghi, không gửi thông báo; chưa đăng nhập thì 401
  assert.equal((await s.api('POST', '/api/auth/logout', { token: mgr })).body.recorded, false);
  assert.equal((await s.api('POST', '/api/auth/logout')).status, 401);
  assert.equal((await s.api('GET', '/api/auth/logout-check')).status, 401);
});
