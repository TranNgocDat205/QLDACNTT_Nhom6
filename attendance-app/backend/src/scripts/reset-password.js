'use strict';
// Đặt lại mật khẩu cho một tài khoản (quản lý hoặc nhân viên) mà không xóa dữ liệu.
// PowerShell: $env:RESET_CODE="QL0001"; $env:RESET_PASSWORD="MatKhauMoi2026"; npm.cmd run reset-password
// Bỏ trống RESET_PASSWORD thì tạo mật khẩu ngẫu nhiên và in ra một lần.
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { openDb } = require('../core/db');
const { writeAudit } = require('../modules/reports/audit.store');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'attendance.db');
const code = (process.env.RESET_CODE || '').trim().toUpperCase();
if (!code) {
  console.error('Thiếu RESET_CODE (mã đăng nhập của tài khoản cần đặt lại).');
  process.exit(1);
}

const db = openDb(dbPath);
const user = db.prepare('SELECT id, full_name FROM users WHERE employee_code = ?').get(code);
if (!user) {
  console.error(`Không tìm thấy tài khoản ${code}.`);
  process.exit(1);
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const password =
  process.env.RESET_PASSWORD || Array.from({ length: 12 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
if (password.length < 6) {
  console.error('Mật khẩu tạm phải từ 6 ký tự trở lên.');
  process.exit(1);
}

// Bắt đổi mật khẩu ở lần đăng nhập kế tiếp và đăng xuất mọi phiên đang mở của tài khoản này.
db.prepare(
  'UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, active = 1 WHERE id = ?',
).run(bcrypt.hashSync(password, 10), user.id);

writeAudit(db, {
  actorRole: 'cli',
  actorCode: 'MAY-CHU',
  action: 'cli.reset_password',
  targetType: 'user',
  targetId: user.id,
  targetLabel: `${code} ${user.full_name}`,
  subjectUserId: user.id,
});

console.log(`Đã đặt lại mật khẩu cho ${code}.`);
if (!process.env.RESET_PASSWORD) console.log(`Mật khẩu tạm (chỉ hiện một lần): ${password}`);
