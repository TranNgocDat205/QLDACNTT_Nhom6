'use strict';
const express = require('express');
const { createContext } = require('./core/context');
const { notFound, errorHandler } = require('./core/errors');

// Mỗi module tự đăng ký route của mình: register(app, ctx).
// Thành viên chỉ sửa trong thư mục module của mình; file này chỉ thay đổi khi thêm hoặc bớt module.
const modules = [
  require('./modules/accounts'), //   D: tài khoản, đăng nhập, phân quyền
  require('./modules/shifts'), //     D: ca làm và lịch làm việc
  require('./modules/payroll'), //    lương theo giờ, sửa lương, nhật ký sửa lương
  require('./modules/attendance'), // E: mã QR động, chấm công vào/ra, sửa/bổ sung chấm công, máy kiosk
  require('./modules/monitoring'), // F: cảnh báo khi đăng xuất trong giờ làm, thông báo cho quản lý
  require('./modules/reports'), //    G: báo cáo tổng hợp, tra cứu nhật ký thao tác (audit log)
  require('./modules/notify'), //     H: dịch vụ thông báo (trong app, Telegram, webhook), nhắc việc, kiểm tra sức khỏe
];

function createApp(opts) {
  const ctx = createContext(opts);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  // Middleware của module (vd. ghi nhật ký thao tác của G) phải gắn trước mọi route
  for (const register of modules) if (register.before) register.before(app, ctx);
  for (const register of modules) register(app, ctx);

  // server.js dùng để chạy việc nền (nhắc việc, gửi thông báo); test dùng để gọi dịch vụ trực tiếp
  app.locals.ctx = ctx;

  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
