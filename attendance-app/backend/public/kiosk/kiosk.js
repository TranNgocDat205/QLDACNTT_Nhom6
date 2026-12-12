'use strict';
// Trang kiosk: hiện mã QR và danh sách người vừa chấm công. Mọi chữ lấy từ máy chủ đều được gán bằng textContent.
(function () {
  const POLL_MS = 3000;
  const MAX_ROWS = 30; // số dòng tối đa dựng sẵn; dòng nào không đủ chỗ trên màn hình sẽ được ẩn
  const QR_STALE_MS = 60000; // mã QR quá 60 giây không đổi mới = mất kết nối, ẩn đi
  const KEY_STORE = 'kiosk_key';
  const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');

  let key = null;
  let offsetMs = 0; // chênh lệch giữa đồng hồ máy chủ và đồng hồ máy kiosk
  let tzMin = 420;
  let lastOkAt = 0;
  let qrToken = null;
  let qrInfo = { refreshIn: 30, max: 30, at: 0 };
  let nextShiftText = '';
  let seen = null; // tập các sự kiện đã thấy; null = chưa có lần tải đầu
  let boardDate = null;
  let boardSig = '';
  let boardTotal = 0;
  let queue = [];
  let showing = false;
  let polling = false;

  // ───────── Khóa thiết bị ─────────
  function loadKey() {
    const m = /(?:^#|&)key=([^&]+)/.exec(location.hash);
    if (m) {
      const k = decodeURIComponent(m[1]);
      try { localStorage.setItem(KEY_STORE, k); } catch (_) { /* trình duyệt chặn lưu: vẫn chạy trong phiên này */ }
      history.replaceState(null, '', location.pathname + location.search); // xóa khóa khỏi thanh địa chỉ
      return k;
    }
    try { return localStorage.getItem(KEY_STORE); } catch (_) { return null; }
  }

  // Hai cách vào: đăng nhập bằng tài khoản kiosk (mặc định) hoặc dán khóa thiết bị do quản lý cấp
  let pairMode = 'login';
  function setPairMode(mode) {
    pairMode = mode;
    const login = mode === 'login';
    $('loginFields').classList.toggle('hidden', !login);
    $('keyFields').classList.toggle('hidden', login);
    $('pairTitle').textContent = login ? 'Đăng nhập máy kiosk' : 'Nhập khóa thiết bị';
    $('pairHint').textContent = login
      ? 'Nhập mã tài khoản và mật khẩu do quản lý cấp (lệnh npm run kiosk-account trên máy chủ). Mật khẩu chỉ dùng để đăng nhập, máy không lưu lại.'
      : 'Dán khóa thiết bị do quản lý cấp (lệnh npm run kiosk-key trên máy chủ).';
    $('pairSubmit').textContent = login ? 'Đăng nhập' : 'Kết nối';
    $('pairToggle').textContent = login ? 'Dùng khóa thiết bị thay cho tài khoản' : 'Dùng tài khoản kiosk';
    $('pairError').textContent = '';
    (login ? $('pairCode') : $('pairKey')).focus();
  }

  function showPair(message) {
    $('pair').classList.remove('hidden');
    $('pairKey').value = '';
    $('pairPass').value = ''; // không giữ mật khẩu trong ô nhập
    setPairMode(pairMode);
    $('pairError').textContent = message || '';
  }

  function unpair(message) {
    try { localStorage.removeItem(KEY_STORE); } catch (_) { /* bỏ qua */ }
    key = null;
    showPair(message);
  }

  // ───────── Thời gian (theo đồng hồ và múi giờ của máy chủ) ─────────
  const localDate = (ms) => new Date(ms + tzMin * 60000); // đọc bằng getUTC*
  function hm(iso) {
    if (!iso) return '--:--';
    const d = localDate(Date.parse(iso));
    return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }
  const hmToMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

  function tickClock() {
    const d = localDate(Date.now() + offsetMs);
    $('time').textContent = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
    $('date').textContent =
      WEEKDAYS[d.getUTCDay()] + ', ' + pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear();
    // thanh đếm ngược tới lần đổi mã QR
    const left = Math.max(0, qrInfo.refreshIn - (Date.now() - qrInfo.at) / 1000);
    $('meterBar').style.width = (qrToken ? (left / qrInfo.max) * 100 : 0) + '%';
    // mã QR cũ quá lâu thì ẩn đi để không ai quét mã đã hết hạn
    const stale = qrToken && qrInfo.at && Date.now() - qrInfo.at > QR_STALE_MS;
    $('qrStale').classList.toggle('hidden', !stale);
  }

  // ───────── Mã QR ─────────
  function drawQr(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 2;
    const cell = Math.max(4, Math.floor(640 / (n + quiet * 2)));
    const size = (n + quiet * 2) * cell;
    const canvas = $('qr');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, size, size);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) g.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
      }
    }
  }

  function renderQr(q) {
    const empty = !q.token;
    $('qrEmpty').classList.toggle('hidden', !empty);
    $('qr').classList.toggle('hidden', empty);
    $('qrHint').classList.toggle('hidden', empty);
    if (empty) {
      qrToken = null;
      $('qrEmptySub').textContent = nextShiftText;
      return;
    }
    if (q.token !== qrToken) {
      drawQr(q.token);
      qrToken = q.token;
    }
    qrInfo = { refreshIn: q.refresh_in, max: Math.max(30, q.refresh_in), at: Date.now() };
  }

  // ───────── Ca đang mở / ca kế tiếp ─────────
  function renderShiftLine(data) {
    const active = data.qr.active_shifts;
    if (active.length) {
      $('shiftLine').textContent = active.map((s) => s.name + ' · ' + s.start_time + '–' + s.end_time).join('   |   ');
      nextShiftText = '';
      return;
    }
    const d = localDate(Date.now() + offsetMs);
    const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
    const next = data.shifts.filter((s) => hmToMin(s.start_time) > minutes).sort((a, b) => hmToMin(a.start_time) - hmToMin(b.start_time))[0];
    nextShiftText = next ? 'Ca tiếp theo: ' + next.name + ' lúc ' + next.start_time : 'Hôm nay đã hết ca';
    $('shiftLine').textContent = nextShiftText;
  }

  // ───────── Bảng người chấm công ─────────
  function initials(name) {
    const w = name.trim().split(/\s+/);
    const a = w.length > 1 ? w[w.length - 2][0] : '';
    return (a + w[w.length - 1][0]).toUpperCase();
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function buildRow(r, fresh) {
    const li = el('li', 'row' + (fresh ? ' fresh' : ''));
    li.appendChild(el('div', 'avatar', initials(r.full_name)));
    const who = el('div', 'who');
    who.appendChild(el('div', 'name', r.full_name));
    who.appendChild(el('div', 'sub', r.shift_name + ' · ' + r.employee_code));
    li.appendChild(who);
    const when = el('div', 'when');
    if (r.check_out_at) {
      when.appendChild(el('div', 't', 'Ra ' + hm(r.check_out_at)));
      const early = r.early_leave_minutes > 0 ? 'Đã ra ca · về sớm ' + r.early_leave_minutes + ' phút' : 'Đã ra ca';
      when.appendChild(el('span', 'badge out', early));
    } else {
      when.appendChild(el('div', 't', 'Vào ' + hm(r.check_in_at)));
      when.appendChild(
        r.late_minutes > 0 ? el('span', 'badge late', 'Muộn ' + r.late_minutes + ' phút') : el('span', 'badge ok', 'Đúng giờ'),
      );
    }
    li.appendChild(when);
    return li;
  }

  function renderBoard(board) {
    $('statIn').textContent = board.checked_in;
    $('statOut').textContent = board.checked_out;
    $('statWait').textContent = Math.max(0, board.scheduled - board.checked_in);

    const events = [];
    for (const r of board.records) {
      events.push({ id: r.id + ':in', at: r.check_in_at, kind: 'in', r });
      if (r.check_out_at) events.push({ id: r.id + ':out', at: r.check_out_at, kind: 'out', r });
    }
    if (boardDate !== board.date) { seen = null; boardDate = board.date; boardSig = ''; }
    const fresh = seen ? events.filter((e) => !seen.has(e.id)) : [];
    const freshOut = new Set(fresh.map((e) => e.r.id));
    seen = new Set(events.map((e) => e.id));
    fresh.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).forEach(enqueueWelcome);

    const sig = board.records.map((r) => r.id + ':' + (r.check_out_at || '')).join('|');
    if (sig === boardSig) return; // không đổi thì không dựng lại, tránh chạy lại hiệu ứng
    boardSig = sig;
    const list = $('list');
    list.replaceChildren(...board.records.slice(0, MAX_ROWS).map((r) => buildRow(r, freshOut.has(r.id))));
    boardTotal = board.records.length;
    $('listEmpty').classList.toggle('hidden', boardTotal > 0);
    list.classList.toggle('hidden', boardTotal === 0);
    fitRows();
  }

  // Chỉ hiện những dòng nằm trọn trong khung, không cắt nửa dòng; phần còn lại gom vào "và N lượt khác"
  function fitRows() {
    const list = $('list');
    const items = Array.from(list.children);
    items.forEach((li) => li.classList.remove('gone'));
    let shown = items.length;
    for (let i = 0; i < items.length; i++) {
      if (items[i].offsetTop + items[i].offsetHeight > list.clientHeight + 1) { shown = i; break; }
    }
    items.forEach((li, i) => li.classList.toggle('gone', i >= shown));
    const extra = boardTotal - shown;
    $('more').textContent = extra > 0 ? 'và ' + extra + ' lượt chấm công khác' : '';
  }

  // ───────── Thông báo cho người vừa quét ─────────
  function enqueueWelcome(e) {
    queue.push(e);
    if (queue.length > 5) queue.shift();
    pump();
  }

  function pump() {
    if (showing || !queue.length) return;
    showing = true;
    const e = queue.shift();
    const r = e.r;
    const action = e.kind === 'in' ? 'Đã chấm công vào ca' : 'Đã chấm công ra ca';
    let sub = action + ' · ' + r.shift_name + ' · ' + hm(e.at);
    if (e.kind === 'in' && r.late_minutes > 0) sub += ' · muộn ' + r.late_minutes + ' phút';
    $('welcomeName').textContent = r.full_name;
    $('welcomeSub').textContent = sub;
    $('welcome').classList.remove('hidden');
    setTimeout(() => {
      $('welcome').classList.add('hidden');
      showing = false;
      setTimeout(pump, 300);
    }, queue.length > 1 ? 3000 : 6000);
  }

  // ───────── Vòng lặp lấy dữ liệu ─────────
  function setStatus(text) {
    const s = $('status');
    s.textContent = text || '';
    s.classList.toggle('hidden', !text);
  }

  function apply(data) {
    lastOkAt = Date.now();
    offsetMs = Date.parse(data.server_time) - Date.now();
    tzMin = data.tz_offset_minutes;
    setStatus('');
    renderShiftLine(data);
    renderQr(data.qr);
    renderBoard(data.board);
  }

  function start() {
    if (polling || !key) return; // chỉ chạy một vòng lấy dữ liệu
    polling = true;
    poll();
  }

  async function poll() {
    if (!key) { polling = false; return; }
    try {
      const res = await fetch('/api/kiosk/screen', { headers: { 'X-Kiosk-Key': key }, cache: 'no-store' });
      if (res.status === 401) {
        polling = false;
        unpair('Máy chưa được cấp quyền hoặc đã bị thu hồi (tài khoản bị khóa, đổi mật khẩu hoặc đăng nhập ở máy khác). Đăng nhập lại.');
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      apply(await res.json());
    } catch (_) {
      setStatus('Mất kết nối máy chủ, đang thử lại…');
    }
    setTimeout(poll, POLL_MS);
  }

  // ───────── Khởi động ─────────
  function pairDone(k) {
    try { localStorage.setItem(KEY_STORE, k); } catch (_) { /* bỏ qua */ }
    key = k;
    $('pairPass').value = '';
    $('pairKey').value = '';
    $('pair').classList.add('hidden');
    start();
  }

  $('pairToggle').addEventListener('click', () => setPairMode(pairMode === 'login' ? 'key' : 'login'));

  $('pair').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('pairError');
    err.textContent = '';
    if (pairMode === 'key') {
      const k = $('pairKey').value.trim();
      if (!k.startsWith('kiosk_')) { err.textContent = 'Khóa phải bắt đầu bằng kiosk_'; return; }
      pairDone(k);
      return;
    }
    const code = $('pairCode').value.trim();
    const password = $('pairPass').value;
    if (!code || !password) { err.textContent = 'Nhập mã tài khoản và mật khẩu'; return; }
    $('pairSubmit').disabled = true;
    try {
      const res = await fetch('/api/kiosk/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_code: code, password }),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.key === 'string') pairDone(data.key);
      else err.textContent = data.error || 'Đăng nhập không thành công';
    } catch (_) {
      err.textContent = 'Không kết nối được máy chủ';
    } finally {
      $('pairSubmit').disabled = false;
      $('pairPass').value = '';
    }
  });

  // Mở lại địa chỉ có #key=... khi trang đang mở: trình duyệt không nạp lại trang, nên phải nghe sự kiện này
  window.addEventListener('hashchange', () => {
    const k = loadKey();
    if (!k) return;
    key = k;
    $('pair').classList.add('hidden');
    start();
  });

  // Bấm F để vào/thoát toàn màn hình; con trỏ chuột tự ẩn sau 3 giây
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'f' && e.key !== 'F') return;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  });
  let idleTimer;
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.body.classList.add('idle'), 3000);
  };
  document.addEventListener('mousemove', wake);
  wake();

  window.addEventListener('resize', fitRows);
  setInterval(tickClock, 250);
  tickClock();
  key = loadKey();
  if (key) start();
  else showPair('');
})();
