'use strict';
const { HttpError } = require('../../core/errors');

/** Cảnh báo trước khi đăng xuất, ghi sự kiện đăng xuất, thông báo cho quản lý. */
module.exports = function registerMonitoringRoutes(app, ctx) {
  const { db, authenticate, asEmployee, asManager, parseRange, targetUserId, services } = ctx;
  const { warningFor, recordLogout } = services.monitoring;

  // Gọi trước khi đăng xuất. Không cần đổi mật khẩu trước (authenticate thay vì asEmployee).
  app.get('/api/auth/logout-check', authenticate, (req, res) => res.json(warningFor(req.user)));

  // App gọi khi người dùng xác nhận đăng xuất, rồi mới xóa phiên ở máy. Token không bị thu hồi ở server.
  app.post('/api/auth/logout', authenticate, (req, res) => res.json(recordLogout(req.user)));

  // ── Thông báo của chính người đang đăng nhập (quản lý và nhân viên; nội dung do module F và H tạo) ──
  app.get('/api/notifications', asEmployee, (req, res) => {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
    const rows = db
      .prepare(
        `SELECT n.id, n.type, n.title, n.body, n.subject_user_id, u.employee_code AS subject_code,
                u.full_name AS subject_name, n.created_at, n.read_at
         FROM notifications n LEFT JOIN users u ON u.id = n.subject_user_id
         WHERE n.recipient_id = ?
         ORDER BY n.id DESC LIMIT ?`,
      )
      .all(req.user.id, limit);
    const { unread } = db
      .prepare('SELECT COUNT(*) AS unread FROM notifications WHERE recipient_id = ? AND read_at IS NULL')
      .get(req.user.id);
    res.json({ notifications: rows, unread });
  });

  // Nhẹ, để app hỏi định kỳ.
  app.get('/api/notifications/unread-count', asEmployee, (req, res) => {
    const { unread } = db
      .prepare('SELECT COUNT(*) AS unread FROM notifications WHERE recipient_id = ? AND read_at IS NULL')
      .get(req.user.id);
    res.json({ unread });
  });

  app.post('/api/notifications/read-all', asEmployee, (req, res) => {
    const r = db
      .prepare('UPDATE notifications SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL')
      .run(new Date(ctx.now()).toISOString(), req.user.id);
    res.json({ updated: r.changes });
  });

  app.post('/api/notifications/:id/read', asEmployee, (req, res) => {
    const r = db
      .prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND recipient_id = ?')
      .run(new Date(ctx.now()).toISOString(), Number(req.params.id), req.user.id);
    if (r.changes === 0) throw new HttpError(404, 'Không tìm thấy thông báo', 'NOT_FOUND');
    res.status(204).end();
  });

  // ── Lịch sử đăng xuất của nhân viên (quản lý) ──
  app.get('/api/logout-events', asManager, (req, res) => {
    const { from, to } = parseRange(req.query);
    const uid = targetUserId(req);
    const rows = db
      .prepare(
        `SELECT e.id, e.user_id, u.employee_code, u.full_name, e.at, e.work_date, e.during_work, e.reason,
                sh.name AS shift_name
         FROM logout_events e
         JOIN users u ON u.id = e.user_id
         LEFT JOIN shifts sh ON sh.id = e.shift_id
         WHERE e.work_date BETWEEN ? AND ? AND (? IS NULL OR e.user_id = ?)
         ORDER BY e.id DESC LIMIT 500`,
      )
      .all(from, to, uid, uid)
      .map((r) => ({ ...r, during_work: !!r.during_work }));
    res.json({ events: rows });
  });
};
