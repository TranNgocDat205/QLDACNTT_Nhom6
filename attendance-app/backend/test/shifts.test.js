'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { start, localMs } = require('./helpers');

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

