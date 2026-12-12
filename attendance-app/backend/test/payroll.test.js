'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { start, localMs } = require('./helpers');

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

