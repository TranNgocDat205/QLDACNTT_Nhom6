'use strict';
const createReportsService = require('./reports.service');
const createAuditMiddleware = require('./audit.middleware');

/**
 * Module G (Nguyên, phối hợp Trang): báo cáo tổng hợp và tra cứu nhật ký thao tác (audit log).
 * - `before`: gắn middleware ghi nhật ký TRƯỚC mọi route của các module khác (app.js gọi before của mọi module trước).
 * - `ctx.services.reports`: summary(), daily() để module khác dùng lại (vd. xuất file sau này).
 */
function registerReports(app, ctx) {
  ctx.services.reports = createReportsService(ctx);
  require('./reports.routes')(app, ctx);
  require('./audit.routes')(app, ctx);
}

registerReports.before = (app, ctx) => app.use(createAuditMiddleware(ctx));

module.exports = registerReports;
