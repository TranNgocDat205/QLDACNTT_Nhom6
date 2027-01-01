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

-- Máy kiosk đặt ở công ty (màn hình QR + bảng người đã chấm công). Không phải tài khoản người dùng (không nằm trong bảng users).
-- Tài khoản máy kiosk (mã KIOSK01..., mật khẩu băm bcrypt) chỉ để đăng nhập MỘT LẦN trên máy kiosk; đăng nhập xong máy giữ
-- một khóa thiết bị ngẫu nhiên (chỉ lưu bản băm SHA-256, account_id trỏ về tài khoản). Khóa chỉ gọi được API màn hình kiosk.
-- Khóa cấp thẳng bằng npm run kiosk-key thì account_id để trống. Quản lý thu hồi được bất cứ lúc nào.
CREATE TABLE IF NOT EXISTS kiosk_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS kiosk_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  account_id INTEGER REFERENCES kiosk_accounts(id)
);
-- Quản lý sửa hoặc bổ sung chấm công (ví dụ nhân viên quên chấm công ra). Mỗi lần sửa một dòng, không xóa.
CREATE TABLE IF NOT EXISTS attendance_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attendance_id INTEGER NOT NULL REFERENCES attendance(id),
  action TEXT NOT NULL CHECK (action IN ('create','update')),
  old_check_in_at TEXT,
  old_check_out_at TEXT,
  new_check_in_at TEXT NOT NULL,
  new_check_out_at TEXT,
  reason TEXT NOT NULL,
  edited_by INTEGER NOT NULL REFERENCES users(id),
  edited_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attendance_audit_att ON attendance_audit(attendance_id);
-- Module F: mọi lần nhân viên bấm đăng xuất. during_work = 1 khi đăng xuất lúc đã chấm công vào mà chưa ra,
-- hoặc lúc đang trong giờ một ca được xếp hôm đó (reason: 'open_attendance' | 'during_shift').
CREATE TABLE IF NOT EXISTS logout_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  at TEXT NOT NULL,
  work_date TEXT NOT NULL,
  during_work INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  shift_id INTEGER REFERENCES shifts(id),
  attendance_id INTEGER REFERENCES attendance(id)
);
CREATE INDEX IF NOT EXISTS idx_logout_events_date ON logout_events(work_date);
-- Thông báo trong app. Mỗi người nhận một dòng để đánh dấu đã đọc riêng. Chưa có thông báo đẩy (mục H).
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  subject_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, read_at);
-- Module G: nhật ký thao tác. Chỉ thêm, không có API sửa hay xóa. Không bao giờ lưu mật khẩu, token, khóa, vị trí GPS.
-- actor_code: mã người thao tác (với đăng nhập thất bại là mã đã gõ). subject_user_id: nhân viên bị tác động.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id INTEGER REFERENCES users(id),
  actor_code TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id INTEGER,
  target_label TEXT,
  subject_user_id INTEGER REFERENCES users(id),
  status INTEGER NOT NULL,
  success INTEGER NOT NULL,
  error_code TEXT,
  details TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_subject ON audit_log(subject_user_id);
-- Module H: hàng đợi gửi thông báo ra ngoài (Telegram, webhook). Thất bại thì thử lại, tối đa 3 lần.
CREATE TABLE IF NOT EXISTS notification_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON notification_deliveries(status, next_attempt_at);
-- Module H: nhắc việc đã gửi (mỗi loại nhắc chỉ gửi một lần cho một ca)
CREATE TABLE IF NOT EXISTS notify_reminders (
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (kind, ref_id)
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

// CSDL tạo trước khi có tài khoản kiosk: bảng kiosk_devices chưa có cột account_id
function migrateKioskAccountId(db) {
  const cols = db.prepare('PRAGMA table_info(kiosk_devices)').all().map((c) => c.name);
  if (!cols.includes('account_id')) db.exec('ALTER TABLE kiosk_devices ADD COLUMN account_id INTEGER REFERENCES kiosk_accounts(id)');
}

function openDb(file = ':memory:') {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrateDailyToHourly(db);
  migrateKioskAccountId(db);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM shifts').get();
  if (n === 0) {
    const ins = db.prepare('INSERT INTO shifts (name, start_time, end_time) VALUES (?,?,?)');
    for (const s of DEFAULT_SHIFTS) ins.run(...s);
  }
  return db;
}

module.exports = { openDb };
