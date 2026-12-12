'use strict';
const { HttpError } = require('../../core/errors');
const { asInt } = require('../../core/validate');
const { isValidDate } = require('../../core/timeutil');

/** Xếp lịch làm việc: xem, thêm (nhiều ngày một lần), xóa. */
module.exports = function registerScheduleRoutes(app, ctx) {
  const { db, asEmployee, asManager, parseRange, targetUserId, loadEmployee } = ctx;

  app.get('/api/schedules', asEmployee, (req, res) => {
    const { from, to } = parseRange(req.query);
    const uid = targetUserId(req);
    const rows = db
      .prepare(
        `SELECT s.id, s.user_id, u.employee_code, u.full_name, s.work_date, s.shift_id,
                sh.name AS shift_name, sh.start_time, sh.end_time
         FROM schedules s
         JOIN users u ON u.id = s.user_id
         JOIN shifts sh ON sh.id = s.shift_id
         WHERE s.work_date BETWEEN ? AND ? AND (? IS NULL OR s.user_id = ?)
         ORDER BY s.work_date, sh.start_time, u.employee_code`,
      )
      .all(from, to, uid, uid);
    res.json({ schedules: rows });
  });

  app.post('/api/schedules', asManager, (req, res) => {
    const userId = asInt(req.body?.user_id, 'user_id', { min: 1 });
    const shiftId = asInt(req.body?.shift_id, 'shift_id', { min: 1 });
    const dates = req.body?.work_dates ?? [req.body?.work_date];
    if (!Array.isArray(dates) || dates.length === 0 || dates.length > 62 || !dates.every(isValidDate)) {
      throw new HttpError(400, 'Ngày làm việc không hợp lệ (YYYY-MM-DD, tối đa 62 ngày)', 'VALIDATION');
    }
    loadEmployee(userId);
    if (!db.prepare('SELECT 1 FROM shifts WHERE id = ?').get(shiftId)) {
      throw new HttpError(404, 'Không tìm thấy ca', 'NOT_FOUND');
    }
    const ins = db.prepare('INSERT OR IGNORE INTO schedules (user_id, work_date, shift_id) VALUES (?,?,?)');
    let created = 0;
    db.transaction(() => {
      for (const d of dates) created += ins.run(userId, d, shiftId).changes;
    })();
    res.status(201).json({ created });
  });

  app.delete('/api/schedules/:id', asManager, (req, res) => {
    const r = db.prepare('DELETE FROM schedules WHERE id = ?').run(Number(req.params.id));
    if (r.changes === 0) throw new HttpError(404, 'Không tìm thấy lịch', 'NOT_FOUND');
    res.status(204).end();
  });
};
