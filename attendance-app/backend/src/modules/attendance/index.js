'use strict';
const createAttendanceService = require('./attendance.service');

/**
 * Module E: mã QR động, chấm công check-in/out, quản lý sửa/bổ sung chấm công, và máy kiosk.
 * Đăng ký dịch vụ `ctx.services.attendance` để các module khác (và kiosk) dùng chung.
 */
module.exports = function registerAttendance(app, ctx) {
  ctx.services.attendance = createAttendanceService(ctx);
  require('./attendance.routes')(app, ctx);
  require('./attendance.admin.routes')(app, ctx);
  require('./kiosk.routes')(app, ctx);
};
