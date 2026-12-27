'use strict';
const { hmToMinutes } = require('../../core/timeutil');

/**
 * Báo cáo tổng hợp (module G). Chỉ đọc dữ liệu của các module khác, không ghi.
 *
 * Định nghĩa dùng trong báo cáo:
 *   scheduled        số ca được xếp lịch
 *   attended         số ca có chấm công vào
 *   absent           ca đã xếp, đã qua giờ kết thúc mà không chấm công vào
 *   upcoming         ca đã xếp nhưng chưa tới giờ kết thúc (chưa tính vắng)
 *   late_*           số lần và tổng phút đi muộn; early_* tương tự cho về sớm
 *   forgot_checkout  đã vào ca, đã hết hạn chấm công ra (giờ kết thúc + lateOutMinutes) mà chưa ra
 *   worked_minutes   thời gian làm nằm trong khung ca, chỉ tính lượt đã chấm công ra (giống cách tính lương)
 *   salary           tổng lương các ngày trong kỳ (kể cả ngày quản lý sửa tay)
 *   manual_edits     số lần quản lý sửa hoặc bổ sung chấm công
 *   logout_during_work số lần đăng xuất khi đang trong giờ làm
 *   attendance_rate  attended / (attended + absent), bỏ qua ca chưa tới; null nếu chưa có ca nào đã qua
 */
module.exports = function createReportsService(ctx) {
  const { db, now, tzOffsetMinutes, lateOutMinutes } = ctx;

  const localMs = (date, hm) => {
    const [y, m, d] = date.split('-').map(Number);
    return Date.UTC(y, m - 1, d) + hmToMinutes(hm) * 60000 - tzOffsetMinutes * 60000;
  };

  function eachDate(from, to) {
    const out = [];
    for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) {
      out.push(new Date(t).toISOString().slice(0, 10));
    }
    return out;
  }

  const blank = () => ({
    scheduled: 0,
    attended: 0,
    absent: 0,
    upcoming: 0,
    late_count: 0,
    late_minutes: 0,
    early_count: 0,
    early_minutes: 0,
    forgot_checkout: 0,
    worked_minutes: 0,
    salary: 0,
    manual_edits: 0,
    logout_during_work: 0,
  });

  const rate = (r) => (r.attended + r.absent > 0 ? Math.round((1000 * r.attended) / (r.attended + r.absent)) / 10 : null);

  /** Đọc dữ liệu thô trong kỳ, gom theo nhân viên và theo ngày. */
  function collect({ from, to, userId }) {
    const nowMs = now();
    const perUser = new Map();
    const perDay = new Map(eachDate(from, to).map((d) => [d, { date: d, ...blank() }]));
    const u = (id) => {
      if (!perUser.has(id)) perUser.set(id, blank());
      return perUser.get(id);
    };
    const both = (id, date, fn) => {
      fn(u(id));
      if (perDay.has(date)) fn(perDay.get(date));
    };

    // Ca đã xếp: có chấm công, vắng, hay chưa tới
    const sched = db
      .prepare(
        `SELECT s.user_id, s.work_date, sh.end_time, a.id AS att_id
         FROM schedules s JOIN shifts sh ON sh.id = s.shift_id
         LEFT JOIN attendance a ON a.user_id = s.user_id AND a.work_date = s.work_date AND a.shift_id = s.shift_id
         WHERE s.work_date BETWEEN ? AND ? AND (? IS NULL OR s.user_id = ?)`,
      )
      .all(from, to, userId, userId);
    for (const r of sched) {
      both(r.user_id, r.work_date, (x) => {
        x.scheduled += 1;
        if (!r.att_id) {
          if (localMs(r.work_date, r.end_time) <= nowMs) x.absent += 1;
          else x.upcoming += 1;
        }
      });
    }

    // Lượt chấm công (kể cả ca đã bị xóa khỏi lịch sau khi chấm)
    const att = db
      .prepare(
        `SELECT a.user_id, a.work_date, a.check_in_at, a.check_out_at, a.late_minutes, a.early_leave_minutes,
                sh.start_time, sh.end_time
         FROM attendance a JOIN shifts sh ON sh.id = a.shift_id
         WHERE a.work_date BETWEEN ? AND ? AND (? IS NULL OR a.user_id = ?)`,
      )
      .all(from, to, userId, userId);
    for (const r of att) {
      both(r.user_id, r.work_date, (x) => {
        x.attended += 1;
        if (r.late_minutes > 0) {
          x.late_count += 1;
          x.late_minutes += r.late_minutes;
        }
        if (r.early_leave_minutes > 0) {
          x.early_count += 1;
          x.early_minutes += r.early_leave_minutes;
        }
        if (!r.check_out_at) {
          if (localMs(r.work_date, r.end_time) + lateOutMinutes * 60000 <= nowMs) x.forgot_checkout += 1;
        } else {
          const start = Math.max(Date.parse(r.check_in_at), localMs(r.work_date, r.start_time));
          const end = Math.min(Date.parse(r.check_out_at), localMs(r.work_date, r.end_time));
          if (end > start) x.worked_minutes += Math.floor((end - start) / 60000);
        }
      });
    }

    for (const r of db
      .prepare('SELECT user_id, work_date, amount FROM salary_days WHERE work_date BETWEEN ? AND ? AND (? IS NULL OR user_id = ?)')
      .all(from, to, userId, userId)) {
      both(r.user_id, r.work_date, (x) => (x.salary += r.amount));
    }
    for (const r of db
      .prepare(
        `SELECT a.user_id, a.work_date FROM attendance_audit x JOIN attendance a ON a.id = x.attendance_id
         WHERE a.work_date BETWEEN ? AND ? AND (? IS NULL OR a.user_id = ?)`,
      )
      .all(from, to, userId, userId)) {
      both(r.user_id, r.work_date, (x) => (x.manual_edits += 1));
    }
    for (const r of db
      .prepare(
        'SELECT user_id, work_date FROM logout_events WHERE during_work = 1 AND work_date BETWEEN ? AND ? AND (? IS NULL OR user_id = ?)',
      )
      .all(from, to, userId, userId)) {
      both(r.user_id, r.work_date, (x) => (x.logout_during_work += 1));
    }
    return { perUser, perDay };
  }

  /** Tổng hợp theo nhân viên và tổng toàn công ty trong kỳ. */
  function summary({ from, to, userId = null }) {
    const { perUser } = collect({ from, to, userId });
    const employees = db
      .prepare(
        `SELECT id, employee_code, full_name, active, hourly_rate FROM users
         WHERE role = 'employee' AND (? IS NULL OR id = ?) ORDER BY employee_code`,
      )
      .all(userId, userId)
      .map((e) => {
        const r = perUser.get(e.id) || blank();
        return { user_id: e.id, employee_code: e.employee_code, full_name: e.full_name, active: !!e.active, ...r, attendance_rate: rate(r) };
      })
      // nhân viên đã khóa mà không có dữ liệu trong kỳ thì không hiện
      .filter((e) => e.active || e.scheduled || e.attended || e.salary);

    const totals = blank();
    for (const e of employees) for (const k of Object.keys(totals)) totals[k] += e[k];
    return {
      from,
      to,
      generated_at: new Date(now()).toISOString(),
      totals: { employees: employees.length, ...totals, attendance_rate: rate(totals) },
      employees,
    };
  }

  /** Từng ngày trong kỳ (kể cả ngày không có lịch). */
  function daily({ from, to, userId = null }) {
    const { perDay } = collect({ from, to, userId });
    return { from, to, days: [...perDay.values()].map((d) => ({ ...d, attendance_rate: rate(d) })) };
  }

  return { summary, daily };
};
