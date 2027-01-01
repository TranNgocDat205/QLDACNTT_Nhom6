'use strict';
const createNotifyService = require('./notify.service');

/**
 * Module H (Đạt, phối hợp Nguyên): dịch vụ thông báo, nhắc việc tự động, kiểm tra sức khỏe máy chủ.
 * Module khác gửi thông báo qua `ctx.services.notify?.send(...)` (dấu ?. để vẫn chạy khi thiếu module này).
 */
module.exports = function registerNotify(app, ctx) {
  ctx.services.notify = createNotifyService(ctx);
  require('./notify.routes')(app, ctx);
};
