'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, localMs } = require('./helpers');

const D = '2026-12-07';
const TOKEN = '123456:SECRET-bot-token';

/** fetch giả: ghi lại mọi lần gọi; status quyết định kết quả trả về. */
function fakeFetch(status = 200) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    return { ok: fn.status < 400, status: fn.status, text: async () => (fn.status < 400 ? '{"ok":true}' : `{"ok":false,"description":"lỗi ${fn.status} ${url}"}`) };
  };
  fn.status = status;
  fn.calls = calls;
  return fn;
}

const withChannels = (fetch) => ({
  fetch,
  notify: { telegramBotToken: TOKEN, telegramChatId: '-1001', webhookUrl: 'https://hooks.example.com/abc', autoFlush: false },
});

test('thông báo cho quản lý được đẩy ra Telegram và webhook, đúng nội dung, không lộ token', async (t) => {
  const fetch = fakeFetch();
  const s = await start(withChannels(fetch));
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Thai Dang Nguyen');
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: emp.employee.id, shift_id: 1, work_date: D } });
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM notification_deliveries').get().n, 0, 'thông báo cho nhân viên không đẩy ra ngoài');

  s.clock.ms = localMs(D, '09:00');
  const out = await s.api('POST', '/api/auth/logout', { token: emp.token });
  assert.equal(out.body.notified, 1);
  await s.ctx.services.notify.flush();

  assert.equal(fetch.calls.length, 2);
  const tg = fetch.calls.find((c) => c.url.includes('api.telegram.org'));
  assert.equal(tg.url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
  assert.equal(tg.body.chat_id, '-1001');
  assert.match(tg.body.text, /^\[Chấm công\] Nhân viên đăng xuất trong giờ làm\n/);
  assert.match(tg.body.text, /Thai Dang Nguyen .* đăng xuất lúc 09:00 ngày 07\/12\/2026/);
  const wh = fetch.calls.find((c) => c.url === 'https://hooks.example.com/abc');
  assert.equal(wh.body.type, 'logout_during_work');
  assert.equal(wh.body.text, wh.body.content);

  const st = (await s.api('GET', '/api/notify/status', { token: mgr })).body;
  assert.deepEqual(st.channels, { telegram: true, webhook: true });
  assert.equal(st.deliveries.sent, 2);
  assert.equal(JSON.stringify(st).includes(TOKEN), false);
  assert.equal((await s.api('GET', '/api/notify/status', { token: emp.token })).status, 403);
});

test('gửi lỗi thì thử lại sau 1 phút rồi 5 phút, tối đa 3 lần; lỗi không chứa token', async (t) => {
  const fetch = fakeFetch(500);
  const s = await start({ ...withChannels(fetch), notify: { telegramBotToken: TOKEN, telegramChatId: '-1001', autoFlush: false } });
  t.after(s.close);
  const n = s.ctx.services.notify;
  n.send({ to: 'managers', type: 'x', title: 'Thử', body: 'Nội dung' });
  const row = () => s.db.prepare('SELECT * FROM notification_deliveries').get();

  await n.flush();
  assert.equal(row().status, 'pending');
  assert.equal(row().attempts, 1);
  assert.match(row().last_error, /Telegram trả về mã 500/);
  assert.equal(row().last_error.includes(TOKEN), false);
  await n.flush(); // chưa tới giờ thử lại
  assert.equal(row().attempts, 1);

  s.clock.ms += 60 * 1000;
  await n.flush();
  assert.equal(row().attempts, 2);
  s.clock.ms += 4 * 60 * 1000;
  await n.flush();
  assert.equal(row().attempts, 2, 'lần 3 phải chờ đủ 5 phút');
  s.clock.ms += 60 * 1000;
  await n.flush();
  assert.equal(row().attempts, 3);
  assert.equal(row().status, 'failed');
  assert.equal(fetch.calls.length, 3);

  // gửi lại thành công khi kênh hoạt động trở lại (thông báo mới)
  fetch.status = 200;
  n.send({ to: 'managers', type: 'x', title: 'Thử 2', body: 'Nội dung' });
  await n.flush();
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM notification_deliveries WHERE status = 'sent'").get().n, 1);
});

test('nhân viên được báo khi có lịch mới, lịch bị hủy, chấm công hay lương bị quản lý sửa', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr, 'Le Van B', 300000);
  const id = emp.employee.id;
  const mine = async () => (await s.api('GET', '/api/notifications', { token: emp.token })).body.notifications;

  const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: id, shift_id: 1, work_dates: dates } });
  let list = await mine();
  assert.equal(list[0].type, 'schedule_added');
  assert.equal(list[0].body, 'Bạn được xếp Ca sáng (06:00-12:00) vào 07/12/2026, 08/12/2026, 09/12/2026, 10/12/2026, 11/12/2026 và 2 ngày khác.');
  // xếp trùng thì không báo lại
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: id, shift_id: 1, work_date: D } });
  assert.equal((await mine()).length, 1);

  const sched = (await s.api('GET', '/api/schedules?from=2026-12-13&to=2026-12-13', { token: mgr })).body.schedules[0];
  await s.api('DELETE', `/api/schedules/${sched.id}`, { token: mgr });
  list = await mine();
  assert.equal(list[0].type, 'schedule_removed');
  assert.match(list[0].body, /Lịch Ca sáng ngày 13\/12\/2026 của bạn đã bị quản lý hủy/);

  s.clock.ms = localMs(D, '13:00');
  await s.api('POST', '/api/attendance', {
    token: mgr,
    body: { user_id: id, shift_id: 1, work_date: D, check_in: '06:10', check_out: '11:30', reason: 'Điện thoại hết pin' },
  });
  list = await mine();
  assert.equal(list[0].type, 'attendance_edited');
  assert.equal(list[0].body, 'Quan Ly đã bổ sung chấm công Ca sáng ngày 07/12/2026: vào 06:10, ra 11:30. Lý do: Điện thoại hết pin');

  await s.api('PUT', `/api/salary/${id}/${D}`, { token: mgr, body: { amount: 1350000, note: 'Trừ 15 phút' } });
  list = await mine();
  assert.equal(list[0].type, 'salary_edited');
  assert.equal(list[0].body, 'Lương ngày 07/12/2026 của bạn được quản lý điều chỉnh thành 1.350.000 đ. Ghi chú: Trừ 15 phút');
  // quản lý không nhận các thông báo này
  const mgrList = (await s.api('GET', '/api/notifications', { token: mgr })).body.notifications;
  assert.ok(mgrList.every((n) => !['schedule_added', 'attendance_edited', 'salary_edited'].includes(n.type)));
});

test('nhắc việc: nhắc nhân viên chấm ra, báo quản lý quên chấm ra và chưa chấm vào; mỗi việc chỉ một lần', async (t) => {
  const fetch = fakeFetch();
  const s = await start(withChannels(fetch));
  t.after(s.close);
  const mgr = await s.managerToken();
  const a = await s.newEmployee(mgr, 'Nguyen A');
  const b = await s.newEmployee(mgr, 'Tran B');
  for (const u of [a, b]) await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: u.employee.id, shift_id: 1, work_date: D } });
  const n = s.ctx.services.notify;
  const types = () => s.db.prepare('SELECT type, recipient_id FROM notifications ORDER BY id').all();
  const count = (type) => types().filter((x) => x.type === type).length;

  s.clock.ms = localMs(D, '06:05');
  await s.api('POST', '/api/attendance/scan', { token: a.token, body: { token: await s.qr(mgr) } }); // A vào ca, B không

  s.clock.ms = localMs(D, '06:29');
  assert.equal(n.runReminders(), 0);
  s.clock.ms = localMs(D, '06:30');
  assert.equal(n.runReminders(), 1);
  assert.equal(count('no_checkin'), 1);
  const alert = s.db.prepare("SELECT body FROM notifications WHERE type = 'no_checkin'").get().body;
  assert.equal(alert, `Tran B (${b.employee.employee_code}) có Ca sáng (06:00-12:00) hôm nay nhưng đến 06:30 vẫn chưa chấm công vào.`);
  s.clock.ms = localMs(D, '07:00');
  assert.equal(n.runReminders(), 0, 'không báo lại');

  s.clock.ms = localMs(D, '12:14');
  assert.equal(n.runReminders(), 0);
  s.clock.ms = localMs(D, '12:15');
  assert.equal(n.runReminders(), 1);
  const remind = s.db.prepare("SELECT recipient_id, body FROM notifications WHERE type = 'checkout_reminder'").get();
  assert.equal(remind.recipient_id, a.employee.id);
  assert.match(remind.body, /trước 14:00/);
  assert.equal(n.runReminders(), 0);

  s.clock.ms = localMs(D, '14:00');
  assert.equal(n.runReminders(), 1);
  assert.equal(count('forgot_checkout'), 1);
  assert.match(s.db.prepare("SELECT body FROM notifications WHERE type = 'forgot_checkout'").get().body, /lúc 06:05 nhưng đến 14:00 vẫn chưa chấm công ra/);
  assert.equal(n.runReminders(), 0);
  // báo quản lý được đẩy ra ngoài, nhắc nhân viên thì không
  await n.flush();
  assert.equal(fetch.calls.length, 2 * 2, 'no_checkin và forgot_checkout, mỗi cái 2 kênh');
  assert.ok(fetch.calls.every((c) => !/Bạn chưa chấm công ra/.test(c.body.text)));
});

test('nhắc việc: bỏ qua sự việc cũ hơn 6 giờ và tôn trọng cấu hình tắt', async (t) => {
  const s = await start({ notify: { checkoutReminderMinutes: 0, noCheckinAlertMinutes: 0, forgotCheckoutAlert: true, autoFlush: false } });
  t.after(s.close);
  const mgr = await s.managerToken();
  const a = await s.newEmployee(mgr, 'Nguyen A');
  await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: a.employee.id, shift_id: 1, work_date: D } });
  s.clock.ms = localMs(D, '06:05');
  await s.api('POST', '/api/attendance/scan', { token: a.token, body: { token: await s.qr(mgr) } });
  const n = s.ctx.services.notify;
  s.clock.ms = localMs(D, '12:30');
  assert.equal(n.runReminders(), 0, 'đã tắt nhắc chấm ra và báo chưa chấm vào');
  s.clock.ms = localMs(D, '21:00'); // hạn chấm ra là 14:00, đã quá 7 giờ: coi là chuyện cũ, không báo dồn
  assert.equal(n.runReminders(), 0);
});

test('kiểm tra sức khỏe công khai; gửi thử cần cấu hình và được ghi nhật ký', async (t) => {
  const s = await start();
  t.after(s.close);
  const h = await s.api('GET', '/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.body.ok, true);
  assert.equal(h.body.env, 'development');
  assert.match(h.body.version, /^\d+\.\d+\.\d+$/);
  assert.equal(h.body.today, D);
  const mgr = await s.managerToken();
  const r = await s.api('POST', '/api/notify/test', { token: mgr });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'NOT_CONFIGURED');

  const fetch = fakeFetch();
  const s2 = await start(withChannels(fetch));
  t.after(s2.close);
  const mgr2 = await s2.managerToken();
  const ok = await s2.api('POST', '/api/notify/test', { token: mgr2 });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.results.map((x) => [x.channel, x.status]), [['telegram', 'sent'], ['webhook', 'sent']]);
  assert.match(fetch.calls[0].body.text, /Thông báo thử/);
  const log = (await s2.api('GET', `/api/audit-log?from=${D}&to=${D}&action=notify.test`, { token: mgr2 })).body.entries;
  assert.equal(log.length, 1);
  assert.equal(log[0].action_label, 'Gửi thông báo thử');
});

test('khởi động lại máy chủ: tin đang gửi dở được đưa về hàng chờ và gửi lại', async (t) => {
  const fetch = fakeFetch();
  const s = await start(withChannels(fetch));
  t.after(s.close);
  const n = s.ctx.services.notify;
  n.send({ to: 'managers', type: 'x', title: 'Dở dang', body: 'Nội dung' });
  s.db.prepare("UPDATE notification_deliveries SET status = 'sending'").run(); // giả lập máy chủ tắt giữa chừng
  n.startJobs(3600000);
  t.after(() => n.stopJobs());
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM notification_deliveries WHERE status = 'pending'").get().n, 2);
  await n.flush();
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM notification_deliveries WHERE status = 'sent'").get().n, 2);
  assert.equal((await s.api('GET', '/api/notify/status', { token: await s.managerToken() })).body.jobs_running, true);
});

test('webhook gửi đúng dạng cho Discord, Slack, Google Chat; lỗi mạng Telegram có gợi ý và không lộ token', async (t) => {
  const cases = [
    ['https://discord.com/api/webhooks/1/abc', 'discord', ['content']],
    ['https://hooks.slack.com/services/T/B/x', 'slack', ['text']],
    ['https://chat.googleapis.com/v1/spaces/A/messages?key=k&token=t', 'googlechat', ['text']],
    ['https://n8n.example.com/webhook/x', 'generic', ['body', 'content', 'created_at', 'text', 'title', 'type']],
  ];
  for (const [url, kind, keys] of cases) {
    const fetch = fakeFetch();
    const s = await start({ fetch, notify: { webhookUrl: url, autoFlush: false } });
    t.after(s.close);
    s.ctx.services.notify.send({ to: 'managers', type: 'x', title: 'Tiêu đề', body: 'Nội dung' });
    await s.ctx.services.notify.flush();
    assert.deepEqual(Object.keys(fetch.calls[0].body).sort(), keys, kind);
    assert.equal(s.ctx.services.notify.status().webhook_kind, kind);
  }

  const broken = async (url) => {
    const e = new TypeError('fetch failed');
    e.cause = { code: 'ECONNRESET', message: `socket hang up ${url}` };
    throw e;
  };
  const s = await start({ fetch: broken, notify: { telegramBotToken: TOKEN, telegramChatId: '-1', autoFlush: false } });
  t.after(s.close);
  s.ctx.services.notify.send({ to: 'managers', type: 'x', title: 'T', body: 'B' });
  await s.ctx.services.notify.flush();
  const err = s.db.prepare('SELECT last_error FROM notification_deliveries').get().last_error;
  assert.match(err, /Telegram: không kết nối được \(ECONNRESET\)\. Nhà mạng Việt Nam đang chặn Telegram/);
  assert.equal(err.includes(TOKEN), false);
});
