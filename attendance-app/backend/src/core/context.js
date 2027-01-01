'use strict';
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { HttpError } = require('./errors');
const { MAX_RANGE_DAYS } = require('./validate');
const { localParts, isValidDate, daysBetween } = require('./timeutil');

/**
 * Ngữ cảnh dùng chung cho mọi module. Mỗi module nhận `ctx` và chỉ dùng những gì nó cần.
 *
 *   Dữ liệu và cấu hình : db, now(), today(), nowIso(), tzOffsetMinutes, earlyMinutes, lateOutMinutes,
 *                         minGapSeconds, qrStepSeconds, qrSecret, geofence, loginRateLimit
 *   Phiên đăng nhập     : signToken(user), getUserById, getUserByCode
 *   Phân quyền (guard)  : authenticate, passwordReady, requireRole(role), asEmployee, asManager
 *   Tiện ích request    : parseRange(query), targetUserId(req), loadEmployee(id)
 *   Dịch vụ giữa module : services  (module đăng ký dịch vụ của mình ở đây, module khác gọi qua đây)
 *
 * Thay đổi file này ảnh hưởng mọi module, nên cần được cả nhóm review.
 */
function createContext(opts) {
  const {
    db,
    jwtSecret,
    qrSecret = jwtSecret && crypto.createHmac('sha256', jwtSecret).update('qr').digest('hex'),
    now = () => Date.now(),
    tzOffsetMinutes = 420, // UTC+7
    earlyMinutes = 30, // cho phép chấm công vào sớm tối đa
    lateOutMinutes = 120, // cho phép chấm công ra muộn tối đa sau khi hết ca
    minGapSeconds = 60, // khoảng cách tối thiểu giữa vào và ra
    qrStepSeconds = 30,
    geofence = null, // { lat, lng, radiusMeters }
    loginRateLimit = { windowMs: 15 * 60 * 1000, limit: 20 },
    fetch = globalThis.fetch, // gọi dịch vụ bên ngoài (Telegram, webhook); test thay bằng hàm giả
    notify = {}, // cấu hình dịch vụ thông báo (module H), xem modules/notify/README.md
    env = 'development', // development | staging | production
  } = opts;

  if (!db || !jwtSecret) throw new Error('db và jwtSecret là bắt buộc');

  const getUserById = db.prepare('SELECT * FROM users WHERE id = ?');
  const getUserByCode = db.prepare('SELECT * FROM users WHERE employee_code = ?');

  const today = () => localParts(now(), tzOffsetMinutes);
  const nowIso = () => new Date(now()).toISOString();

  function signToken(user) {
    return jwt.sign({ sub: user.id, tv: user.token_version }, jwtSecret, {
      algorithm: 'HS256',
      expiresIn: '12h',
    });
  }

  function authenticate(req, _res, next) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return next(new HttpError(401, 'Chưa đăng nhập', 'UNAUTHENTICATED'));
    let payload;
    try {
      payload = jwt.verify(m[1], jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return next(new HttpError(401, 'Phiên đăng nhập hết hạn', 'UNAUTHENTICATED'));
    }
    const user = getUserById.get(payload.sub);
    if (!user || !user.active || user.token_version !== payload.tv) {
      return next(new HttpError(401, 'Phiên đăng nhập không còn hiệu lực', 'UNAUTHENTICATED'));
    }
    req.user = user;
    next();
  }

  function passwordReady(req, _res, next) {
    if (req.user.must_change_password) {
      return next(new HttpError(403, 'Bạn cần đổi mật khẩu trước khi tiếp tục', 'PASSWORD_CHANGE_REQUIRED'));
    }
    next();
  }

  const requireRole = (role) => (req, _res, next) =>
    req.user.role === role ? next() : next(new HttpError(403, 'Không có quyền thực hiện', 'FORBIDDEN'));

  const asEmployee = [authenticate, passwordReady];
  const asManager = [authenticate, passwordReady, requireRole('manager')];

  function parseRange(query) {
    const t = today().date;
    let from = query.from;
    let to = query.to;
    if (from === undefined && to === undefined) {
      from = `${t.slice(0, 8)}01`;
      const [y, m] = t.split('-').map(Number);
      to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); // ngày cuối tháng
    }
    if (!isValidDate(from) || !isValidDate(to) || from > to) {
      throw new HttpError(400, 'Khoảng ngày không hợp lệ (định dạng YYYY-MM-DD)', 'VALIDATION');
    }
    if (daysBetween(from, to) > MAX_RANGE_DAYS) {
      throw new HttpError(400, `Khoảng ngày tối đa ${MAX_RANGE_DAYS} ngày`, 'VALIDATION');
    }
    return { from, to };
  }

  /** Nhân viên chỉ xem được dữ liệu của mình; quản lý xem được tất cả (hoặc lọc theo user_id). */
  function targetUserId(req) {
    if (req.user.role === 'employee') return req.user.id;
    if (req.query.user_id === undefined) return null;
    const id = Number(req.query.user_id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'user_id không hợp lệ', 'VALIDATION');
    return id;
  }

  function loadEmployee(id) {
    const user = getUserById.get(Number(id));
    if (!user || user.role !== 'employee') throw new HttpError(404, 'Không tìm thấy nhân viên', 'NOT_FOUND');
    return user;
  }

  return {
    db,
    now,
    today,
    nowIso,
    tzOffsetMinutes,
    earlyMinutes,
    lateOutMinutes,
    minGapSeconds,
    qrStepSeconds,
    qrSecret,
    geofence,
    loginRateLimit,
    fetch,
    notifyConfig: notify,
    env,
    signToken,
    getUserById,
    getUserByCode,
    authenticate,
    passwordReady,
    requireRole,
    asEmployee,
    asManager,
    parseRange,
    targetUserId,
    loadEmployee,
    services: {},
  };
}

module.exports = { createContext };
