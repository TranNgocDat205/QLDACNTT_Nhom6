'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/core/db');
const { start, localMs } = require('./helpers');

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

