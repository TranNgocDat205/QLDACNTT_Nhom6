'use strict';
const { HttpError } = require('../../core/errors');
const { asInt, asText } = require('../../core/validate');
const { hmToMinutes, isValidDate } = require('../../core/timeutil');

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const two = (n) => String(n).padStart(2, '0');

/**
 * Quản lý sửa hoặc bổ sung chấm công: nhân viên quên chấm công ra, điện thoại hỏng, quét nhầm...
 * Mọi lần sửa đều bắt buộc có lý do và được ghi vào attendance_audit (không xóa được).
 * Giờ nhập theo giờ địa phương 'HH:MM' trong ngày làm việc của ca.
 */
module.exports = function registerAttendanceAdminRoutes(app, ctx) {
  const { db, now, nowIso, tzOffsetMinutes, asManager, loadEmployee, getUserById, services } = ctx;

  const localIso = (date, hm) => {
    const [y, m, d] = date.split('-').map(Number);
    const [h, mi] = hm.split(':').map(Number);
    return new Date(Date.UTC(y, m - 1, d, h, mi) - tzOffsetMinutes * 60000).toISOString();
  };
  const localMinutes = (iso) => {
    const d = new Date(Date.parse(iso) + tzOffsetMinutes * 60000);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  };
  const localHm = (iso) => {
    const m = localMinutes(iso);
    return `${two(Math.floor(m / 60))}:${two(m % 60)}`;
  };

  function parseHm(v, field) {
    if (typeof v !== 'string' || !HM.test(v)) throw new HttpError(400, `${field} không hợp lệ (HH:MM)`, 'VALIDATION');
    return v;
  }
  const parseOptionalHm = (v, field) => (v === null || v === '' ? null : parseHm(v, field));

  /** Kiểm tra giờ ra sau giờ vào và không nằm trong tương lai; trả về số phút đi muộn và về sớm theo giờ ca. */
  function checkAndMeasure(shift, inIso, outIso) {
    if (outIso && Date.parse(outIso) <= Date.parse(inIso)) {
      throw new HttpError(400, 'Giờ ra phải sau giờ vào', 'VALIDATION');
    }
    if (Date.parse(outIso ?? inIso) > now()) {
      throw new HttpError(400, 'Không ghi được giờ chấm công ở tương lai', 'VALIDATION');
    }
    return {
      late: Math.max(0, localMinutes(inIso) - hmToMinutes(shift.start_time)),
      early: outIso ? Math.max(0, hmToMinutes(shift.end_time) - localMinutes(outIso)) : 0,
    };
  }

  const loadRow = (id) => {
    const r = db
      .prepare(
        `SELECT a.id, a.user_id, u.employee_code, u.full_name, a.work_date, a.shift_id, sh.name AS shift_name,
                a.check_in_at, a.check_out_at, a.late_minutes, a.early_leave_minutes,
                EXISTS (SELECT 1 FROM attendance_audit x WHERE x.attendance_id = a.id) AS edited
         FROM attendance a JOIN users u ON u.id = a.user_id JOIN shifts sh ON sh.id = a.shift_id
         WHERE a.id = ?`,
      )
      .get(id);
    return r && { ...r, edited: !!r.edited };
  };

  // Module H: báo cho nhân viên khi quản lý sửa hoặc bổ sung chấm công của họ (trong app)
  function notifyEmployee(a, verb, reason, manager) {
    const n = services.notify;
    if (!n || !a) return;
    n.send({
      to: a.user_id,
      type: 'attendance_edited',
      title: 'Chấm công của bạn đã được điều chỉnh',
      body:
        `${manager.full_name} đã ${verb} chấm công ${a.shift_name} ngày ${n.localDate(a.work_date)}: ` +
        `vào ${n.localTime(a.check_in_at)}, ra ${a.check_out_at ? n.localTime(a.check_out_at) : 'chưa có'}. Lý do: ${reason}`,
      subjectUserId: a.user_id,
    });
  }

  const insertAudit = db.prepare(
    `INSERT INTO attendance_audit
       (attendance_id, action, old_check_in_at, old_check_out_at, new_check_in_at, new_check_out_at, reason, edited_by, edited_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  );

  // Bổ sung một lượt chấm công cho ca đã xếp lịch mà nhân viên không quét được.
  app.post('/api/attendance', asManager, (req, res) => {
    const userId = asInt(req.body?.user_id, 'user_id', { min: 1 });
    const shiftId = asInt(req.body?.shift_id, 'shift_id', { min: 1 });
    const date = req.body?.work_date;
    if (!isValidDate(date)) throw new HttpError(400, 'Ngày làm việc không hợp lệ (YYYY-MM-DD)', 'VALIDATION');
    const inHm = parseHm(req.body?.check_in, 'Giờ vào');
    const outHm = parseOptionalHm(req.body?.check_out ?? null, 'Giờ ra');
    const reason = asText(req.body?.reason, 'Lý do', 200);
    const emp = loadEmployee(userId);
    const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId);
    if (!shift) throw new HttpError(404, 'Không tìm thấy ca', 'NOT_FOUND');
    if (!db.prepare('SELECT 1 FROM schedules WHERE user_id = ? AND work_date = ? AND shift_id = ?').get(userId, date, shiftId)) {
      throw new HttpError(409, 'Nhân viên không có lịch ca này vào ngày đó; hãy xếp lịch trước', 'NOT_SCHEDULED');
    }
    if (db.prepare('SELECT 1 FROM attendance WHERE user_id = ? AND work_date = ? AND shift_id = ?').get(userId, date, shiftId)) {
      throw new HttpError(409, 'Ca này đã có chấm công; hãy sửa thay vì thêm mới', 'ALREADY_EXISTS');
    }
    const inIso = localIso(date, inHm);
    const outIso = outHm ? localIso(date, outHm) : null;
    const { late, early } = checkAndMeasure(shift, inIso, outIso);

    const id = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO attendance (user_id, work_date, shift_id, check_in_at, check_out_at, late_minutes, early_leave_minutes)
           VALUES (?,?,?,?,?,?,?)`,
        )
        .run(userId, date, shiftId, inIso, outIso, late, early);
      insertAudit.run(info.lastInsertRowid, 'create', null, null, inIso, outIso, reason, req.user.id, nowIso());
      services.payroll?.recomputeDaySalary(userId, date, emp.hourly_rate);
      return info.lastInsertRowid;
    })();
    notifyEmployee(loadRow(id), 'bổ sung', reason, req.user);
    res.status(201).json({ attendance: loadRow(id) });
  });

  // Sửa giờ vào và/hoặc giờ ra. check_out = null để xóa giờ ra (đưa về trạng thái chưa chấm công ra).
  app.patch('/api/attendance/:id', asManager, (req, res) => {
    const row = db
      .prepare('SELECT a.*, sh.start_time, sh.end_time FROM attendance a JOIN shifts sh ON sh.id = a.shift_id WHERE a.id = ?')
      .get(Number(req.params.id));
    if (!row) throw new HttpError(404, 'Không tìm thấy lượt chấm công', 'NOT_FOUND');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasIn = Object.prototype.hasOwnProperty.call(body, 'check_in');
    const hasOut = Object.prototype.hasOwnProperty.call(body, 'check_out');
    if (!hasIn && !hasOut) throw new HttpError(400, 'Cần giờ vào hoặc giờ ra', 'VALIDATION');
    const reason = asText(body.reason, 'Lý do', 200);

    const inIso = hasIn ? localIso(row.work_date, parseHm(body.check_in, 'Giờ vào')) : row.check_in_at;
    let outIso = row.check_out_at;
    if (hasOut) {
      const outHm = parseOptionalHm(body.check_out, 'Giờ ra');
      outIso = outHm ? localIso(row.work_date, outHm) : null;
    }
    // So theo phút: phút không đổi thì giữ nguyên giờ gốc (kể cả giây) của máy chủ
    const sameIn = localHm(inIso) === localHm(row.check_in_at);
    const sameOut = (outIso === null && row.check_out_at === null) ||
      (outIso !== null && row.check_out_at !== null && localHm(outIso) === localHm(row.check_out_at));
    if (sameIn && sameOut) throw new HttpError(400, 'Giờ chấm công không thay đổi', 'VALIDATION');
    const newIn = sameIn ? row.check_in_at : inIso;
    const newOut = sameOut ? row.check_out_at : outIso;
    const { late, early } = checkAndMeasure(row, newIn, newOut);

    db.transaction(() => {
      db.prepare('UPDATE attendance SET check_in_at = ?, check_out_at = ?, late_minutes = ?, early_leave_minutes = ? WHERE id = ?').run(
        newIn,
        newOut,
        late,
        early,
        row.id,
      );
      insertAudit.run(row.id, 'update', row.check_in_at, row.check_out_at, newIn, newOut, reason, req.user.id, nowIso());
      const emp = getUserById.get(row.user_id);
      services.payroll?.recomputeDaySalary(row.user_id, row.work_date, emp.hourly_rate);
    })();
    notifyEmployee(loadRow(row.id), 'sửa', reason, req.user);
    res.json({ attendance: loadRow(row.id) });
  });

  // Lịch sử sửa của một lượt chấm công
  app.get('/api/attendance/:id/history', asManager, (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM attendance WHERE id = ?').get(id)) {
      throw new HttpError(404, 'Không tìm thấy lượt chấm công', 'NOT_FOUND');
    }
    const rows = db
      .prepare(
        `SELECT x.id, x.action, x.old_check_in_at, x.old_check_out_at, x.new_check_in_at, x.new_check_out_at,
                x.reason, x.edited_at, m.employee_code AS edited_by_code, m.full_name AS edited_by_name
         FROM attendance_audit x JOIN users m ON m.id = x.edited_by
         WHERE x.attendance_id = ? ORDER BY x.id`,
      )
      .all(id);
    res.json({ history: rows });
  });
};
