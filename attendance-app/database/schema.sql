-- Lược đồ CSDL của ứng dụng chấm công (SQLite). Nguồn: backend/src/core/db.js
-- Số tiền là số nguyên VND. Ngày là YYYY-MM-DD giờ địa phương (UTC+7); thời điểm là ISO 8601 UTC.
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
