'use strict';
const { hmToMinutes } = require('../../core/timeutil');
const { issueQrToken } = require('./qr');

/** Phần dùng chung giữa màn hình QR của quản lý và máy kiosk: ca đang mở, mã QR hiện hành, bảng chấm công hôm nay. */
module.exports = function createAttendanceService(ctx) {
  const { db, now, today, nowIso, qrSecret, qrStepSeconds, earlyMinutes, lateOutMinutes } = ctx;

  function shiftsActiveNow() {
    const t = today();
    return db
      .prepare('SELECT * FROM shifts ORDER BY start_time')
      .all()
      .filter(
        (s) =>
          t.minutes >= hmToMinutes(s.start_time) - earlyMinutes && t.minutes <= hmToMinutes(s.end_time) + lateOutMinutes,
      );
  }

  /** Mã QR chỉ được phát khi có ca đang trong khung chấm công. */
  function qrPayload() {
    const active = shiftsActiveNow();
    const { token, refresh_in } = issueQrToken(qrSecret, now(), qrStepSeconds);
    return { active_shifts: active, token: active.length ? token : null, refresh_in, server_time: nowIso() };
  }

  /** Các lượt chấm công hôm nay, người vừa chấm công gần nhất ở đầu. */
  function liveBoard() {
    const t = today();
    const rows = db
      .prepare(
        `SELECT a.id, u.employee_code, u.full_name, a.shift_id, sh.name AS shift_name,
                a.check_in_at, a.check_out_at, a.late_minutes, a.early_leave_minutes
         FROM attendance a
         JOIN users u ON u.id = a.user_id
         JOIN shifts sh ON sh.id = a.shift_id
         WHERE a.work_date = ?
         ORDER BY COALESCE(a.check_out_at, a.check_in_at) DESC, a.id DESC`,
      )
      .all(t.date);
    const { n: scheduled } = db.prepare('SELECT COUNT(*) AS n FROM schedules WHERE work_date = ?').get(t.date);
    return {
      date: t.date,
      server_time: nowIso(),
      scheduled, // số suất ca được xếp hôm nay
      checked_in: rows.length,
      checked_out: rows.filter((r) => r.check_out_at).length,
      records: rows.slice(0, 100),
    };
  }

  /** Mã này có phải tài khoản máy kiosk không (để màn hình đăng nhập của app báo đúng chỗ đăng nhập). */
  function isKioskAccountCode(code) {
    return !!db.prepare('SELECT 1 FROM kiosk_accounts WHERE account_code = ?').get(code);
  }

  return { shiftsActiveNow, qrPayload, liveBoard, isKioskAccountCode };
};
