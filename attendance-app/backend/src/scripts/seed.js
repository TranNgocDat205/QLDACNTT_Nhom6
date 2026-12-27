'use strict';
// Tạo tài khoản quản lý đầu tiên.  Ví dụ: MANAGER_CODE=QL0001 MANAGER_NAME="Nguyen Van A" npm run seed
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { openDb } = require('../core/db');
const { writeAudit } = require('../modules/reports/audit.store');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'attendance.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = openDb(dbPath);

const code = (process.env.MANAGER_CODE || 'QL0001').trim().toUpperCase();
const name = process.env.MANAGER_NAME || 'Quản lý';
if (!/^[A-Z0-9]{4,20}$/.test(code)) {
  console.error('MANAGER_CODE chỉ gồm chữ hoa/số, dài 4-20 ký tự.');
  process.exit(1);
}
if (db.prepare('SELECT 1 FROM users WHERE employee_code = ?').get(code)) {
  console.log(`Tài khoản ${code} đã tồn tại, không làm gì.`);
  process.exit(0);
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const password =
  process.env.MANAGER_PASSWORD || Array.from({ length: 12 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
const hash = bcrypt.hashSync(password, 10);
const created = db.prepare(
  "INSERT INTO users (employee_code, full_name, role, password_hash, must_change_password) VALUES (?,?, 'manager', ?, 1)",
).run(code, name, hash);
writeAudit(db, {
  actorRole: 'cli',
  actorCode: 'MAY-CHU',
  action: 'cli.seed_manager',
  targetType: 'user',
  targetId: created.lastInsertRowid,
  targetLabel: `${code} ${name}`,
});

console.log(`Đã tạo quản lý: ${code}`);
if (!process.env.MANAGER_PASSWORD) console.log(`Mật khẩu tạm (chỉ hiện một lần, sẽ bắt đổi khi đăng nhập): ${password}`);
