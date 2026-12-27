'use strict';
// Tạo tài khoản cho một máy kiosk: npm run kiosk-account -- "Quầy lễ tân"
// In ra mã tài khoản (KIOSK01...) và mật khẩu. Mật khẩu chỉ hiện đúng một lần, CSDL chỉ lưu bản băm.
const path = require('path');
const { openDb } = require('../core/db');
const { createKioskAccount } = require('../modules/attendance/kiosk.routes');
const { writeAudit } = require('../modules/reports/audit.store');

const name = (process.argv.slice(2).join(' ') || '').trim();
if (!name) {
  console.error('Thiếu tên máy. Ví dụ: npm run kiosk-account -- "Quầy lễ tân"');
  process.exit(1);
}
const file = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'attendance.db');
const db = openDb(file);
const manager = db.prepare("SELECT id FROM users WHERE role = 'manager' AND active = 1 ORDER BY id LIMIT 1").get();
if (!manager) {
  console.error('Chưa có tài khoản quản lý. Chạy npm run seed trước.');
  process.exit(1);
}
const { account, password } = createKioskAccount(db, { name, createdBy: manager.id, at: new Date().toISOString() });
const base = (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
writeAudit(db, {
  actorRole: 'cli',
  actorCode: 'MAY-CHU',
  action: 'cli.kiosk_account_create',
  targetType: 'kiosk_account',
  targetId: account.id,
  targetLabel: `${account.account_code} ${account.name}`,
});
console.log(`Đã tạo tài khoản máy kiosk "${account.name}".\n`);
console.log(`  Địa chỉ:    ${base}/kiosk/`);
console.log(`  Mã tài khoản: ${account.account_code}`);
console.log(`  Mật khẩu:     ${password}\n`);
console.log('Mật khẩu chỉ hiện lần này. Đăng nhập một lần trên máy kiosk; máy không lưu mật khẩu.');
console.log('Mất máy: khóa tài khoản bằng PATCH /api/kiosk-accounts/' + account.id + ' {"active":false}.');
