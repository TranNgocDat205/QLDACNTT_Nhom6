'use strict';
const { hmToMinutes } = require('../../core/timeutil');

const two = (n) => String(n).padStart(2, '0');

/**
 * Module F: xác định nhân viên có đang trong giờ làm không, ghi sự kiện đăng xuất và gửi thông báo cho quản lý.
 * Đăng ký thành `ctx.services.monitoring`; module khác có thể gọi `notifyManagers` để gửi thông báo.
 */
module.exports = function createMonitoringService(ctx) {
  const { db, now, today, nowIso, tzOffsetMinutes } = ctx;

  /** Giờ và ngày theo múi giờ của công ty: { time: 'HH:MM', date: 'DD/MM/YYYY' }. */
  function localLabel(ms) {
    const d = new Date(ms + tzOffsetMinutes * 60000);
    return {
      time: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`,
      date: `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`,
    };
  }

  const pickShift = (r) => ({ id: r.shift_id, name: r.name, start_time: r.start_time, end_time: r.end_time });
  const pickAttendance = (r) => ({ id: r.id, check_in_at: r.check_in_at, check_out_at: r.check_out_at });

  /**
   * Nhân viên đang "trong giờ làm" khi:
   *   1) hôm nay đã chấm công vào một ca mà chưa chấm công ra (reason 'open_attendance'), hoặc
   *   2) giờ hiện tại nằm trong giờ một ca được xếp cho họ hôm nay (reason 'during_shift').
   */
  function workStatus(user) {
    const none = { during_work: false, reason: null, shift: null, attendance: null };
    if (!user || user.role !== 'employee') return none;
    const t = today();
    const open = db
      .prepare(
        `SELECT a.id, a.check_in_at, a.check_out_at, sh.id AS shift_id, sh.name, sh.start_time, sh.end_time
         FROM attendance a JOIN shifts sh ON sh.id = a.shift_id
         WHERE a.user_id = ? AND a.work_date = ? AND a.check_out_at IS NULL
         ORDER BY a.check_in_at DESC LIMIT 1`,
      )
      .get(user.id, t.date);
    if (open) return { during_work: true, reason: 'open_attendance', shift: pickShift(open), attendance: pickAttendance(open) };

    const current = db
      .prepare(
        `SELECT sh.id AS shift_id, sh.name, sh.start_time, sh.end_time, a.id, a.check_in_at, a.check_out_at
         FROM schedules s
         JOIN shifts sh ON sh.id = s.shift_id
         LEFT JOIN attendance a ON a.user_id = s.user_id AND a.work_date = s.work_date AND a.shift_id = s.shift_id
         WHERE s.user_id = ? AND s.work_date = ?
         ORDER BY sh.start_time`,
      )
      .all(user.id, t.date)
      .find((r) => t.minutes >= hmToMinutes(r.start_time) && t.minutes < hmToMinutes(r.end_time));
    if (current) {
      return {
        during_work: true,
        reason: 'during_shift',
        shift: pickShift(current),
        attendance: current.id ? pickAttendance(current) : null,
      };
    }
    return none;
  }

  /** Mô tả tình trạng làm việc bằng một mệnh đề, ví dụ "đang trong Ca chiều (12:00-18:00), đã chấm công vào lúc 12:05 và chưa chấm công ra". */
  function describe(status) {
    const s = status.shift;
    const where = `${s.name} (${s.start_time}-${s.end_time})`;
    const a = status.attendance;
    if (status.reason === 'open_attendance') {
      return `đang trong ${where}, đã chấm công vào lúc ${localLabel(Date.parse(a.check_in_at)).time} và chưa chấm công ra`;
    }
    if (a && a.check_out_at) {
      return `đang trong giờ ${where}, đã chấm công ra lúc ${localLabel(Date.parse(a.check_out_at)).time}`;
    }
    return `đang trong giờ ${where} và chưa chấm công vào`;
  }

  /** Lời cảnh báo hiện cho nhân viên trước khi đăng xuất. */
  function warningFor(user) {
    const status = workStatus(user);
    if (!status.during_work) return { warn: false, ...status, message: null };
    const l = localLabel(now());
    return {
      warn: true,
      ...status,
      message:
        `Bạn ${describe(status)}. Nếu đăng xuất bây giờ, quản lý sẽ nhận được thông báo ` +
        `bạn đã đăng xuất lúc ${l.time} ngày ${l.date}.`,
    };
  }

  /** Gửi một thông báo tới mọi quản lý đang hoạt động. Trả về số người nhận. */
  function notifyManagers({ type, title, body, subjectUserId = null }) {
    // Có module H thì gửi qua dịch vụ thông báo chung (kèm Telegram/webhook nếu đã cấu hình)
    if (ctx.services.notify) return ctx.services.notify.send({ to: 'managers', type, title, body, subjectUserId }).inApp;
    const managers = db.prepare("SELECT id FROM users WHERE role = 'manager' AND active = 1").all();
    const ins = db.prepare(
      'INSERT INTO notifications (recipient_id, type, title, body, subject_user_id, created_at) VALUES (?,?,?,?,?,?)',
    );
    const at = nowIso();
    db.transaction(() => {
      for (const m of managers) ins.run(m.id, type, title, body, subjectUserId, at);
    })();
    return managers.length;
  }

  /**
   * Ghi lại một lần đăng xuất. Nếu nhân viên đang trong giờ làm thì báo cho quản lý.
   * Mỗi nhân viên tối đa một thông báo đăng xuất trong 5 phút, để bấm đăng xuất liên tục không làm ngập thông báo.
   */
  function recordLogout(user) {
    if (!user || user.role !== 'employee') return { recorded: false, during_work: false, notified: 0 };
    const status = workStatus(user);
    const t = today();
    const info = db
      .prepare(
        `INSERT INTO logout_events (user_id, at, work_date, during_work, reason, shift_id, attendance_id)
         VALUES (?,?,?,?,?,?,?)`,
      )
      .run(
        user.id,
        nowIso(),
        t.date,
        status.during_work ? 1 : 0,
        status.reason,
        status.shift ? status.shift.id : null,
        status.attendance ? status.attendance.id : null,
      );

    let notified = 0;
    if (status.during_work) {
      const since = new Date(now() - 5 * 60000).toISOString();
      const recent = db
        .prepare(
          "SELECT 1 FROM notifications WHERE type = 'logout_during_work' AND subject_user_id = ? AND created_at > ? LIMIT 1",
        )
        .get(user.id, since);
      if (!recent) {
        const l = localLabel(now());
        notified = notifyManagers({
          type: 'logout_during_work',
          title: 'Nhân viên đăng xuất trong giờ làm',
          body: `${user.full_name} (${user.employee_code}) đã đăng xuất lúc ${l.time} ngày ${l.date}, khi ${describe(status)}.`,
          subjectUserId: user.id,
        });
      }
    }
    return {
      recorded: true,
      event_id: info.lastInsertRowid,
      during_work: status.during_work,
      reason: status.reason,
      notified,
    };
  }

  return { workStatus, warningFor, recordLogout, notifyManagers, localLabel };
};
