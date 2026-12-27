'use strict';

// Khóa không bao giờ được lưu vào nhật ký: mật khẩu, token, khóa thiết bị, bí mật, và vị trí GPS (riêng tư).
const SECRET_KEY = /pass|token|secret|key|lat|lng|longitude|latitude/i;
const MAX_TEXT = 200;
const MAX_ITEMS = 31;

/** Giữ lại các trường đơn giản, bỏ mọi trường nhạy cảm, cắt chuỗi và mảng dài. */
function sanitize(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEY.test(k) || v === undefined) continue;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = v.length > MAX_TEXT ? v.slice(0, MAX_TEXT) + '…' : v;
    else if (Array.isArray(v)) {
      const items = v.filter((x) => ['string', 'number', 'boolean'].includes(typeof x)).slice(0, MAX_ITEMS);
      out[k] = v.length > MAX_ITEMS ? [...items, `… (${v.length} mục)`] : items;
    }
  }
  return out;
}

/** Ghi một dòng nhật ký. Dùng chung cho middleware và cho các lệnh dòng lệnh. */
function writeAudit(db, e) {
  const details = sanitize(e.details);
  db.prepare(
    `INSERT INTO audit_log (at, actor_id, actor_code, actor_role, action, target_type, target_id, target_label,
                            subject_user_id, status, success, error_code, details, ip)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    e.at || new Date().toISOString(),
    e.actorId ?? null,
    e.actorCode ? String(e.actorCode).slice(0, 40) : null,
    e.actorRole ?? null,
    e.action,
    e.targetType ?? null,
    e.targetId ?? null,
    e.targetLabel ?? null,
    e.subjectUserId ?? null,
    e.status ?? 200,
    (e.status ?? 200) < 400 ? 1 : 0,
    e.errorCode ?? null,
    Object.keys(details).length ? JSON.stringify(details) : null,
    e.ip ?? null,
  );
}

/** Đọc tên hiển thị của đối tượng bị tác động. Trả về { label, subjectUserId, snapshot }. */
function describeTarget(db, type, id) {
  if (!type || !id) return null;
  if (type === 'user') {
    const u = db.prepare('SELECT employee_code, full_name, hourly_rate, active FROM users WHERE id = ?').get(id);
    return u && { label: `${u.employee_code} ${u.full_name}`, subjectUserId: id, snapshot: { old_hourly_rate: u.hourly_rate, old_active: !!u.active } };
  }
  if (type === 'shift') {
    const s = db.prepare('SELECT name, start_time, end_time FROM shifts WHERE id = ?').get(id);
    return s && { label: s.name, snapshot: { old_start_time: s.start_time, old_end_time: s.end_time } };
  }
  if (type === 'schedule' || type === 'attendance') {
    const table = type === 'schedule' ? 'schedules' : 'attendance';
    const r = db
      .prepare(
        `SELECT x.user_id, x.work_date, u.employee_code, u.full_name, sh.name AS shift_name
         FROM ${table} x JOIN users u ON u.id = x.user_id JOIN shifts sh ON sh.id = x.shift_id WHERE x.id = ?`,
      )
      .get(id);
    if (!r) return null;
    const snapshot = {};
    if (type === 'attendance') {
      const a = db.prepare('SELECT check_in_at, check_out_at FROM attendance WHERE id = ?').get(id);
      snapshot.old_check_in_at = a.check_in_at;
      snapshot.old_check_out_at = a.check_out_at;
    }
    return { label: `${r.employee_code} ${r.full_name}, ${r.shift_name} ngày ${r.work_date}`, subjectUserId: r.user_id, snapshot };
  }
  if (type === 'kiosk_account') {
    const k = db.prepare('SELECT account_code, name, active FROM kiosk_accounts WHERE id = ?').get(id);
    return k && { label: `${k.account_code} ${k.name}`, snapshot: { old_active: !!k.active } };
  }
  if (type === 'kiosk_device') {
    const d = db.prepare('SELECT name FROM kiosk_devices WHERE id = ?').get(id);
    return d && { label: d.name };
  }
  return null;
}

module.exports = { sanitize, writeAudit, describeTarget };
