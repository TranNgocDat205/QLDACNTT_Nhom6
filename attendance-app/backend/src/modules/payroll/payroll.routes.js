'use strict';
const { HttpError } = require('../../core/errors');
const { asInt, asText } = require('../../core/validate');
const { isValidDate } = require('../../core/timeutil');

/** Xem lương theo ngày, quản lý sửa tay lương một ngày, nhật ký sửa lương. */
module.exports = function registerPayrollRoutes(app, ctx) {
  const { db, nowIso, asEmployee, asManager, parseRange, targetUserId, loadEmployee } = ctx;

  app.get('/api/salary', asEmployee, (req, res) => {
    const { from, to } = parseRange(req.query);
    const uid = targetUserId(req);
    const rows = db
      .prepare(
        `SELECT d.user_id, u.employee_code, u.full_name, d.work_date, d.amount, d.note
         FROM salary_days d JOIN users u ON u.id = d.user_id
         WHERE d.work_date BETWEEN ? AND ? AND (? IS NULL OR d.user_id = ?)
         ORDER BY d.work_date, u.employee_code`,
      )
      .all(from, to, uid, uid);
    const total = rows.reduce((sum, r) => sum + r.amount, 0);
    res.json({ from, to, days: rows, total });
  });

  app.put('/api/salary/:userId/:date', asManager, (req, res) => {
    const user = loadEmployee(req.params.userId);
    const date = req.params.date;
    if (!isValidDate(date)) throw new HttpError(400, 'Ngày không hợp lệ', 'VALIDATION');
    const amount = asInt(req.body?.amount, 'Số tiền');
    const note = req.body?.note === undefined ? '' : asText(req.body.note, 'Ghi chú', 200);
    db.transaction(() => {
      const old = db.prepare('SELECT amount FROM salary_days WHERE user_id = ? AND work_date = ?').get(user.id, date);
      db.prepare(
        `INSERT INTO salary_days (user_id, work_date, amount, note, edited_by, updated_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT (user_id, work_date) DO UPDATE SET amount = excluded.amount, note = excluded.note,
           edited_by = excluded.edited_by, updated_at = excluded.updated_at`,
      ).run(user.id, date, amount, note, req.user.id, nowIso());
      db.prepare(
        'INSERT INTO salary_audit (user_id, work_date, old_amount, new_amount, note, edited_by, edited_at) VALUES (?,?,?,?,?,?,?)',
      ).run(user.id, date, old ? old.amount : null, amount, note, req.user.id, nowIso());
    })();
    // Module H: báo cho nhân viên khi lương ngày của họ được sửa (trong app)
    if (ctx.services.notify) {
      const n = ctx.services.notify;
      n.send({
        to: user.id,
        type: 'salary_edited',
        title: 'Lương được điều chỉnh',
        body: `Lương ngày ${n.localDate(date)} của bạn được quản lý điều chỉnh thành ${n.money(amount)}.${note ? ` Ghi chú: ${note}` : ''}`,
        subjectUserId: user.id,
      });
    }
    res.json({ user_id: user.id, work_date: date, amount, note });
  });

  app.get('/api/salary/audit', asManager, (req, res) => {
    const { from, to } = parseRange(req.query);
    const uid = targetUserId(req);
    const rows = db
      .prepare(
        `SELECT a.*, u.employee_code, m.employee_code AS edited_by_code
         FROM salary_audit a
         JOIN users u ON u.id = a.user_id
         JOIN users m ON m.id = a.edited_by
         WHERE a.work_date BETWEEN ? AND ? AND (? IS NULL OR a.user_id = ?)
         ORDER BY a.id DESC LIMIT 500`,
      )
      .all(from, to, uid, uid);
    res.json({ audit: rows });
  });
};
