'use strict';

/** Module D: tài khoản, đăng nhập, đổi mật khẩu, quản lý nhân viên. Phân quyền nằm ở core/context.js (guard). */
module.exports = function registerAccounts(app, ctx) {
  require('./auth.routes')(app, ctx);
  require('./employees.routes')(app, ctx);
};
