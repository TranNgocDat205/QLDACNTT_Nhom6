'use strict';
// Kiểm tra nhanh (smoke test) một máy chủ đang chạy, thường là staging, sau mỗi lần cập nhật.
//
//   npm run smoke -- <địa chỉ máy chủ> <mã quản lý> <mật khẩu quản lý> [--send-test] [--allow-production]
//   ví dụ: npm run smoke -- http://localhost:3100 QL0001 Demo@12345 --send-test
//
// Thiếu tham số thì lấy từ biến môi trường SMOKE_BASE_URL, SMOKE_MANAGER_CODE, SMOKE_MANAGER_PASSWORD.
// Lệnh tạo 1 nhân viên tạm "Smoke ...", xếp lịch, quét QR, đăng xuất, rồi khóa nhân viên đó.
// Vì để lại dữ liệu thử nên mặc định từ chối chạy trên máy chủ có env=production.
// Mã thoát: 0 = mọi bước đạt hoặc bỏ qua có lý do, 1 = có bước lỗi, 2 = không chạy.

const crypto = require('crypto');

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
// PowerShell đôi khi bỏ mất dấu "--" của "npm run smoke -- ...", khi đó npm giữ cờ lại thành biến npm_config_*.
if (process.env.npm_config_send_test === 'true') flags.add('--send-test');
if (process.env.npm_config_allow_production === 'true') flags.add('--allow-production');
const pos = args.filter((a) => !a.startsWith('--'));
const base = (pos[0] || process.env.SMOKE_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
const managerCode = (pos[1] || process.env.SMOKE_MANAGER_CODE || process.env.MANAGER_CODE || '').trim().toUpperCase();
const managerPassword = pos[2] || process.env.SMOKE_MANAGER_PASSWORD || '';

if (!managerCode || !managerPassword) {
  console.error('Cách dùng: npm run smoke -- <địa chỉ máy chủ> <mã quản lý> <mật khẩu quản lý> [--send-test]');
  process.exit(2);
}

const results = [];
function record(status, name, detail = '') {
  results.push({ status, name, detail });
  const mark = { PASS: 'ĐẠT ', FAIL: 'LỖI ', SKIP: 'BỎ QUA' }[status];
  console.log(`[${mark}] ${name}${detail ? ` - ${detail}` : ''}`);
}

class SkipStep extends Error {}

async function step(name, fn) {
  try {
    const detail = await fn();
    record('PASS', name, detail || '');
    return true;
  } catch (err) {
    if (err instanceof SkipStep) record('SKIP', name, err.message);
    else record('FAIL', name, err.message);
    return false;
  }
}

async function api(method, url, { token, body } = {}) {
  let res;
  try {
    res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error(`không kết nối được ${base} (${err.cause?.code || err.message})`);
  }
  const data = await res.json().catch(() => null);
  return { status: res.status, body: data };
}

function expect(r, status, what) {
  if (r.status !== status) {
    const why = r.body?.error ? `: ${r.body.error}` : '';
    throw new Error(`${what} trả về ${r.status}, cần ${status}${why}`);
  }
  return r.body;
}

const hm = (s) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};

async function main() {
  console.log(`Kiểm tra nhanh máy chủ ${base}\n`);
  const ctx = {};

  const healthy = await step('Máy chủ sống và đọc được DB (GET /api/health)', async () => {
    const h = expect(await api('GET', '/api/health'), 200, 'health');
    if (!h.ok) throw new Error('DB không phản hồi');
    Object.assign(ctx, { env: h.env, today: h.today, localTime: h.local_time });
    return `môi trường ${h.env}, phiên bản ${h.version}, ngày ${h.today} ${h.local_time || ''}, chạy ${h.uptime_s}s`;
  });
  if (!healthy) return;
  if (ctx.env === 'production' && !flags.has('--allow-production')) {
    console.error('\nMáy chủ báo env=production. Lệnh smoke tạo dữ liệu thử nên không chạy. Thêm --allow-production nếu thật sự muốn.');
    process.exitCode = 2;
    return;
  }

  const loggedIn = await step('Quản lý đăng nhập', async () => {
    const r = await api('POST', '/api/auth/login', { body: { employee_code: managerCode, password: managerPassword } });
    const b = expect(r, 200, 'đăng nhập');
    if (b.user?.role !== 'manager') throw new Error(`${managerCode} không phải quản lý`);
    if (b.user?.must_change_password) throw new Error('tài khoản còn mật khẩu tạm: đăng nhập app và đổi mật khẩu trước');
    ctx.mgr = b.token;
  });
  if (!loggedIn) return;

  await step('Tạo nhân viên tạm và đổi mật khẩu lần đầu', async () => {
    const stamp = `${ctx.today} ${ctx.localTime || ''}`.trim();
    const c = expect(
      await api('POST', '/api/employees', { token: ctx.mgr, body: { full_name: `Smoke test ${stamp}`, hourly_rate: 1000 } }),
      201,
      'tạo nhân viên',
    );
    ctx.emp = c.employee;
    const login = expect(
      await api('POST', '/api/auth/login', { body: { employee_code: c.employee.employee_code, password: c.initial_password } }),
      200,
      'nhân viên đăng nhập',
    );
    const newPass = `Smoke-${crypto.randomBytes(9).toString('base64url')}`;
    const ch = expect(
      await api('POST', '/api/auth/change-password', {
        token: login.token,
        body: { old_password: c.initial_password, new_password: newPass },
      }),
      200,
      'đổi mật khẩu',
    );
    ctx.empToken = ch.token;
    return c.employee.employee_code;
  });

  await step('Xếp lịch ca đang diễn ra và quét QR chấm công vào', async () => {
    if (!ctx.empToken) throw new SkipStep('không có nhân viên tạm');
    const shifts = expect(await api('GET', '/api/shifts', { token: ctx.mgr }), 200, 'danh sách ca').shifts;
    const nowMin = hm(ctx.localTime || '00:00');
    const shift = shifts.find((s) => nowMin >= hm(s.start_time) - 30 && nowMin <= hm(s.end_time));
    if (!shift) throw new SkipStep(`lúc ${ctx.localTime} không có ca nào cho chấm công vào; chạy lại trong giờ làm`);
    expect(
      await api('POST', '/api/schedules', { token: ctx.mgr, body: { user_id: ctx.emp.id, shift_id: shift.id, work_date: ctx.today } }),
      201,
      'xếp lịch',
    );
    const qr = expect(await api('GET', '/api/qr/current', { token: ctx.mgr }), 200, 'lấy mã QR');
    const scan = await api('POST', '/api/attendance/scan', { token: ctx.empToken, body: { token: qr.token } });
    if (scan.body?.code === 'LOCATION_REQUIRED') {
      throw new SkipStep('máy chủ bật giới hạn vị trí (WORKPLACE_LAT/LNG), smoke không có GPS; thử quét bằng điện thoại thật');
    }
    const b = expect(scan, 200, 'quét QR');
    if (b.action !== 'check_in') throw new Error(`cần check_in, nhận ${b.action}`);
    ctx.checkedIn = true;
    ctx.shift = shift;
    return `${shift.name}, muộn ${b.late_minutes} phút`;
  });

  await step('Bảng chấm công trực tiếp có nhân viên tạm', async () => {
    if (!ctx.checkedIn) throw new SkipStep('chưa chấm công vào');
    const live = expect(await api('GET', '/api/attendance/live', { token: ctx.mgr }), 200, 'bảng trực tiếp');
    if (!JSON.stringify(live).includes(ctx.emp.employee_code)) throw new Error('không thấy nhân viên tạm trên bảng');
    return `${live.checked_in} người đã vào`;
  });

  await step('Cảnh báo đăng xuất trong giờ làm và báo cho quản lý', async () => {
    if (!ctx.checkedIn) throw new SkipStep('chưa chấm công vào');
    const check = expect(await api('GET', '/api/auth/logout-check', { token: ctx.empToken }), 200, 'logout-check');
    const out = expect(await api('POST', '/api/auth/logout', { token: ctx.empToken }), 200, 'đăng xuất');
    if (!check.warn) throw new SkipStep(`đang ngoài giờ ca (${ctx.shift.start_time}-${ctx.shift.end_time}) nên không cảnh báo`);
    if (!out.notified) throw new Error('đăng xuất trong giờ nhưng không quản lý nào được báo');
    const list = expect(await api('GET', '/api/notifications?limit=20', { token: ctx.mgr }), 200, 'thông báo');
    const found = list.notifications.some((n) => n.type === 'logout_during_work' && n.subject_user_id === ctx.emp.id);
    if (!found) throw new Error('quản lý không thấy thông báo đăng xuất');
    return `${out.notified} quản lý được báo`;
  });

  await step('Báo cáo tổng hợp hôm nay', async () => {
    const r = expect(await api('GET', `/api/reports/summary?from=${ctx.today}&to=${ctx.today}`, { token: ctx.mgr }), 200, 'báo cáo');
    if (!r.totals) throw new Error('thiếu phần tổng');
    return `${r.totals.employees} nhân viên, tỷ lệ đi làm ${r.totals.attendance_rate ?? '-'}%`;
  });

  await step('Nhật ký thao tác ghi việc tạo nhân viên tạm', async () => {
    if (!ctx.emp) throw new SkipStep('không có nhân viên tạm');
    const r = expect(
      await api('GET', `/api/audit-log?from=${ctx.today}&to=${ctx.today}&action=employee.create`, { token: ctx.mgr }),
      200,
      'nhật ký',
    );
    if (!JSON.stringify(r.entries).includes(ctx.emp.employee_code)) throw new Error('không thấy dòng nhật ký');
  });

  await step('Trạng thái kênh thông báo', async () => {
    const s = expect(await api('GET', '/api/notify/status', { token: ctx.mgr }), 200, 'notify/status');
    ctx.channels = Object.entries(s.channels).filter(([, on]) => on).map(([k]) => k);
    const d = s.deliveries;
    const text = `kênh: ${ctx.channels.join(', ') || 'chưa cấu hình'}; đã gửi ${d.sent}, chờ ${d.pending}, lỗi ${d.failed}; nhắc việc ${s.jobs_running ? 'đang chạy' : 'KHÔNG chạy'}`;
    if (!s.jobs_running) throw new Error(`${text}. Máy chủ phải chạy bằng npm start/dev/staging để bật nhắc việc`);
    return text;
  });

  if (flags.has('--send-test')) {
    await step('Gửi thông báo thử ra Telegram/webhook', async () => {
      const r = await api('POST', '/api/notify/test', { token: ctx.mgr });
      if (r.body?.code === 'NOT_CONFIGURED') throw new SkipStep('chưa cấu hình kênh nào');
      const b = expect(r, 200, 'notify/test');
      const bad = b.results.filter((x) => x.status !== 'sent');
      if (bad.length) throw new Error(bad.map((x) => `${x.channel}: ${x.last_error || x.status}`).join('; '));
      return b.results.map((x) => x.channel).join(', ');
    });
  }

  await step('Khóa nhân viên tạm', async () => {
    if (!ctx.emp) throw new SkipStep('không có nhân viên tạm');
    expect(await api('PATCH', `/api/employees/${ctx.emp.id}`, { token: ctx.mgr, body: { active: false } }), 200, 'khóa');
    return `${ctx.emp.employee_code} đã khóa (dữ liệu thử vẫn còn trong DB staging)`;
  });
}

main()
  .catch((err) => record('FAIL', 'Lỗi không lường trước', err.message))
  .finally(() => {
    if (process.exitCode === 2) return;
    const n = (s) => results.filter((r) => r.status === s).length;
    console.log(`\nKết quả: ${n('PASS')} đạt, ${n('SKIP')} bỏ qua, ${n('FAIL')} lỗi`);
    process.exitCode = n('FAIL') > 0 ? 1 : 0;
  });
