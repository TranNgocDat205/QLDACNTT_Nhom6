'use strict';
const { HttpError } = require('../../core/errors');
const { hmToMinutes } = require('../../core/timeutil');

/** Danh sách ca và sửa giờ ca. */
module.exports = function registerShiftRoutes(app, ctx) {
  const { db, asEmployee, asManager } = ctx;

  app.get('/api/shifts', asEmployee, (_req, res) => {
    res.json({ shifts: db.prepare('SELECT * FROM shifts ORDER BY start_time').all() });
  });

  app.put('/api/shifts/:id', asManager, (req, res) => {
    const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(Number(req.params.id));
    if (!shift) throw new HttpError(404, 'Không tìm thấy ca', 'NOT_FOUND');
    const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
    const start = req.body?.start_time;
    const end = req.body?.end_time;
    if (!hm.test(start) || !hm.test(end) || hmToMinutes(start) >= hmToMinutes(end)) {
      throw new HttpError(400, 'Giờ ca không hợp lệ (HH:MM, bắt đầu < kết thúc, trong cùng ngày)', 'VALIDATION');
    }
    db.prepare('UPDATE shifts SET start_time = ?, end_time = ? WHERE id = ?').run(start, end, shift.id);
    res.json({ shift: db.prepare('SELECT * FROM shifts WHERE id = ?').get(shift.id) });
  });
};
