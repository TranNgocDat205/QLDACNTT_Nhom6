'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, localMs } = require('./helpers');

const D = '2026-12-07';
const log = async (s, mgr, query = '') =>
  (await s.api('GET', `/api/audit-log?from=${D}&to=${D}${query}`, { token: mgr })).body;

test('nhật ký: ghi đăng nhập thành công và thất bại, không bao giờ lưu mật khẩu', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Nguyen Van A');
  await s.api('POST', '/api/auth/login', { body: { employee_code: emp.employee.employee_code, password: 'sai-mat-khau-123' } });
  await s.api('POST', '/api/auth/login', { body: { employee_code: 'nv99999999', password: 'bat-ky' } });

  const all = await log(s, mgr, '&category=auth');
  const logins = all.entries.filter((e) => e.action === 'auth.login');
  const ok = logins.filter((e) => e.success);
  const bad = logins.filter((e) => !e.success);
  assert.ok(ok.length >= 2, 'quản lý và nhân viên đăng nhập thành công');
  assert.equal(bad.length, 2);
  assert.ok(bad.every((e) => e.status === 401 && e.error_code === 'BAD_CREDENTIALS'));
  assert.ok(bad.some((e) => e.actor_code === 'NV99999999' && e.actor_id === null));
  assert.ok(bad.some((e) => e.actor_code === emp.employee.employee_code));
  assert.ok(ok.some((e) => e.actor_code === 'QL0001' && e.actor_role === 'manager' && e.actor_id));
  assert.equal(ok[0].action_label, 'Đăng nhập app');

  // không có mật khẩu, token, mật khẩu ban đầu ở bất kỳ đâu trong nhật ký
  const raw = JSON.stringify(s.db.prepare('SELECT * FROM audit_log').all());
  for (const secret of ['sai-mat-khau-123', 'bat-ky', 'TempPass123', 'ManagerPass99', 'EmployeePass1', emp.initial_password]) {
    assert.equal(raw.includes(secret), false, `lộ "${secret}"`);
  }
  assert.equal(/"password"|initial_password|token/.test(raw), false);
});

test('nhật ký: thao tác của quản lý có người làm, đối tượng, giá trị cũ; GET và đọc thông báo không bị ghi', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Le Thi C', 250000);
  const id = emp.employee.id;
  await s.api('PATCH', `/api/employees/${id}`, { token: mgr, body: { hourly_rate: 280000 } });
  await s.api('POST', `/api/employees/${id}/reset-password`, { token: mgr });
  const sch = await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: id, shift_id: 1, work_date: D } });
  const schedId = (await s.api('GET', `/api/schedules?from=${D}&to=${D}`, { token: mgr })).body.schedules[0].id;
  assert.equal(sch.status, 201);
  await s.api('DELETE', `/api/schedules/${schedId}`, { token: mgr });
  await s.api('PUT', '/api/shifts/1', { token: mgr, body: { start_time: '06:30', end_time: '12:00' } });
  await s.api('GET', '/api/employees', { token: mgr });
  await s.api('POST', '/api/notifications/read-all', { token: mgr });

  const { entries } = await log(s, mgr);
  const by = (a) => entries.find((e) => e.action === a);
  const create = by('employee.create');
  assert.equal(create.target_label, `${emp.employee.employee_code} Le Thi C`);
  assert.equal(create.subject_user_id, id);
  assert.deepEqual(create.details, { full_name: 'Le Thi C', hourly_rate: 250000 });
  const upd = by('employee.update');
  assert.equal(upd.details.hourly_rate, 280000);
  assert.equal(upd.details.old_hourly_rate, 250000);
  assert.equal(by('employee.reset_password').action_label, 'Cấp lại mật khẩu nhân viên');
  assert.equal(by('schedule.create').subject_user_id, id);
  // xóa lịch: vẫn biết đã xóa lịch của ai, ca nào, ngày nào
  assert.equal(by('schedule.delete').target_label, `${emp.employee.employee_code} Le Thi C, Ca sáng ngày ${D}`);
  const shift = by('shift.update');
  assert.equal(shift.details.old_start_time, '06:00');
  assert.equal(shift.details.start_time, '06:30');
  assert.ok(entries.every((e) => !e.action.startsWith('notification')));
  assert.equal(entries.filter((e) => e.action === 'auth.login').length, 2); // quản lý và nhân viên vừa tạo
  assert.ok(entries.every((e) => e.ip));
});

test('nhật ký: quét QR thất bại được ghi với mã lỗi, không lưu token QR hay vị trí; lọc và phân trang', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Pham D');
  const other = await s.newEmployee(mgr, 'Vo E');
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: D } });
  s.clock.ms = localMs(D, '06:05');
  const qr = await s.qr(mgr);
  await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: qr, latitude: 10.77, longitude: 106.7 } });
  await s.api('POST', '/api/attendance/scan', { token: other.token, body: { token: await s.qr(mgr) } }); // không có lịch
  await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: 'ATT1.gia.mao' } });

  const scans = (await log(s, mgr, '&action=attendance.scan')).entries;
  assert.equal(scans.length, 3);
  const okScan = scans.find((e) => e.success);
  assert.equal(okScan.details.result, 'check_in');
  assert.equal(okScan.details.shift, 'Ca sáng');
  assert.ok(scans.some((e) => !e.success && e.error_code === 'NOT_SCHEDULED' && e.actor_code === other.employee.employee_code));
  assert.ok(scans.some((e) => !e.success && e.error_code === 'QR_INVALID'));
  const raw = JSON.stringify(s.db.prepare('SELECT details FROM audit_log').all());
  assert.equal(raw.includes(qr), false);
  assert.equal(raw.includes('10.77') || raw.includes('106.7'), false);

  // lọc thất bại, theo nhân viên, tìm theo chữ
  assert.equal((await log(s, mgr, '&success=false')).entries.length, 2);
  const mine = (await log(s, mgr, `&user_id=${emp.employee.id}`)).entries;
  assert.ok(mine.length >= 3 && mine.every((e) => e.actor_id === emp.employee.id || e.subject_user_id === emp.employee.id));
  assert.ok((await log(s, mgr, '&q=Vo%20E')).entries.length >= 1);
  assert.equal((await log(s, mgr, '&q=%25')).entries.length, 0, 'ký tự % được hiểu là chữ, không phải đại diện');

  // phân trang
  const p1 = await log(s, mgr, '&limit=2');
  assert.equal(p1.entries.length, 2);
  assert.ok(p1.next_before_id);
  const p2 = await log(s, mgr, `&limit=2&before_id=${p1.next_before_id}`);
  assert.ok(p2.entries.every((e) => e.id < p1.next_before_id));

  // ngày khác thì không thấy
  assert.equal((await s.api('GET', '/api/audit-log?from=2026-12-08&to=2026-12-08', { token: mgr })).body.entries.length, 0);
  // chỉ quản lý được tra cứu
  assert.equal((await s.api('GET', '/api/audit-log', { token: emp.token })).status, 403);
  assert.equal((await s.api('GET', '/api/audit-log/actions', { token: emp.token })).status, 403);
  const cat = (await s.api('GET', '/api/audit-log/actions', { token: mgr })).body;
  assert.ok(cat.categories.some((c) => c.key === 'attendance'));
  assert.ok(cat.actions.some((a) => a.action === 'attendance.update'));
  assert.equal((await s.api('GET', `/api/audit-log?from=${D}&to=${D}&category=khong-co`, { token: mgr })).status, 400);
});

test('nhật ký: sửa chấm công, kiosk và đăng xuất trong giờ làm; không lưu khóa hay mật khẩu kiosk', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Tran F');
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: D } });
  s.clock.ms = localMs(D, '06:00');
  await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } });
  s.clock.ms = localMs(D, '08:00');
  await s.api('POST', '/api/auth/logout', { token: emp.token });
  s.clock.ms = localMs(D, '15:00');
  const att = (await s.api('GET', `/api/attendance?from=${D}&to=${D}`, { token: mgr })).body.attendance[0];
  await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_out: '12:00', reason: 'Quên chấm ra' } });
  const k = await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'Quầy' } });
  await s.api('POST', '/api/kiosk/login', { body: { account_code: 'KIOSK01', password: 'sai' } });
  const kl = await s.api('POST', '/api/kiosk/login', { body: { account_code: 'kiosk01', password: k.body.initial_password } });
  const dev = await s.api('POST', '/api/kiosk-devices', { token: mgr, body: { name: 'Cổng' } });

  const { entries } = await log(s, mgr);
  const logout = entries.find((e) => e.action === 'auth.logout');
  assert.equal(logout.details.during_work, true);
  assert.equal(logout.details.notified, 1);
  const edit = entries.find((e) => e.action === 'attendance.update');
  assert.equal(edit.details.reason, 'Quên chấm ra');
  assert.equal(edit.details.check_out, '12:00');
  assert.equal(edit.details.old_check_out_at, null);
  assert.match(edit.target_label, /Tran F, Ca sáng ngày 2026-12-07/);
  const klogs = entries.filter((e) => e.action === 'kiosk.login');
  assert.equal(klogs.length, 2);
  assert.ok(klogs.every((e) => e.actor_code === 'KIOSK01' && e.actor_role === 'kiosk'));
  assert.equal(entries.find((e) => e.action === 'kiosk_account.create').target_label, 'KIOSK01 Quầy');
  assert.equal(entries.find((e) => e.action === 'kiosk_device.create').target_label, 'Cổng');
  const raw = JSON.stringify(s.db.prepare('SELECT * FROM audit_log').all());
  for (const secret of [k.body.initial_password, kl.body.key, dev.body.key]) assert.equal(raw.includes(secret), false);
});
