'use strict';
const createMonitoringService = require('./monitoring.service');

/**
 * Module F (Nguyên): giám sát đăng xuất và cảnh báo quản trị viên.
 * - Trước khi đăng xuất, app hỏi /api/auth/logout-check; nếu nhân viên đang trong giờ làm thì hiện cảnh báo.
 * - Khi đăng xuất, app gọi /api/auth/logout; nếu đang trong giờ làm, mọi quản lý nhận một thông báo trong app.
 * Đăng ký `ctx.services.monitoring` (notifyManagers dùng được cho các loại thông báo khác).
 */
module.exports = function registerMonitoring(app, ctx) {
  ctx.services.monitoring = createMonitoringService(ctx);
  require('./monitoring.routes')(app, ctx);
};
