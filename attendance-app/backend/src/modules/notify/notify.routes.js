'use strict';
const { HttpError } = require('../../core/errors');
const { version } = require('../../../package.json');

/** Kiểm tra sức khỏe máy chủ (công khai) và quản lý kênh thông báo (quản lý). */
module.exports = function registerNotifyRoutes(app, ctx) {
  const { db, asManager, nowIso, services } = ctx;
  const startedAt = Date.now();

  // Dùng cho staging, giám sát và lệnh smoke. Không chứa thông tin nhạy cảm.
  app.get('/api/health', (_req, res) => {
    let dbOk = true;
    try {
      db.prepare('SELECT 1').get();
    } catch {
      dbOk = false;
    }
    const t = ctx.today();
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      env: ctx.env,
      version,
      time: nowIso(),
      today: t.date,
      local_time: `${String(Math.floor(t.minutes / 60)).padStart(2, '0')}:${String(t.minutes % 60).padStart(2, '0')}`,
      uptime_s: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/notify/status', asManager, (_req, res) => res.json(services.notify.status()));

  app.post('/api/notify/test', asManager, async (req, res) => {
    const results = await services.notify.sendTest(req.user);
    if (!results) {
      throw new HttpError(400, 'Chưa cấu hình kênh thông báo nào. Đặt TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID, hoặc NOTIFY_WEBHOOK_URL trong .env', 'NOT_CONFIGURED');
    }
    res.json({ results });
  });
};
