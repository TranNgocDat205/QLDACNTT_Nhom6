'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, localMs } = require('./helpers');

// Tuần 07-09/12/2026. "Bây giờ" là 09/12 lúc 10:00.
async function scenario() {
  const s = await start();
  const mgr = await s.managerToken();
  const a = await s.newEmployee(mgr, 'Nguyen A', 60000); // 1.000 đ/phút
  const b = await s.newEmployee(mgr, 'Tran B', 60000);
  const sched = (user, shift, date) => s.api('POST', '/api/schedules', { token: mgr, body: { user_id: user.employee.id, shift_id: shift, work_date: date } });
  const scan = async (user, date, hm) => {
    s.clock.ms = localMs(date, hm);
    return s.api('POST', '/api/attendance/scan', { token: user.token, body: { token: await s.qr(mgr) } });
  };
  // A: 07/12 ca sáng đúng giờ (06:00-12:00), 08/12 ca sáng muộn 15' và về sớm 30', 09/12 ca chiều (chưa tới)
  await sched(a, 1, '2026-12-07');
  await sched(a, 1, '2026-12-08');
  await sched(a, 2, '2026-12-09');
  // B: 07/12 ca sáng vắng, 08/12 ca chiều vào rồi quên chấm ra, 09/12 ca sáng đang làm (vào 06:10)
  await sched(b, 1, '2026-12-07');
  await sched(b, 2, '2026-12-08');
  await sched(b, 1, '2026-12-09');

  await scan(a, '2026-12-07', '06:00');
  await scan(a, '2026-12-07', '12:00');
  await scan(a, '2026-12-08', '06:15');
  await scan(a, '2026-12-08', '11:30');
  await scan(b, '2026-12-08', '12:00');
  await scan(b, '2026-12-09', '06:10');
  s.clock.ms = localMs('2026-12-09', '08:00');
  await s.api('POST', '/api/auth/logout', { token: b.token }); // đăng xuất trong giờ làm
  s.clock.ms = localMs('2026-12-09', '10:00');
  return { s, mgr, a, b };
}

test('báo cáo tổng hợp: số liệu từng nhân viên và tổng công ty', async (t) => {
  const { s, mgr, a, b } = await scenario();
  t.after(s.close);
  const r = await s.api('GET', '/api/reports/summary?from=2026-12-07&to=2026-12-09', { token: mgr });
  assert.equal(r.status, 200);
  const A = r.body.employees.find((e) => e.user_id === a.employee.id);
  const B = r.body.employees.find((e) => e.user_id === b.employee.id);

  assert.equal(A.scheduled, 3);
  assert.equal(A.attended, 2);
  assert.equal(A.absent, 0);
  assert.equal(A.upcoming, 1);
  assert.equal(A.late_count, 1);
  assert.equal(A.late_minutes, 15);
  assert.equal(A.early_count, 1);
  assert.equal(A.early_minutes, 30);
  assert.equal(A.forgot_checkout, 0);
  assert.equal(A.worked_minutes, 360 + 315); // 6 giờ + 5 giờ 15 phút
  assert.equal(A.salary, 675000);
  assert.equal(A.attendance_rate, 100);

  assert.equal(B.scheduled, 3);
  assert.equal(B.attended, 2);
  assert.equal(B.absent, 1);
  assert.equal(B.upcoming, 0); // ca sáng 09/12 đã có chấm công vào
  assert.equal(B.late_count, 1); // 06:10
  assert.equal(B.forgot_checkout, 1); // ca chiều 08/12 chưa ra, đã quá 20:00
  assert.equal(B.worked_minutes, 0);
  assert.equal(B.logout_during_work, 1);
  assert.equal(B.attendance_rate, 66.7);

  const T = r.body.totals;
  assert.equal(T.employees, 2);
  assert.equal(T.scheduled, 6);
  assert.equal(T.attended, 4);
  assert.equal(T.absent, 1);
  assert.equal(T.salary, 675000);
  assert.equal(T.attendance_rate, 80);

  // quản lý sửa giờ ra cho B: hết "quên chấm ra", có giờ làm và lương, đếm 1 lần sửa
  const att = (await s.api('GET', `/api/attendance?from=2026-12-08&to=2026-12-08&user_id=${b.employee.id}`, { token: mgr })).body.attendance[0];
  await s.api('PATCH', `/api/attendance/${att.id}`, { token: mgr, body: { check_out: '18:00', reason: 'Quên chấm ra' } });
  const r2 = await s.api('GET', `/api/reports/summary?from=2026-12-07&to=2026-12-09&user_id=${b.employee.id}`, { token: mgr });
  assert.equal(r2.body.employees.length, 1);
  const B2 = r2.body.employees[0];
  assert.equal(B2.forgot_checkout, 0);
  assert.equal(B2.worked_minutes, 360);
  assert.equal(B2.salary, 360000);
  assert.equal(B2.manual_edits, 1);
});

test('báo cáo theo ngày, quyền xem, và nhân viên đã khóa', async (t) => {
  const { s, mgr, a, b } = await scenario();
  t.after(s.close);
  const d = await s.api('GET', '/api/reports/daily?from=2026-12-06&to=2026-12-09', { token: mgr });
  assert.equal(d.body.days.length, 4);
  const day = (x) => d.body.days.find((v) => v.date === x);
  assert.equal(day('2026-12-06').scheduled, 0);
  assert.equal(day('2026-12-06').attendance_rate, null);
  assert.equal(day('2026-12-07').scheduled, 2);
  assert.equal(day('2026-12-07').attended, 1);
  assert.equal(day('2026-12-07').absent, 1);
  assert.equal(day('2026-12-07').attendance_rate, 50);
  assert.equal(day('2026-12-08').forgot_checkout, 1);
  assert.equal(day('2026-12-09').upcoming, 1);
  assert.equal(day('2026-12-09').logout_during_work, 1);

  // nhân viên chỉ thấy của mình, kể cả khi cố truyền user_id người khác
  const mine = await s.api('GET', `/api/reports/summary?from=2026-12-07&to=2026-12-09&user_id=${b.employee.id}`, { token: a.token });
  assert.equal(mine.body.employees.length, 1);
  assert.equal(mine.body.employees[0].user_id, a.employee.id);
  // khoảng ngày sai hoặc quá dài
  assert.equal((await s.api('GET', '/api/reports/summary?from=2026-12-09&to=2026-12-01', { token: mgr })).status, 400);
  assert.equal((await s.api('GET', '/api/reports/daily?from=2026-01-01&to=2026-12-31', { token: mgr })).status, 400);

  // nhân viên đã khóa vẫn hiện nếu có dữ liệu trong kỳ; không có dữ liệu thì ẩn
  await s.api('PATCH', `/api/employees/${b.employee.id}`, { token: mgr, body: { active: false } });
  const c = await s.newEmployee(mgr, 'Da Nghi');
  await s.api('PATCH', `/api/employees/${c.employee.id}`, { token: mgr, body: { active: false } });
  const r = await s.api('GET', '/api/reports/summary?from=2026-12-07&to=2026-12-09', { token: mgr });
  const ids = r.body.employees.map((e) => e.user_id);
  assert.ok(ids.includes(b.employee.id));
  assert.equal(ids.includes(c.employee.id), false);
});
