'use strict';
// Tạo dữ liệu mẫu cho máy chủ staging: 1 quản lý, 5 nhân viên, lịch từ hôm qua đến 5 ngày tới,
// chấm công hôm qua đủ các trường hợp (đúng giờ, muộn, về sớm, vắng, quên chấm ra) và 1 tài khoản kiosk.
// Chạy: npm run seed:staging   (đọc .env.staging)
// Dữ liệu được tạo qua chính API của app (dựng app trong tiến trình) nên đi qua đủ kiểm tra nghiệp vụ.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { openDb } = require('../core/db');
const { createApp } = require('../app');
const { writeAudit } = require('../modules/reports/audit.store');

const env = process.env.NODE_ENV || 'development';
if (env === 'production') {
  console.error('Từ chối: NODE_ENV=production. Lệnh này chỉ dùng cho staging hoặc máy lập trình.');
  process.exit(1);
}
if (!process.env.DB_PATH) {
  console.error('Chưa đặt DB_PATH. Hãy chạy bằng "npm run seed:staging" (đọc .env.staging).');
  process.exit(1);
}
const dbPath = process.env.DB_PATH;
if (path.basename(dbPath) === 'attendance.db') {
  console.error(`Từ chối: ${dbPath} trông như DB thật. Dùng DB riêng cho staging, ví dụ ./data/staging.db`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = openDb(dbPath);
if (db.prepare('SELECT COUNT(*) n FROM users').get().n > 0) {
  console.error(`DB ${dbPath} đã có dữ liệu. Muốn tạo lại từ đầu: dừng máy chủ staging, xóa file đó rồi chạy lại lệnh này.`);
  process.exit(1);
}

const PASSWORD = process.env.STAGING_PASSWORD || 'Demo@12345';
const MANAGER_CODE = (process.env.MANAGER_CODE || 'QL0001').trim().toUpperCase();
const MANAGER_NAME = process.env.MANAGER_NAME || 'Quản lý Staging';
const tzOffsetMinutes = Number(process.env.TZ_OFFSET_MINUTES || 420);
const REASON = 'Dữ liệu mẫu staging';

const EMPLOYEES = [
  { name: 'Nguyễn Văn An', rate: 30000, shift: 1, yesterday: { in: '05:55', out: '12:00' } }, // đúng giờ
  { name: 'Trần Thị Bình', rate: 28000, shift: 1, yesterday: { in: '06:20', out: '12:05' } }, // muộn 20 phút
  { name: 'Lê Văn Cường', rate: 32000, shift: 2, yesterday: { in: '11:50', out: '17:30' } }, // về sớm 30 phút
  { name: 'Phạm Thị Dung', rate: 30000, shift: 2, yesterday: null }, // vắng
  { name: 'Hoàng Văn Em', rate: 35000, shift: 3, yesterday: { in: '18:05', out: null } }, // quên chấm ra
];

function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function main() {
  db.prepare(
    "INSERT INTO users (employee_code, full_name, role, password_hash, must_change_password) VALUES (?,?, 'manager', ?, 0)",
  ).run(MANAGER_CODE, MANAGER_NAME, bcrypt.hashSync(PASSWORD, 10));

  const app = createApp({
    db,
    jwtSecret: crypto.randomBytes(32).toString('hex'),
    tzOffsetMinutes,
    loginRateLimit: false,
    env,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function api(method, url, { token, body } = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${data?.error || ''}`);
    return data;
  }

  try {
    const today = app.locals.ctx.today().date;
    const yesterday = addDays(today, -1);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(today, i - 1));
    const mgr = (await api('POST', '/api/auth/login', { body: { employee_code: MANAGER_CODE, password: PASSWORD } })).token;

    const created = [];
    for (const e of EMPLOYEES) {
      const { employee, initial_password } = await api('POST', '/api/employees', {
        token: mgr,
        body: { full_name: e.name, hourly_rate: e.rate },
      });
      const login = await api('POST', '/api/auth/login', {
        body: { employee_code: employee.employee_code, password: initial_password },
      });
      await api('POST', '/api/auth/change-password', {
        token: login.token,
        body: { old_password: initial_password, new_password: PASSWORD },
      });
      await api('POST', '/api/schedules', { token: mgr, body: { user_id: employee.id, shift_id: e.shift, work_dates: dates } });
      if (e.yesterday) {
        await api('POST', '/api/attendance', {
          token: mgr,
          body: {
            user_id: employee.id,
            shift_id: e.shift,
            work_date: yesterday,
            check_in: e.yesterday.in,
            check_out: e.yesterday.out,
            reason: REASON,
          },
        });
      }
      created.push({ ...e, code: employee.employee_code });
    }
    const kiosk = await api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'Kiosk staging' } });

    writeAudit(db, {
      actorRole: 'cli',
      actorCode: 'MAY-CHU',
      action: 'cli.seed_staging',
      targetType: 'system',
      targetLabel: `${created.length} nhân viên mẫu, lịch ${dates[0]} đến ${dates[dates.length - 1]}`,
    });

    const shiftName = { 1: 'Ca sáng', 2: 'Ca chiều', 3: 'Ca tối' };
    console.log(`Đã tạo dữ liệu mẫu trong ${dbPath}`);
    console.log(`  Quản lý   : ${MANAGER_CODE}  /  ${PASSWORD}`);
    for (const e of created) {
      const y = e.yesterday ? `hôm qua ${e.yesterday.in}-${e.yesterday.out || '(chưa ra)'}` : 'hôm qua vắng';
      console.log(`  Nhân viên : ${e.code}  /  ${PASSWORD}   ${e.name}, ${shiftName[e.shift]}, ${y}`);
    }
    console.log(`  Kiosk     : ${kiosk.account.account_code}  /  ${kiosk.initial_password}   (mật khẩu chỉ hiện một lần)`);
    console.log('Mật khẩu mẫu ai cũng biết: chỉ dùng trong mạng nội bộ, không mở staging ra Internet.');
  } finally {
    server.close();
    db.close();
  }
}

main().catch((err) => {
  console.error('Lỗi khi tạo dữ liệu mẫu:', err.message);
  process.exit(1);
});
