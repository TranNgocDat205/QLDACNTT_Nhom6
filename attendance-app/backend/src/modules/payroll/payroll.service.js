'use strict';

/** Dịch vụ tính lương theo giờ, dùng chung cho routes của payroll và cho module chấm công. */
module.exports = function createPayrollService(ctx) {
  const { db, tzOffsetMinutes, nowIso } = ctx;

  const shiftMs = (date, hm) => {
    const [y, m, d] = date.split('-').map(Number);
    const [h, mi] = hm.split(':').map(Number);
    return Date.UTC(y, m - 1, d, h, mi) - tzOffsetMinutes * 60000;
  };

  /**
   * Tính lại lương của một ngày = tổng số giờ làm * mức lương giờ.
   * Chỉ tính phần thời gian nằm trong khung ca (vào sớm hoặc ra muộn không được tính thêm),
   * và chỉ với các ca đã chấm công ra. Ngày mà quản lý đã sửa tay (edited_by khác NULL) thì giữ nguyên.
   */
  function recomputeDaySalary(userId, date, hourlyRate) {
    const rows = db
      .prepare(
        `SELECT a.check_in_at, a.check_out_at, sh.start_time, sh.end_time
         FROM attendance a JOIN shifts sh ON sh.id = a.shift_id
         WHERE a.user_id = ? AND a.work_date = ? AND a.check_out_at IS NOT NULL`,
      )
      .all(userId, date);
    let seconds = 0;
    for (const r of rows) {
      const from = Math.max(Date.parse(r.check_in_at), shiftMs(date, r.start_time));
      const to = Math.min(Date.parse(r.check_out_at), shiftMs(date, r.end_time));
      if (to > from) seconds += Math.floor((to - from) / 1000);
    }
    const amount = Math.round((hourlyRate * seconds) / 3600);
    const minutes = Math.floor(seconds / 60);
    const note = `Tự tính: ${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
    db.prepare(
      `INSERT INTO salary_days (user_id, work_date, amount, note, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT (user_id, work_date) DO UPDATE SET amount = excluded.amount, note = excluded.note,
         updated_at = excluded.updated_at
       WHERE salary_days.edited_by IS NULL`,
    ).run(userId, date, amount, note, nowIso());
  }

  return { recomputeDaySalary };
};
