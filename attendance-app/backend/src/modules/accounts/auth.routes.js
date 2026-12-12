'use strict';
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { HttpError } = require('../../core/errors');
const { publicUser } = require('./helpers');

/** Đăng nhập, thông tin tài khoản hiện tại, đổi mật khẩu. */
module.exports = function registerAuthRoutes(app, ctx) {
  const { db, getUserById, getUserByCode, signToken, authenticate, loginRateLimit, services } = ctx;
  const dummyHash = bcrypt.hashSync('dummy-password-for-timing', 10);

  const loginLimiter =
    loginRateLimit === false
      ? (_req, _res, next) => next()
      : rateLimit({
          ...loginRateLimit,
          standardHeaders: true,
          legacyHeaders: false,
          message: { error: 'Đăng nhập sai quá nhiều lần, thử lại sau', code: 'RATE_LIMITED' },
        });

  app.post('/api/auth/login', loginLimiter, async (req, res) => {
    const code = typeof req.body?.employee_code === 'string' ? req.body.employee_code.trim().toUpperCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = code ? getUserByCode.get(code) : undefined;
    // So khớp hash kể cả khi không có user để thời gian phản hồi không lộ mã nào tồn tại.
    const ok = await bcrypt.compare(password, user ? user.password_hash : dummyHash);
    if (!user && services.attendance?.isKioskAccountCode(code)) {
      throw new HttpError(
        401,
        'Đây là tài khoản máy kiosk, không dùng trong app. Trên máy kiosk, mở trình duyệt vào địa chỉ máy chủ thêm /kiosk/ rồi đăng nhập ở đó.',
        'KIOSK_ACCOUNT',
      );
    }
    if (!user || !ok || !user.active) {
      throw new HttpError(401, 'Sai mã nhân viên hoặc mật khẩu', 'BAD_CREDENTIALS');
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  });

  app.get('/api/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

  app.post('/api/auth/change-password', authenticate, async (req, res) => {
    const oldPw = typeof req.body?.old_password === 'string' ? req.body.old_password : '';
    const newPw = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
    if (!(await bcrypt.compare(oldPw, req.user.password_hash))) {
      throw new HttpError(400, 'Mật khẩu hiện tại không đúng', 'BAD_CREDENTIALS');
    }
    if (newPw.length < 8 || newPw.length > 72) {
      throw new HttpError(400, 'Mật khẩu mới phải từ 8 đến 72 ký tự', 'VALIDATION');
    }
    if (newPw === oldPw || newPw.toUpperCase() === req.user.employee_code) {
      throw new HttpError(400, 'Mật khẩu mới không được trùng mật khẩu cũ hoặc mã nhân viên', 'VALIDATION');
    }
    const hash = await bcrypt.hash(newPw, 10);
    db.prepare(
      'UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?',
    ).run(hash, req.user.id);
    const fresh = getUserById.get(req.user.id);
    res.json({ token: signToken(fresh), user: publicUser(fresh) });
  });
};
