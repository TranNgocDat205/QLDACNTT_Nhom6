'use strict';
const bcrypt = require('bcryptjs');
const { HttpError } = require('../../core/errors');
const { asInt, asText } = require('../../core/validate');
const { publicUser, randomPassword } = require('./helpers');

const EMPLOYEE_CODE_RE = /^NV\d{8}$/;
const FIRST_EMPLOYEE_NUMBER = 23806001; // theo ví dụ NV23806001

/** Quản lý thêm, sửa, khóa nhân viên và cấp lại mật khẩu. */
module.exports = function registerEmployeeRoutes(app, ctx) {
  const { db, getUserById, getUserByCode, asManager, loadEmployee } = ctx;

  app.get('/api/employees', asManager, (_req, res) => {
    const rows = db.prepare("SELECT * FROM users WHERE role = 'employee' ORDER BY employee_code").all();
    res.json({ employees: rows.map(publicUser) });
  });

  function nextEmployeeCode() {
    const rows = db
      .prepare("SELECT employee_code FROM users WHERE employee_code GLOB 'NV[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'")
      .all();
    let max = FIRST_EMPLOYEE_NUMBER - 1;
    for (const r of rows) max = Math.max(max, Number(r.employee_code.slice(2)));
    return `NV${String(max + 1).padStart(8, '0')}`;
  }

  app.post('/api/employees', asManager, async (req, res) => {
    const fullName = asText(req.body?.full_name, 'Họ tên');
    const hourlyRate = asInt(req.body?.hourly_rate ?? 0, 'Mức lương theo giờ');
    let code;
    if (req.body?.employee_code !== undefined) {
      code = asText(req.body.employee_code, 'Mã nhân viên', 20).toUpperCase();
      if (!EMPLOYEE_CODE_RE.test(code)) {
        throw new HttpError(400, 'Mã nhân viên phải có dạng NV + 8 chữ số, ví dụ NV23806001', 'VALIDATION');
      }
    } else {
      code = nextEmployeeCode();
    }
    if (getUserByCode.get(code)) throw new HttpError(409, 'Mã nhân viên đã tồn tại', 'CONFLICT');

    const password = randomPassword();
    const hash = await bcrypt.hash(password, 10);
    let info;
    try {
      info = db
        .prepare(
          "INSERT INTO users (employee_code, full_name, role, password_hash, must_change_password, hourly_rate) VALUES (?,?, 'employee', ?, 1, ?)",
        )
        .run(code, fullName, hash, hourlyRate);
    } catch (e) {
      if (String(e.code).startsWith('SQLITE_CONSTRAINT')) throw new HttpError(409, 'Mã nhân viên đã tồn tại', 'CONFLICT');
      throw e;
    }
    const user = getUserById.get(info.lastInsertRowid);
    // Mật khẩu ban đầu chỉ trả về đúng một lần, không lưu dạng rõ.
    res.status(201).json({ employee: publicUser(user), initial_password: password });
  });

  app.patch('/api/employees/:id', asManager, (req, res) => {
    const user = loadEmployee(req.params.id);
    const b = req.body || {};
    const fullName = b.full_name !== undefined ? asText(b.full_name, 'Họ tên') : user.full_name;
    const hourlyRate = b.hourly_rate !== undefined ? asInt(b.hourly_rate, 'Mức lương theo giờ') : user.hourly_rate;
    let active = user.active;
    if (b.active !== undefined) {
      if (typeof b.active !== 'boolean') throw new HttpError(400, 'active không hợp lệ', 'VALIDATION');
      active = b.active ? 1 : 0;
    }
    // Khóa tài khoản thì đăng xuất mọi phiên đang có.
    const bump = user.active && !active ? 1 : 0;
    db.prepare(
      'UPDATE users SET full_name = ?, hourly_rate = ?, active = ?, token_version = token_version + ? WHERE id = ?',
    ).run(fullName, hourlyRate, active, bump, user.id);
    res.json({ employee: publicUser(getUserById.get(user.id)) });
  });

  app.post('/api/employees/:id/reset-password', asManager, async (req, res) => {
    const user = loadEmployee(req.params.id);
    const password = randomPassword();
    const hash = await bcrypt.hash(password, 10);
    db.prepare(
      'UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1 WHERE id = ?',
    ).run(hash, user.id);
    res.json({ employee: publicUser(getUserById.get(user.id)), initial_password: password });
  });
};
