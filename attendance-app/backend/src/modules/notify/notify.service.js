'use strict';
const { hmToMinutes } = require('../../core/timeutil');

const two = (n) => String(n).padStart(2, '0');
const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60 * 1000, 5 * 60 * 1000]; // lần thử lại thứ 1 sau 1 phút, thứ 2 sau 5 phút
const REMINDER_LOOKBACK_MS = 6 * 3600 * 1000; // chỉ nhắc cho sự việc trong 6 giờ gần nhất (tránh gửi dồn lịch sử cũ)

/**
 * Module H: dịch vụ thông báo dùng chung cho mọi module.
 *  - send(): lưu thông báo trong app cho người nhận; thông báo gửi quản lý được đẩy thêm ra Telegram/webhook nếu có cấu hình.
 *  - Hàng đợi notification_deliveries: gửi ra ngoài không làm chậm thao tác của người dùng; lỗi thì thử lại tối đa 3 lần.
 *  - runReminders(): nhắc nhân viên chấm công ra, báo quản lý khi nhân viên quên chấm ra hoặc chưa chấm vào.
 * Cấu hình (ctx.notifyConfig): telegramBotToken, telegramChatId, webhookUrl, checkoutReminderMinutes (15),
 * noCheckinAlertMinutes (30), forgotCheckoutAlert (true), autoFlush (true).
 */
module.exports = function createNotifyService(ctx) {
  const { db, now, nowIso, tzOffsetMinutes, lateOutMinutes } = ctx;
  const cfg = {
    checkoutReminderMinutes: 15,
    noCheckinAlertMinutes: 30,
    forgotCheckoutAlert: true,
    autoFlush: true,
    ...(ctx.notifyConfig || {}),
  };

  // ── Định dạng theo giờ địa phương ──
  const localDate = (ymd) => {
    const [y, m, d] = ymd.split('-');
    return `${d}/${m}/${y}`;
  };
  const localTime = (iso) => {
    const d = new Date(Date.parse(iso) + tzOffsetMinutes * 60000);
    return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  };
  const localMs = (ymd, hm) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return Date.UTC(y, m - 1, d) + hmToMinutes(hm) * 60000 - tzOffsetMinutes * 60000;
  };
  const msToHm = (ms) => {
    const d = new Date(ms + tzOffsetMinutes * 60000);
    return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  };
  const money = (n) => `${new Intl.NumberFormat('vi-VN').format(n)} đ`;

  function channels() {
    const out = [];
    if (cfg.telegramBotToken && cfg.telegramChatId) out.push('telegram');
    if (cfg.webhookUrl) out.push('webhook');
    return out;
  }

  // ── Gửi thông báo ──
  /**
   * to: 'managers' | id người dùng | mảng id. Chỉ gửi cho tài khoản đang hoạt động.
   * external: đẩy ra Telegram/webhook (mặc định: có nếu gửi cho quản lý). Trả về { inApp, queued }.
   */
  function send({ to, type, title, body, subjectUserId = null, external }) {
    let ids;
    if (to === 'managers') {
      ids = db.prepare("SELECT id FROM users WHERE role = 'manager' AND active = 1").all().map((r) => r.id);
    } else {
      const wanted = (Array.isArray(to) ? to : [to]).filter((x) => Number.isInteger(x));
      const active = db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1');
      ids = wanted.filter((id) => active.get(id));
    }
    const at = nowIso();
    const ins = db.prepare(
      'INSERT INTO notifications (recipient_id, type, title, body, subject_user_id, created_at) VALUES (?,?,?,?,?,?)',
    );
    const queue = db.prepare(
      `INSERT INTO notification_deliveries (channel, type, title, body, next_attempt_at, created_at)
       VALUES (?,?,?,?,?,?)`,
    );
    const goExternal = external ?? to === 'managers';
    const chans = goExternal ? channels() : [];
    db.transaction(() => {
      for (const id of ids) ins.run(id, type, title, body, subjectUserId, at);
      for (const ch of chans) queue.run(ch, type, title, body, at, at);
    })();
    if (chans.length && cfg.autoFlush) setImmediate(() => flush().catch(() => {}));
    return { inApp: ids.length, queued: chans.length };
  }

  // ── Gửi ra ngoài ──
  const hideSecrets = (msg) => {
    let s = String(msg || 'Lỗi không rõ');
    if (cfg.telegramBotToken) s = s.split(cfg.telegramBotToken).join('***');
    if (cfg.webhookUrl) s = s.split(cfg.webhookUrl).join('(địa chỉ webhook)');
    return s.slice(0, 300);
  };

  /** Nhận ra loại webhook theo tên miền để gửi đúng dạng JSON mà dịch vụ đó chấp nhận. */
  function webhookKind(url) {
    let host = '';
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return 'generic';
    }
    if (host === 'discord.com' || host === 'discordapp.com' || host.endsWith('.discord.com')) return 'discord';
    if (host === 'hooks.slack.com') return 'slack';
    if (host === 'chat.googleapis.com') return 'googlechat';
    return 'generic';
  }

  function webhookBody(d, text) {
    switch (webhookKind(cfg.webhookUrl)) {
      case 'discord':
        return { content: text.slice(0, 2000) }; // Discord giới hạn 2000 ký tự
      case 'slack':
      case 'googlechat':
        return { text }; // Google Chat từ chối trường lạ nên chỉ gửi text
      default:
        // n8n, Make, Zapier, máy chủ tự viết: đủ trường để tự xử lý; text/content cho dịch vụ kiểu Slack/Discord
        return { text, content: text, type: d.type, title: d.title, body: d.body, created_at: d.created_at };
    }
  }

  async function post(url, payload, label) {
    try {
      return await ctx.fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      if (err && err.name === 'TimeoutError') throw new Error(`${label}: quá thời gian chờ (8 giây)`);
      const code = err?.cause?.code || err?.code || err?.message || 'lỗi mạng';
      const hint =
        label === 'Telegram'
          ? '. Nhà mạng Việt Nam đang chặn Telegram từ 2025; nếu máy chủ đặt ở Việt Nam, hãy dùng webhook (Discord, Slack...)'
          : '';
      throw new Error(`${label}: không kết nối được (${code})${hint}`);
    }
  }

  async function deliver(d) {
    const text = `[Chấm công] ${d.title}\n${d.body}`.slice(0, 4000);
    if (typeof ctx.fetch !== 'function') throw new Error('Máy chủ không có fetch (cần Node.js 18 trở lên)');
    let res;
    let label;
    if (d.channel === 'telegram') {
      label = 'Telegram';
      res = await post(
        `https://api.telegram.org/bot${cfg.telegramBotToken}/sendMessage`,
        { chat_id: cfg.telegramChatId, text, disable_web_page_preview: true },
        label,
      );
    } else if (d.channel === 'webhook') {
      label = 'Webhook';
      res = await post(cfg.webhookUrl, webhookBody(d, text), label);
    } else {
      throw new Error(`Kênh không hỗ trợ: ${d.channel}`);
    }
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 200);
      } catch {
        detail = '';
      }
      throw new Error(`${label} trả về mã ${res.status}${detail ? `: ${detail}` : ''}`);
    }
  }

  let flushing = null;
  /** Gửi mọi thông báo đã đến hạn trong hàng đợi. Gọi song song cũng chỉ chạy một lượt. */
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      const due = db
        .prepare("SELECT * FROM notification_deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY id LIMIT 50")
        .all(nowIso());
      for (const d of due) {
        const claimed = db.prepare("UPDATE notification_deliveries SET status = 'sending' WHERE id = ? AND status = 'pending'").run(d.id);
        if (!claimed.changes) continue;
        const attempts = d.attempts + 1;
        try {
          await deliver(d);
          db.prepare("UPDATE notification_deliveries SET status = 'sent', attempts = ?, sent_at = ?, last_error = NULL WHERE id = ?").run(
            attempts,
            nowIso(),
            d.id,
          );
        } catch (err) {
          const msg = hideSecrets(err && err.message);
          if (attempts >= MAX_ATTEMPTS) {
            db.prepare("UPDATE notification_deliveries SET status = 'failed', attempts = ?, last_error = ? WHERE id = ?").run(attempts, msg, d.id);
          } else {
            const next = new Date(now() + RETRY_DELAYS_MS[attempts - 1]).toISOString();
            db.prepare(
              "UPDATE notification_deliveries SET status = 'pending', attempts = ?, last_error = ?, next_attempt_at = ? WHERE id = ?",
            ).run(attempts, msg, next, d.id);
          }
        }
      }
    })().finally(() => {
      flushing = null;
    });
    return flushing;
  }

  /** Gửi thông báo thử ra mọi kênh đã cấu hình và chờ kết quả. */
  async function sendTest(user) {
    if (!channels().length) return null;
    const before = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM notification_deliveries').get().m;
    send({
      to: 'managers',
      external: true,
      type: 'test',
      title: 'Thông báo thử',
      body: `${user.full_name} (${user.employee_code}) gửi thử lúc ${msToHm(now())} ngày ${localDate(ctx.today().date)}. Nhận được tin này là kênh đã hoạt động.`,
    });
    await flush();
    return db
      .prepare('SELECT channel, status, last_error FROM notification_deliveries WHERE id > ? ORDER BY id')
      .all(before);
  }

  function status() {
    const counts = Object.fromEntries(
      db.prepare('SELECT status, COUNT(*) AS n FROM notification_deliveries GROUP BY status').all().map((r) => [r.status, r.n]),
    );
    return {
      channels: { telegram: channels().includes('telegram'), webhook: channels().includes('webhook') },
      webhook_kind: cfg.webhookUrl ? webhookKind(cfg.webhookUrl) : null,
      deliveries: { pending: (counts.pending || 0) + (counts.sending || 0), sent: counts.sent || 0, failed: counts.failed || 0 },
      recent_failures: db
        .prepare(
          `SELECT id, channel, title, last_error, attempts, created_at FROM notification_deliveries
           WHERE last_error IS NOT NULL ORDER BY id DESC LIMIT 5`,
        )
        .all(),
      reminders: {
        checkout_reminder_minutes: cfg.checkoutReminderMinutes,
        no_checkin_alert_minutes: cfg.noCheckinAlertMinutes,
        forgot_checkout_alert: !!cfg.forgotCheckoutAlert,
      },
      jobs_running: !!timer,
    };
  }

  // ── Nhắc việc tự động ──
  const markOnce = db.prepare('INSERT OR IGNORE INTO notify_reminders (kind, ref_id, sent_at) VALUES (?,?,?)');
  const once = (kind, id) => markOnce.run(kind, id, nowIso()).changes === 1;

  /** Chạy một lượt kiểm tra; trả về số thông báo đã tạo. Máy chủ gọi mỗi phút. */
  function runReminders() {
    const nowMs = now();
    const today = ctx.today().date;
    const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
    let sent = 0;

    // Đã vào ca mà chưa chấm công ra
    const open = db
      .prepare(
        `SELECT a.id, a.user_id, a.work_date, a.check_in_at, sh.name, sh.start_time, sh.end_time,
                u.employee_code, u.full_name
         FROM attendance a JOIN shifts sh ON sh.id = a.shift_id JOIN users u ON u.id = a.user_id
         WHERE a.check_out_at IS NULL AND a.work_date IN (?, ?)`,
      )
      .all(yesterday, today);
    for (const r of open) {
      const end = localMs(r.work_date, r.end_time);
      const deadline = end + lateOutMinutes * 60000;
      const remindAt = end + cfg.checkoutReminderMinutes * 60000;
      if (cfg.checkoutReminderMinutes > 0 && nowMs >= remindAt && nowMs < deadline && nowMs - remindAt <= REMINDER_LOOKBACK_MS) {
        if (once('checkout_reminder', r.id)) {
          send({
            to: r.user_id,
            type: 'checkout_reminder',
            title: 'Bạn chưa chấm công ra',
            body: `${r.name} (${r.start_time}-${r.end_time}) ngày ${localDate(r.work_date)} đã kết thúc. Hãy quét mã để chấm công ra trước ${msToHm(deadline)}; sau giờ đó cần quản lý sửa giúp.`,
            subjectUserId: r.user_id,
          });
          sent++;
        }
      }
      if (cfg.forgotCheckoutAlert && nowMs >= deadline && nowMs - deadline <= REMINDER_LOOKBACK_MS) {
        if (once('forgot_checkout', r.id)) {
          send({
            to: 'managers',
            type: 'forgot_checkout',
            title: 'Nhân viên quên chấm công ra',
            body: `${r.full_name} (${r.employee_code}) đã vào ${r.name} ngày ${localDate(r.work_date)} lúc ${localTime(r.check_in_at)} nhưng đến ${msToHm(deadline)} vẫn chưa chấm công ra. Vào tab Lịch để bổ sung giờ ra.`,
            subjectUserId: r.user_id,
          });
          sent++;
        }
      }
    }

    // Đang trong ca mà chưa chấm công vào
    if (cfg.noCheckinAlertMinutes > 0) {
      const missing = db
        .prepare(
          `SELECT s.id, s.user_id, s.work_date, sh.name, sh.start_time, sh.end_time, u.employee_code, u.full_name
           FROM schedules s JOIN shifts sh ON sh.id = s.shift_id JOIN users u ON u.id = s.user_id
           LEFT JOIN attendance a ON a.user_id = s.user_id AND a.work_date = s.work_date AND a.shift_id = s.shift_id
           WHERE s.work_date = ? AND a.id IS NULL AND u.active = 1`,
        )
        .all(today);
      for (const r of missing) {
        const alertAt = localMs(r.work_date, r.start_time) + cfg.noCheckinAlertMinutes * 60000;
        const end = localMs(r.work_date, r.end_time);
        if (nowMs >= alertAt && nowMs < end && once('no_checkin', r.id)) {
          send({
            to: 'managers',
            type: 'no_checkin',
            title: 'Nhân viên chưa chấm công vào',
            body: `${r.full_name} (${r.employee_code}) có ${r.name} (${r.start_time}-${r.end_time}) hôm nay nhưng đến ${msToHm(nowMs)} vẫn chưa chấm công vào.`,
            subjectUserId: r.user_id,
          });
          sent++;
        }
      }
    }
    return sent;
  }

  let timer = null;
  /** Bắt đầu việc nền: mỗi phút chạy nhắc việc và gửi hàng đợi. Chỉ server.js gọi. */
  function startJobs(intervalMs = 60000) {
    if (timer) return;
    // Lần chạy trước bị tắt giữa lúc đang gửi: đưa các tin đó về hàng chờ (có thể trùng một tin, không mất tin).
    const stuck = db.prepare("UPDATE notification_deliveries SET status = 'pending' WHERE status = 'sending'").run().changes;
    if (stuck) console.warn(`[thông báo] ${stuck} tin bị gián đoạn lần trước sẽ được gửi lại`);
    const tick = () => {
      try {
        runReminders();
      } catch (err) {
        console.error('[thông báo] lỗi khi chạy nhắc việc:', err.message);
      }
      flush().catch((err) => console.error('[thông báo] lỗi khi gửi:', hideSecrets(err.message)));
    };
    timer = setInterval(tick, intervalMs);
    timer.unref();
    setTimeout(tick, 5000).unref();
  }
  function stopJobs() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { send, flush, sendTest, status, runReminders, startJobs, stopJobs, channels, localDate, localTime, money };
};
