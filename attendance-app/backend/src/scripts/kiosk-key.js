'use strict';
// Tạo khóa cho một máy kiosk mới: npm run kiosk-key -- "Quầy lễ tân"
// In ra địa chỉ để mở trên máy kiosk. Khóa chỉ hiện đúng một lần, không lưu dạng rõ trong CSDL.
const path = require('path');
const { openDb } = require('../core/db');
const { createKioskDevice } = require('../modules/attendance/kiosk.routes');
const { writeAudit } = require('../modules/reports/audit.store');

const name = (process.argv.slice(2).join(' ') || '').trim();
if (!name) {
  console.error('Thiếu tên máy. Ví dụ: npm run kiosk-key -- "Quầy lễ tân"');
  process.exit(1);
}
const file = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'attendance.db');
const db = openDb(file);
const manager = db.prepare("SELECT id FROM users WHERE role = 'manager' AND active = 1 ORDER BY id LIMIT 1").get();
if (!manager) {
  console.error('Chưa có tài khoản quản lý. Chạy npm run seed trước.');
  process.exit(1);
}
const { device, key } = createKioskDevice(db, { name, createdBy: manager.id, at: new Date().toISOString() });
writeAudit(db, {
  actorRole: 'cli',
  actorCode: 'MAY-CHU',
  action: 'cli.kiosk_key_create',
  targetType: 'kiosk_device',
  targetId: device.id,
  targetLabel: device.name,
});
const base = (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
console.log(`Đã tạo máy kiosk #${device.id} "${device.name}".\n`);
console.log('Mở địa chỉ này MỘT LẦN trên máy kiosk (khóa được lưu vào trình duyệt của máy đó):');
console.log(`  ${base}/kiosk/#key=${key}\n`);
console.log('Khóa chỉ hiện lần này. Mất máy hoặc lộ khóa: thu hồi bằng DELETE /api/kiosk-devices/' + device.id + ' rồi tạo khóa mới.');
