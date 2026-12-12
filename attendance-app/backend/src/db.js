'use strict';
const Database = require('better-sqlite3');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager','employee')),
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  hourly_rate INTEGER NOT NULL DEFAULT 0 CHECK (hourly_rate >= 0), -- VND mỗi giờ
  active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  start_time TEXT NOT NULL,   -- 'HH:MM'
  end_time TEXT NOT NULL      -- 'HH:MM', cùng ngày với start_time
);

CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  work_date TEXT NOT NULL,    -- 'YYYY-MM-DD'
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  UNIQUE (user_id, work_date, shift_id)
);
CREATE INDEX IF NOT EXISTS idx_schedules_date ON schedules(work_date);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  work_date TEXT NOT NULL,
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  check_in_at TEXT NOT NULL,  -- ISO UTC
  check_out_at TEXT,
  late_minutes INTEGER NOT NULL DEFAULT 0,
  early_leave_minutes INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, work_date, shift_id)
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(work_date);

-- Lương theo ngày. amount là số nguyên VND.
CREATE TABLE IF NOT EXISTS salary_days (
  user_id INTEGER NOT NULL REFERENCES users(id),
  work_date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  note TEXT NOT NULL DEFAULT '',
  edited_by INTEGER REFERENCES users(id),   -- NULL = hệ thống tự tính từ giờ làm; có giá trị = quản lý đã sửa tay
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, work_date)
);

CREATE TABLE IF NOT EXISTS salary_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  work_date TEXT NOT NULL,
  old_amount INTEGER,
  new_amount INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  edited_by INTEGER NOT NULL REFERENCES users(id),
  edited_at TEXT NOT NULL
);
`;

const DEFAULT_SHIFTS = [
  ['Ca sáng', '06:00', '12:00'],
  ['Ca chiều', '12:00', '18:00'],
  ['Ca tối', '18:00', '22:00'],
];

/** DB cũ lưu lương theo ngày (daily_rate): đổi tên cột và đặt về 0 để buộc nhập lại mức theo giờ, tránh tính sai tiền. */
function migrateDailyToHourly(db) {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (cols.includes('daily_rate') && !cols.includes('hourly_rate')) {
    db.exec('ALTER TABLE users RENAME COLUMN daily_rate TO hourly_rate');
    db.exec('UPDATE users SET hourly_rate = 0');
  }
}

function openDb(file = ':memory:') {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrateDailyToHourly(db);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM shifts').get();
  if (n === 0) {
    const ins = db.prepare('INSERT INTO shifts (name, start_time, end_time) VALUES (?,?,?)');
    for (const s of DEFAULT_SHIFTS) ins.run(...s);
  }
  return db;
}

module.exports = { openDb };
