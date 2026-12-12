'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, localMs } = require('./helpers');

const D = '2026-12-07';

async function setup() {
  const s = await start();
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Tran Van B', 300000);
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: D } });
  return { s, mgr, emp };
}
const salaryOf = async (s, emp) => (await s.api('GET', `/api/salary?from=${D}&to=${D}`, { token: emp.token })).body.total;

test('quên chấm công ra: quản lý bổ sung giờ ra, tính lại về sớm và lương, có lịch sử sửa', async (t) => {
  const { s, mgr, emp } = await setup();
  t.after(s.close);
  s.clock.ms = localMs(D, '07:00');
  await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } });
  s.clock.ms = localMs(D, '21:00'); // quá hạn chấm công ra
  const late = await s.api('POST', '/api/attendance/scan', { token: emp.token, body: { token: await s.qr(mgr) } });
  assert.notEqual(late.status, 200);

  const att = (await s.api('GET', `/api/attendance?from=${D}&to=${D}`, { token: mgr })).body.attendance[0];
  assert.equal(att.check_out_at, null);
  assert.equal(att.edited, false);

  const noReason = await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_out: '11:30' } });
  assert.equal(noReason.status, 400);
  const fix = await s.api('PATCH', `/api/attendance/${att.id}`, {
    token: mgr,
    body: { check_out: '11:30', reason: 'Quên chấm công ra, trưởng ca xác nhận' },
  });
  assert.equal(fix.status, 200);
  assert.equal(fix.body.attendance.check_out_at, new Date(localMs(D, '11:30')).toISOString());
  assert.equal(fix.body.attendance.early_leave_minutes, 30);
  assert.equal(fix.body.attendance.late_minutes, 60);
  assert.equal(fix.body.attendance.edited, true);
  // giờ vào giữ nguyên giờ gốc của máy chủ
  assert.equal(fix.body.attendance.check_in_at, att.check_in_at);
  // 07:00 -> 11:30 = 4 giờ 30 phút x 300.000
  assert.equal(await salaryOf(s, emp), 1350000);

  const hist = await s.api('GET', `/api/attendance/${att.id}/history`, { token: mgr });
  assert.equal(hist.body.history.length, 1);
  assert.equal(hist.body.history[0].action, 'update');
  assert.equal(hist.body.history[0].old_check_out_at, null);
  assert.equal(hist.body.history[0].edited_by_code, 'QL0001');
  assert.match(hist.body.history[0].reason, /Quên chấm công ra/);

  // sửa giờ vào sớm hơn (nhân viên có mặt từ 06:00) -> hết đi muộn, lương tăng
  const fix2 = await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_in: '06:00', reason: 'Camera hỏng lúc vào' } });
  assert.equal(fix2.body.attendance.late_minutes, 0);
  assert.equal(await salaryOf(s, emp), 1650000);
  assert.equal((await s.api('GET', `/api/attendance/${att.id}/history`, { token: mgr })).body.history.length, 2);

  // không đổi gì, giờ ra trước giờ vào, sai định dạng, không tồn tại
  assert.equal((await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_in: '06:00', reason: 'x' } })).status, 400);
  assert.equal((await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_out: '05:00', reason: 'x' } })).status, 400);
  assert.equal((await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_out: '25:00', reason: 'x' } })).status, 400);
  assert.equal((await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { reason: 'x' } })).status, 400);
  assert.equal((await s.api('PATCH', '/api/attendance/9999', { token: mgr, body: { check_out: '11:00', reason: 'x' } })).status, 404);
  // nhân viên không tự sửa được
  assert.equal((await s.api('PATCH', `/api/attendance/${att.id}`, { token: emp.token, body: { check_out: '12:00', reason: 'x' } })).status, 403);
  assert.equal((await s.api('GET', `/api/attendance/${att.id}/history`, { token: emp.token })).status, 403);
});

test('bổ sung chấm công cho ca đã xếp lịch mà nhân viên không quét được', async (t) => {
  const { s, mgr, emp } = await setup();
  t.after(s.close);
  s.clock.ms = localMs(D, '13:00');
  const body = { user_id: emp.employee.id, shift_id: 1, work_date: D, check_in: '06:10', check_out: '11:30', reason: 'Điện thoại hết pin' };

  const created = await s.api('POST', '/api/attendance', { token: mgr, body });
  assert.equal(created.status, 201);
  assert.equal(created.body.attendance.late_minutes, 10);
  assert.equal(created.body.attendance.early_leave_minutes, 30);
  assert.equal(created.body.attendance.edited, true);
  // 06:10 -> 11:30 = 5 giờ 20 phút
  assert.equal(await salaryOf(s, emp), 1600000);
  const hist = (await s.api('GET', `/api/attendance/${created.body.attendance.id}/history`, { token: mgr })).body.history;
  assert.equal(hist[0].action, 'create');

  // đã có thì không thêm lần nữa
  assert.equal((await s.api('POST', '/api/attendance', { token: mgr, body })).body.code, 'ALREADY_EXISTS');
  // không có lịch ca đó
  const noSched = await s.api('POST', '/api/attendance', { token: mgr, body: { ...body, shift_id: 2 } });
  assert.equal(noSched.status, 409);
  assert.equal(noSched.body.code, 'NOT_SCHEDULED');
  // giờ ở tương lai, thiếu lý do, giờ ra trước giờ vào, sai ngày
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 3, work_date: D } });
  assert.equal((await s.api('POST', '/api/attendance', { token: mgr, body: { ...body, shift_id: 3, check_in: '18:00', check_out: '22:00' } })).status, 400);
  assert.equal((await s.api('POST', '/api/attendance', { token: mgr, body: { ...body, shift_id: 3, check_in: '10:00', check_out: null, reason: '' } })).status, 400);
  assert.equal((await s.api('POST', '/api/attendance', { token: mgr, body: { ...body, shift_id: 3, check_in: '10:00', check_out: '09:00' } })).status, 400);
  assert.equal((await s.api('POST', '/api/attendance', { token: mgr, body: { ...body, work_date: '2026-02-30' } })).status, 400);
  // chỉ có giờ vào (chưa ra) là hợp lệ
  const onlyIn = await s.api('POST', '/api/attendance', { token: mgr, body: { ...body, shift_id: 3, check_in: '12:30', check_out: null } });
  assert.equal(onlyIn.status, 201);
  assert.equal(onlyIn.body.attendance.check_out_at, null);
  // nhân viên không tự bổ sung được
  assert.equal((await s.api('POST', '/api/attendance', { token: emp.token, body })).status, 403);
});

test('đăng nhập app bằng tài khoản kiosk: báo rõ phải đăng nhập ở trang kiosk', async (t) => {
  const { s, mgr } = await setup();
  t.after(s.close);
  const k = await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'Quầy' } });
  const r = await s.api('POST', '/api/auth/login', { body: { employee_code: 'kiosk01', password: k.body.initial_password } });
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'KIOSK_ACCOUNT');
  assert.match(r.body.error, /\/kiosk\//);
  // mã không tồn tại vẫn là thông báo chung
  assert.equal((await s.api('POST', '/api/auth/login', { body: { employee_code: 'KIOSK99', password: 'x' } })).body.code, 'BAD_CREDENTIALS');
});
