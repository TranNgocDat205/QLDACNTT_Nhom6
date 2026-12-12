'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { start, localMs } = require('./helpers');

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

