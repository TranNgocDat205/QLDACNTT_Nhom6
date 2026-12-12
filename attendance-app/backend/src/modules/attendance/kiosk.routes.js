'use strict';
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { HttpError } = require('../../core/errors');
const { asText } = require('../../core/validate');

const KEY_PREFIX = 'kiosk_';
const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

/** Tạo khóa thiết bị mới. Dùng chung cho API và lệnh `npm run kiosk-key`. Khóa chỉ trả về đúng một lần. */
function createKioskDevice(db, { name, createdBy, at, accountId = null }) {
  const key = KEY_PREFIX + crypto.randomBytes(32).toString('base64url');
  const info = db
    .prepare('INSERT INTO kiosk_devices (name, key_hash, created_by, created_at, account_id) VALUES (?,?,?,?,?)')
    .run(name, hashKey(key), createdBy, at, accountId);
  const device = db
    .prepare('SELECT id, name, active, created_at, last_seen_at FROM kiosk_devices WHERE id = ?')
    .get(info.lastInsertRowid);
  return { device, key };
}

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
function randomPassword(len = 12) {
  let out = '';
  for (let i = 0; i < len; i++) out += PASSWORD_ALPHABET[crypto.randomInt(PASSWORD_ALPHABET.length)];
  return out;
}

function nextAccountCode(db) {
  const rows = db.prepare("SELECT account_code FROM kiosk_accounts WHERE account_code GLOB 'KIOSK[0-9]*'").all();
  const max = rows.reduce((m, r) => Math.max(m, Number(r.account_code.slice(5)) || 0), 0);
  return 'KIOSK' + String(max + 1).padStart(2, '0');
}

/**
 * Tạo tài khoản máy kiosk (mã KIOSK01, KIOSK02...). Mật khẩu ngẫu nhiên chỉ trả về đúng một lần.
 * Dùng chung cho API và lệnh `npm run kiosk-account`.
 */
function createKioskAccount(db, { name, createdBy, at }) {
  const password = randomPassword();
  const code = nextAccountCode(db);
  const info = db
    .prepare('INSERT INTO kiosk_accounts (account_code, name, password_hash, created_by, created_at) VALUES (?,?,?,?,?)')
    .run(code, name, bcrypt.hashSync(password, 10), createdBy, at);
  return { account: publicAccount(db, info.lastInsertRowid), password };
}

/** Không bao giờ có password_hash. `device` là máy đang đăng nhập bằng tài khoản này (nếu có). */
function publicAccount(db, id) {
  const a = db
    .prepare('SELECT id, account_code, name, active, created_at, last_login_at FROM kiosk_accounts WHERE id = ?')
    .get(id);
  if (!a) return null;
  const d = db
    .prepare('SELECT id, last_seen_at FROM kiosk_devices WHERE account_id = ? AND active = 1 ORDER BY id DESC LIMIT 1')
    .get(id);
  return { ...a, active: !!a.active, device: d || null };
}

/**
 * Máy kiosk đặt ở công ty: trang web toàn màn hình hiện mã QR và danh sách người đã chấm công.
 * Máy kiosk KHÔNG dùng tài khoản nhân viên hay quản lý. Nó có tài khoản riêng (KIOSK01...) chỉ để đăng nhập một lần;
 * sau đó máy giữ một khóa thiết bị chỉ gọi được đúng một API (GET /api/kiosk/screen), mật khẩu không lưu trên máy.
 * Mất máy thì quản lý khóa tài khoản hoặc thu hồi khóa, không ảnh hưởng tài khoản nào khác.
 */
module.exports = function registerKioskRoutes(app, ctx) {
  const { db, nowIso, now, tzOffsetMinutes, asManager, services, loginRateLimit } = ctx;
  const { qrPayload, liveBoard } = services.attendance;

  // ── Quản lý khóa thiết bị (chỉ quản lý) ──
  app.get('/api/kiosk-devices', asManager, (_req, res) => {
    const rows = db
      .prepare('SELECT id, name, active, created_at, last_seen_at, account_id FROM kiosk_devices ORDER BY id')
      .all();
    res.json({ devices: rows.map((r) => ({ ...r, active: !!r.active })) });
  });

  app.post('/api/kiosk-devices', asManager, (req, res) => {
    const name = asText(req.body?.name, 'Tên máy kiosk', 60);
    const { device, key } = createKioskDevice(db, { name, createdBy: req.user.id, at: nowIso() });
    res.status(201).json({ device: { ...device, active: !!device.active }, key });
  });

  // Thu hồi (không xóa dòng để còn lịch sử). Máy đó nhận 401 ở lần gọi kế tiếp.
  app.delete('/api/kiosk-devices/:id', asManager, (req, res) => {
    const r = db.prepare('UPDATE kiosk_devices SET active = 0 WHERE id = ?').run(Number(req.params.id));
    if (r.changes === 0) throw new HttpError(404, 'Không tìm thấy máy kiosk', 'NOT_FOUND');
    res.status(204).end();
  });

  // ── Tài khoản máy kiosk (chỉ quản lý) ──
  app.get('/api/kiosk-accounts', asManager, (_req, res) => {
    const ids = db.prepare('SELECT id FROM kiosk_accounts ORDER BY id').all();
    res.json({ accounts: ids.map((r) => publicAccount(db, r.id)) });
  });

  app.post('/api/kiosk-accounts', asManager, (req, res) => {
    const name = asText(req.body?.name, 'Tên máy kiosk', 60);
    const { account, password } = createKioskAccount(db, { name, createdBy: req.user.id, at: nowIso() });
    res.status(201).json({ account, initial_password: password });
  });

  // Khóa hoặc mở lại tài khoản. Khóa thì máy đang chạy bị đăng xuất ngay; mở lại thì phải đăng nhập lại.
  app.patch('/api/kiosk-accounts/:id', asManager, (req, res) => {
    const id = Number(req.params.id);
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Cần trường active (true hoặc false)', 'VALIDATION');
    const r = db.prepare('UPDATE kiosk_accounts SET active = ? WHERE id = ?').run(req.body.active ? 1 : 0, id);
    if (r.changes === 0) throw new HttpError(404, 'Không tìm thấy tài khoản kiosk', 'NOT_FOUND');
    db.prepare('UPDATE kiosk_devices SET active = 0 WHERE account_id = ?').run(id);
    res.json({ account: publicAccount(db, id) });
  });

  // Đặt lại mật khẩu: mật khẩu cũ hết hiệu lực và máy đang đăng nhập bị đăng xuất.
  app.post('/api/kiosk-accounts/:id/reset-password', asManager, (req, res) => {
    const id = Number(req.params.id);
    const password = randomPassword();
    const r = db.prepare('UPDATE kiosk_accounts SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), id);
    if (r.changes === 0) throw new HttpError(404, 'Không tìm thấy tài khoản kiosk', 'NOT_FOUND');
    db.prepare('UPDATE kiosk_devices SET active = 0 WHERE account_id = ?').run(id);
    res.json({ account: publicAccount(db, id), initial_password: password });
  });

  // ── Đăng nhập của máy kiosk: mã tài khoản + mật khẩu đổi lấy một khóa thiết bị ──
  const loginLimiter =
    loginRateLimit === false
      ? (_req, _res, next) => next()
      : rateLimit({
          ...loginRateLimit,
          standardHeaders: true,
          legacyHeaders: false,
          message: { error: 'Đăng nhập sai quá nhiều lần, thử lại sau', code: 'RATE_LIMITED' },
        });
  const dummyHash = bcrypt.hashSync('dummy-password-for-timing', 10);

  app.post('/api/kiosk/login', loginLimiter, async (req, res) => {
    const code = typeof req.body?.account_code === 'string' ? req.body.account_code.trim().toUpperCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const acc = code ? db.prepare('SELECT * FROM kiosk_accounts WHERE account_code = ?').get(code) : undefined;
    const ok = await bcrypt.compare(password.slice(0, 200), acc ? acc.password_hash : dummyHash);
    if (!acc || !ok || !acc.active) {
      throw new HttpError(401, 'Sai mã tài khoản kiosk hoặc mật khẩu', 'BAD_CREDENTIALS');
    }
    const at = nowIso();
    // Mỗi tài khoản một máy: đăng nhập mới thì khóa của máy cũ bị thu hồi (tránh dùng chung một tài khoản nhiều nơi).
    db.prepare('UPDATE kiosk_devices SET active = 0 WHERE account_id = ?').run(acc.id);
    const { device, key } = createKioskDevice(db, { name: acc.name, createdBy: acc.created_by, at, accountId: acc.id });
    db.prepare('UPDATE kiosk_accounts SET last_login_at = ? WHERE id = ?').run(at, acc.id);
    res.json({ key, device: { id: device.id, name: device.name }, account: { account_code: acc.account_code, name: acc.name } });
  });

  // ── API của chính máy kiosk ──
  const touch = db.prepare('UPDATE kiosk_devices SET last_seen_at = ? WHERE id = ?');
  function authenticateKiosk(req, _res, next) {
    const key = req.headers['x-kiosk-key'];
    const device =
      typeof key === 'string' && key.startsWith(KEY_PREFIX) && key.length < 100
        ? db
            .prepare(
              `SELECT d.* FROM kiosk_devices d LEFT JOIN kiosk_accounts a ON a.id = d.account_id
               WHERE d.key_hash = ? AND d.active = 1 AND (d.account_id IS NULL OR a.active = 1)`,
            )
            .get(hashKey(key))
        : undefined;
    if (!device) return next(new HttpError(401, 'Khóa máy kiosk không hợp lệ hoặc đã bị thu hồi', 'KIOSK_UNAUTHORIZED'));
    // Ghi mốc "thấy lần cuối" tối đa mỗi phút một lần để không ghi DB theo từng lần hỏi.
    if (!device.last_seen_at || now() - Date.parse(device.last_seen_at) > 60000) touch.run(nowIso(), device.id);
    req.kioskDevice = device;
    next();
  }

  // Một lần hỏi trả đủ mọi thứ màn hình cần: mã QR hiện hành, các ca, bảng chấm công hôm nay.
  app.get('/api/kiosk/screen', authenticateKiosk, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      device: { id: req.kioskDevice.id, name: req.kioskDevice.name },
      server_time: nowIso(),
      tz_offset_minutes: tzOffsetMinutes,
      shifts: db.prepare('SELECT * FROM shifts ORDER BY start_time').all(),
      qr: qrPayload(),
      board: liveBoard(),
    });
  });

  // ── Trang kiosk (tệp tĩnh, không chứa bí mật) ──
  const dir = path.join(__dirname, '..', '..', '..', 'public', 'kiosk');
  app.use(
    '/kiosk',
    express.static(dir, {
      index: 'index.html',
      setHeaders(res) {
        res.set('Cache-Control', 'no-cache');
        res.set(
          'Content-Security-Policy',
          "default-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
        );
        res.set('Referrer-Policy', 'no-referrer');
      },
    }),
  );
};

module.exports.createKioskDevice = createKioskDevice;
module.exports.createKioskAccount = createKioskAccount;
