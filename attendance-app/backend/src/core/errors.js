'use strict';

/** Lỗi nghiệp vụ trả về cho client dưới dạng { error, code }. */
class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Gắn cuối cùng trong app.js, sau khi mọi module đã đăng ký route. */
function notFound(_req, _res, next) {
  next(new HttpError(404, 'Không tìm thấy', 'NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    return res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ', code: 'VALIDATION' });
  }
  console.error(err);
  res.status(500).json({ error: 'Lỗi máy chủ', code: 'INTERNAL' });
}

module.exports = { HttpError, notFound, errorHandler };
