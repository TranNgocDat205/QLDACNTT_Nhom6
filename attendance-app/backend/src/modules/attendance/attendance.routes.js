'use strict';
const { HttpError } = require('../../core/errors');
const { hmToMinutes, haversineMeters } = require('../../core/timeutil');
const { verifyQrToken } = require('./qr');

/** Mã QR động, chấm công vào/ra, bảng chấm công trực tiếp và lịch sử chấm công. */
module.exports = function registerAttendanceRoutes(app, ctx) {
  const {
    db, now, today, nowIso, asEmployee, asManager, requireRole, parseRange, targetUserId,
    qrSecret, qrStepSeconds, earlyMinutes, lateOutMinutes, minGapSeconds, geofence, services,
  } = ctx;

  const { qrPayload, liveBoard } = services.attendance;

  // Màn hình chung (đăng nhập bằng tài khoản quản lý) gọi mỗi `refresh_in` giây.
  // Máy kiosk cố định dùng /api/kiosk/screen thay vì tài khoản quản lý (xem kiosk.routes.js).
  app.get('/api/qr/current', asManager, (_req, res) => res.json(qrPayload()));

  app.post('/api/attendance/scan', asEmployee, requireRole('employee'), (req, res) => {
    const token = req.body?.token;
    if (!verifyQrToken(qrSecret, token, now(), qrStepSeconds)) {
      throw new HttpError(400, 'Mã QR không hợp lệ hoặc đã hết hạn, hãy quét lại', 'QR_INVALID');
    }
    if (geofence) {
      const lat = req.body?.latitude;
      const lng = req.body?.longitude;
      if (typeof lat !== 'number' || typeof lng !== 'number' || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new HttpError(400, 'Cần bật định vị để chấm công', 'LOCATION_REQUIRED');
      }
      if (haversineMeters(lat, lng, geofence.lat, geofence.lng) > geofence.radiusMeters) {
        throw new HttpError(403, 'Bạn đang ở ngoài khu vực làm việc', 'OUT_OF_RANGE');
      }
    }

    const t = today();
    const uid = req.user.id;
    const result = db.transaction(() => {
      const rows = db
        .prepare(
          `SELECT s.shift_id, sh.name, sh.start_time, sh.end_time,
                  a.id AS att_id, a.check_in_at, a.check_out_at
           FROM schedules s
           JOIN shifts sh ON sh.id = s.shift_id
           LEFT JOIN attendance a ON a.user_id = s.user_id AND a.work_date = s.work_date AND a.shift_id = s.shift_id
           WHERE s.user_id = ? AND s.work_date = ?
           ORDER BY sh.start_time`,
        )
        .all(uid, t.date);
      if (rows.length === 0) throw new HttpError(403, 'Hôm nay bạn không có ca làm việc', 'NOT_SCHEDULED');

      // 1) Đang có ca đã vào mà chưa ra (và chưa quá hạn chấm công ra) -> chấm công ra.
      const open = rows.find(
        (r) => r.att_id && !r.check_out_at && t.minutes <= hmToMinutes(r.end_time) + lateOutMinutes,
      );
      if (open) {
        const gap = (now() - Date.parse(open.check_in_at)) / 1000;
        if (gap < minGapSeconds) {
          throw new HttpError(409, 'Bạn vừa chấm công vào, vui lòng đợi rồi chấm công ra', 'TOO_SOON');
        }
        const early = Math.max(0, hmToMinutes(open.end_time) - t.minutes);
        db.prepare('UPDATE attendance SET check_out_at = ?, early_leave_minutes = ? WHERE id = ?').run(
          nowIso(),
          early,
          open.att_id,
        );
        // Tính lương theo giờ nằm ở module payroll; module chấm công chỉ gọi qua ctx.services.
        services.payroll?.recomputeDaySalary(uid, t.date, req.user.hourly_rate);
        return { action: 'check_out', shift: { id: open.shift_id, name: open.name }, early_leave_minutes: early };
      }

      // 2) Ngược lại -> chấm công vào ca chưa chấm, đang trong khung giờ cho phép.
      const target = rows.find(
        (r) =>
          !r.att_id &&
          t.minutes >= hmToMinutes(r.start_time) - earlyMinutes &&
          t.minutes <= hmToMinutes(r.end_time),
      );
      if (!target) {
        const done = rows.some((r) => r.att_id);
        throw new HttpError(
          403,
          done ? 'Bạn đã chấm công xong các ca phù hợp lúc này' : 'Chưa đến giờ hoặc đã quá giờ chấm công vào ca',
          'OUT_OF_WINDOW',
        );
      }
      const late = Math.max(0, t.minutes - hmToMinutes(target.start_time));
      db.prepare(
        'INSERT INTO attendance (user_id, work_date, shift_id, check_in_at, late_minutes) VALUES (?,?,?,?,?)',
      ).run(uid, t.date, target.shift_id, nowIso(), late);
      return { action: 'check_in', shift: { id: target.shift_id, name: target.name }, late_minutes: late };
    })();

    res.json({
      ...result,
      employee: { employee_code: req.user.employee_code, full_name: req.user.full_name },
      at: nowIso(),
    });
  });

  // Bảng chấm công trực tiếp cho màn hình QR của quản lý.
  app.get('/api/attendance/live', asManager, (_req, res) => res.json(liveBoard()));

  app.get('/api/attendance', asEmployee, (req, res) => {
    const { from, to } = parseRange(req.query);
    const uid = targetUserId(req);
    const rows = db
      .prepare(
        `SELECT a.id, a.user_id, u.employee_code, u.full_name, a.work_date, a.shift_id, sh.name AS shift_name,
                a.check_in_at, a.check_out_at, a.late_minutes, a.early_leave_minutes,
                EXISTS (SELECT 1 FROM attendance_audit x WHERE x.attendance_id = a.id) AS edited
         FROM attendance a
         JOIN users u ON u.id = a.user_id
         JOIN shifts sh ON sh.id = a.shift_id
         WHERE a.work_date BETWEEN ? AND ? AND (? IS NULL OR a.user_id = ?)
         ORDER BY a.work_date, sh.start_time, u.employee_code`,
      )
      .all(from, to, uid, uid)
      .map((r) => ({ ...r, edited: !!r.edited })); // edited = quản lý đã sửa hoặc bổ sung
    res.json({ attendance: rows });
  });
};
