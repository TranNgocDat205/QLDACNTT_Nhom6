'use strict';
// Bộ dụng cụ dùng chung cho test của mọi module: dựng app thật với DB trong bộ nhớ và đồng hồ giả.
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { openDb } = require('../src/core/db');
const { createApp } = require('../src/app');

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

  return { db, clock, base, api, managerToken, newEmployee, qr, ctx: app.locals.ctx, close: () => server.close() };
}

module.exports = { start, localMs, TZ };
