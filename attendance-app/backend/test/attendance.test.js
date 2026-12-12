'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { issueQrToken, verifyQrToken } = require('../src/modules/attendance/qr');
const { start, localMs } = require('./helpers');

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

