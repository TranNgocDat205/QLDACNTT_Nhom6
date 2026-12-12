'use strict';
// Tạo file CSDL SQLite từ schema.sql (và seed.sql nếu không có --no-seed).
// Không cần cài thư viện nào: dùng sẵn node:sqlite của Node.js 22.5 trở lên.
//   node init-db.js                 tạo database/attendance.db có dữ liệu mẫu
//   node init-db.js --no-seed       chỉ tạo bảng, không có dữ liệu nào (kể cả 3 ca mặc định)
//   node init-db.js --force         xóa file cũ rồi tạo lại
//   node init-db.js --out đường-dẫn đặt file ở chỗ khác
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const outIdx = args.indexOf('--out');
const out = path.resolve(outIdx >= 0 ? args[outIdx + 1] : path.join(__dirname, 'attendance.db'));

if (fs.existsSync(out)) {
  if (!flag('--force')) {
    console.error(`File đã tồn tại: ${out}\nThêm --force để xóa và tạo lại.`);
    process.exit(1);
  }
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(out + ext, { force: true });
}

const db = new DatabaseSync(out);
db.exec('PRAGMA foreign_keys = ON');
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
if (!flag('--no-seed')) db.exec(fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8'));
db.close();
console.log(`Đã tạo ${out}${flag('--no-seed') ? ' (chỉ có bảng, chưa có dữ liệu)' : ' (có dữ liệu mẫu, mật khẩu mọi tài khoản: Demo12345)'}`);
