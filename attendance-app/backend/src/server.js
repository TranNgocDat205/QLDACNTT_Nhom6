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

// Module H: kênh thông báo ra ngoài và nhắc việc (để trống = tắt)
const minutes = (name, def) => (process.env[name] === undefined || process.env[name] === '' ? def : Number(process.env[name]));
const notify = {
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
  webhookUrl: process.env.NOTIFY_WEBHOOK_URL || '',
  checkoutReminderMinutes: minutes('NOTIFY_CHECKOUT_REMINDER_MINUTES', 15),
  noCheckinAlertMinutes: minutes('NOTIFY_NO_CHECKIN_MINUTES', 30),
  forgotCheckoutAlert: process.env.NOTIFY_FORGOT_CHECKOUT !== 'false',
};
if (![notify.checkoutReminderMinutes, notify.noCheckinAlertMinutes].every((n) => Number.isFinite(n) && n >= 0)) {
  console.error('NOTIFY_CHECKOUT_REMINDER_MINUTES / NOTIFY_NO_CHECKIN_MINUTES phải là số phút (0 = tắt).');
  process.exit(1);
}
if (notify.webhookUrl && !/^https?:\/\//.test(notify.webhookUrl)) {
  console.error('NOTIFY_WEBHOOK_URL phải bắt đầu bằng http:// hoặc https://');
  process.exit(1);
}

const env = process.env.NODE_ENV || 'development';
// Staging phải có DB riêng: không bao giờ để nó rơi về DB thật mặc định.
if (env === 'staging' && (!process.env.DB_PATH || path.basename(dbPath) === 'attendance.db')) {
  console.error('Staging phải dùng DB riêng (ví dụ DB_PATH=./data/staging.db), không dùng attendance.db. Hãy chạy bằng "npm run staging".');
  process.exit(1);
}
const app = createApp({
  db: openDb(dbPath),
  jwtSecret,
  tzOffsetMinutes: Number(process.env.TZ_OFFSET_MINUTES || 420),
  geofence,
  notify,
  env,
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  const channels = app.locals.ctx.services.notify.channels();
  console.log(`Backend chạy tại http://0.0.0.0:${port}  (db: ${dbPath}, môi trường: ${env})`);
  console.log(`Kênh thông báo ra ngoài: ${channels.length ? channels.join(', ') : 'chưa cấu hình (chỉ thông báo trong app)'}`);
  app.locals.ctx.services.notify.startJobs();
});
