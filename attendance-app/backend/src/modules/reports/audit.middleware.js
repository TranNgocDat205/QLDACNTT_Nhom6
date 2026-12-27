'use strict';
const { match } = require('./audit.catalog');
const { writeAudit, describeTarget } = require('./audit.store');

/**
 * Ghi nhật ký cho mọi API có trong danh mục (audit.catalog.js), kể cả khi thất bại (sai mật khẩu, không có quyền...).
 * Chạy trước mọi route. Lỗi khi ghi nhật ký không bao giờ làm hỏng request.
 * Chỉ đọc vài trường an toàn của kết quả trả về; không bao giờ lưu mật khẩu ban đầu hay khóa thiết bị.
 */
module.exports = function createAuditMiddleware(ctx) {
  const { db, nowIso } = ctx;

  return function auditMiddleware(req, res, next) {
    let found;
    try {
      found = req.path.startsWith('/api/') ? match(req.method, req.path) : null;
    } catch {
      found = null;
    }
    if (!found) return next();
    const { entry, pathId } = found;

    // Đọc đối tượng trước khi xử lý: bản ghi có thể bị xóa hoặc đổi
    let before = null;
    try {
      if (entry.pathTarget && pathId) before = describeTarget(db, entry.pathTarget, pathId);
    } catch {
      before = null;
    }

    // Giữ lại kết quả trả về (để lấy mã lỗi và id bản ghi vừa tạo), không ghi nguyên văn
    let body = null;
    const json = res.json.bind(res);
    res.json = (b) => {
      body = b;
      return json(b);
    };

    res.on('finish', () => {
      try {
        const status = res.statusCode;
        const ok = status < 400;
        const after = ok && entry.after ? entry.after({ req, res: body }) : null;
        let target = entry.pathTarget && pathId ? { type: entry.pathTarget, id: pathId, info: before } : null;
        if (after && after.type) target = { type: after.type, id: after.id, info: describeTarget(db, after.type, after.id) };

        const user = req.user;
        const actorId = (after && after.actorId) || (user && user.id) || null;
        const actorRole = (after && after.actorRole) || (user && user.role) || entry.actorRole || null;
        const actorCode =
          (user && user.employee_code) || (entry.actorCode ? String(entry.actorCode(req) || '').trim().toUpperCase() : null) || null;

        const details = {
          ...(req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}),
          ...(entry.snapshot && before && before.snapshot ? before.snapshot : {}),
          ...(ok && entry.extra ? entry.extra(body) : {}),
        };
        if (entry.action === 'auth.login' || entry.action === 'kiosk.login') {
          delete details.employee_code; // đã có ở cột người thao tác
          delete details.account_code;
        }

        writeAudit(db, {
          at: nowIso(),
          actorId,
          actorCode,
          actorRole,
          action: entry.action,
          targetType: target ? target.type : null,
          targetId: target ? target.id : null,
          targetLabel: target && target.info ? target.info.label : null,
          subjectUserId: target && target.info ? target.info.subjectUserId ?? null : null,
          status,
          errorCode: !ok && body && typeof body.code === 'string' ? body.code : null,
          details,
          ip: req.ip,
        });
      } catch (err) {
        // Không để lỗi ghi nhật ký ảnh hưởng người dùng; in ra để người vận hành biết
        console.error('[audit] không ghi được nhật ký:', err.message);
      }
    });
    next();
  };
};
