'use strict';
const { HttpError } = require('../../core/errors');
const { CATEGORIES, ACTIONS, ACTION_BY_CODE } = require('./audit.catalog');

/** Tra cứu nhật ký thao tác (chỉ quản lý). Mới nhất trước, phân trang bằng before_id. */
module.exports = function registerAuditRoutes(app, ctx) {
  const { db, asManager, parseRange, tzOffsetMinutes } = ctx;

  // Đầu ngày và cuối ngày địa phương, đổi ra ISO UTC để so với cột `at`
  const dayStartIso = (date) => {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) - tzOffsetMinutes * 60000).toISOString();
  };
  const dayEndIso = (date) => new Date(Date.parse(dayStartIso(date)) + 86400000 - 1).toISOString();

  app.get('/api/audit-log/actions', asManager, (_req, res) => res.json({ categories: CATEGORIES, actions: ACTIONS }));

  app.get('/api/audit-log', asManager, (req, res) => {
    const { from, to } = parseRange(req.query);
    const where = ['l.at BETWEEN ? AND ?'];
    const args = [dayStartIso(from), dayEndIso(to)];

    if (req.query.action) {
      where.push('l.action = ?');
      args.push(String(req.query.action));
    }
    if (req.query.category) {
      const codes = ACTIONS.filter((a) => a.category === req.query.category).map((a) => a.action);
      if (!codes.length) throw new HttpError(400, 'Nhóm thao tác không hợp lệ', 'VALIDATION');
      where.push(`l.action IN (${codes.map(() => '?').join(',')})`);
      args.push(...codes);
    }
    if (req.query.success === 'true' || req.query.success === 'false') {
      where.push('l.success = ?');
      args.push(req.query.success === 'true' ? 1 : 0);
    }
    if (req.query.user_id !== undefined) {
      const uid = Number(req.query.user_id);
      if (!Number.isInteger(uid) || uid <= 0) throw new HttpError(400, 'user_id không hợp lệ', 'VALIDATION');
      // người thao tác hoặc người bị tác động
      where.push('(l.actor_id = ? OR l.subject_user_id = ?)');
      args.push(uid, uid);
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const q = `%${req.query.q.trim().slice(0, 50).replace(/[\\%_]/g, (c) => '\\' + c)}%`;
      where.push("(l.actor_code LIKE ? ESCAPE '\\' OR l.target_label LIKE ? ESCAPE '\\' OR a.full_name LIKE ? ESCAPE '\\' OR l.details LIKE ? ESCAPE '\\')");
      args.push(q, q, q, q);
    }
    if (req.query.before_id !== undefined) {
      const b = Number(req.query.before_id);
      if (!Number.isInteger(b) || b <= 0) throw new HttpError(400, 'before_id không hợp lệ', 'VALIDATION');
      where.push('l.id < ?');
      args.push(b);
    }
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);

    const rows = db
      .prepare(
        `SELECT l.id, l.at, l.actor_id, l.actor_code, a.full_name AS actor_name, l.actor_role, l.action,
                l.target_type, l.target_id, l.target_label, l.subject_user_id, l.status, l.success, l.error_code,
                l.details, l.ip
         FROM audit_log l LEFT JOIN users a ON a.id = l.actor_id
         WHERE ${where.join(' AND ')}
         ORDER BY l.id DESC LIMIT ?`,
      )
      .all(...args, limit + 1);
    const more = rows.length > limit;
    const entries = rows.slice(0, limit).map((r) => {
      const meta = ACTION_BY_CODE.get(r.action);
      let details = null;
      try {
        details = r.details ? JSON.parse(r.details) : null;
      } catch {
        details = null;
      }
      return { ...r, success: !!r.success, details, action_label: meta ? meta.label : r.action, category: meta ? meta.category : null };
    });
    res.json({ from, to, entries, next_before_id: more ? entries[entries.length - 1].id : null });
  });
};
