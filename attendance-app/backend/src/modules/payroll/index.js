'use strict';
const createPayrollService = require('./payroll.service');

/**
 * Lương theo giờ và nhật ký sửa lương.
 * Đăng ký dịch vụ `ctx.services.payroll` để module chấm công gọi khi nhân viên chấm công ra.
 */
module.exports = function registerPayroll(app, ctx) {
  ctx.services.payroll = createPayrollService(ctx);
  require('./payroll.routes')(app, ctx);
};
