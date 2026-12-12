'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openDb } = require('./core/db');
const { createApp } = require('./app');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'attendance.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Thiếu JWT_SECRET (bắt buộc khi NODE_ENV=production).');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[cảnh báo] Chưa đặt JWT_SECRET: dùng khóa tạm, mọi người sẽ phải đăng nhập lại sau mỗi lần khởi động lại.');
}

let geofence = null;
if (process.env.WORKPLACE_LAT && process.env.WORKPLACE_LNG) {
  geofence = {
    lat: Number(process.env.WORKPLACE_LAT),
    lng: Number(process.env.WORKPLACE_LNG),
    radiusMeters: Number(process.env.WORKPLACE_RADIUS_M || 100),
  };
  if (![geofence.lat, geofence.lng, geofence.radiusMeters].every(Number.isFinite)) {
    console.error('WORKPLACE_LAT / WORKPLACE_LNG / WORKPLACE_RADIUS_M phải là số.');
    process.exit(1);
  }
}

const app = createApp({
  db: openDb(dbPath),
  jwtSecret,
  tzOffsetMinutes: Number(process.env.TZ_OFFSET_MINUTES || 420),
  geofence,
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Backend chạy tại http://0.0.0.0:${port}  (db: ${dbPath})`));
