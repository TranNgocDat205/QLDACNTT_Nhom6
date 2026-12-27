'use strict';

/** Báo cáo tổng hợp. Quản lý xem cả công ty hoặc lọc theo user_id; nhân viên chỉ xem được của chính mình. */
module.exports = function registerReportsRoutes(app, ctx) {
  const { asEmployee, parseRange, targetUserId, services } = ctx;

  app.get('/api/reports/summary', asEmployee, (req, res) => {
    const { from, to } = parseRange(req.query);
    res.json(services.reports.summary({ from, to, userId: targetUserId(req) }));
  });

  app.get('/api/reports/daily', asEmployee, (req, res) => {
    const { from, to } = parseRange(req.query);
    res.json(services.reports.daily({ from, to, userId: targetUserId(req) }));
  });
};
