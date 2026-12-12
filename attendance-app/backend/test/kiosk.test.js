'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, localMs } = require('./helpers');

// Máy kiosk gọi API bằng khóa thiết bị (không phải JWT của người dùng)
async function kioskScreen(s, key) {
  const res = await fetch(s.base + '/api/kiosk/screen', { headers: key ? { 'x-kiosk-key': key } : {} });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

test('kiosk: quản lý cấp khóa, khóa chỉ trả về một lần và CSDL chỉ lưu bản băm', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr);

  const created = await s.api('POST', '/api/kiosk-devices', { token: mgr, body: { name: 'Quầy lễ tân' } });
  assert.equal(created.status, 201);
  assert.match(created.body.key, /^kiosk_[A-Za-z0-9_-]{40,}$/);
  assert.equal(created.body.device.name, 'Quầy lễ tân');
  assert.equal(created.body.device.active, true);

  // không lưu khóa dạng rõ
  const row = s.db.prepare('SELECT * FROM kiosk_devices WHERE id = ?').get(created.body.device.id);
  assert.notEqual(row.key_hash, created.body.key);
  assert.equal(JSON.stringify(row).includes(created.body.key), false);

  // danh sách không lộ khóa hay bản băm
  const list = await s.api('GET', '/api/kiosk-devices', { token: mgr });
  assert.equal(list.body.devices.length, 1);
  assert.equal(JSON.stringify(list.body).includes(created.body.key), false);
  assert.equal(JSON.stringify(list.body).includes(row.key_hash), false);

  // chỉ quản lý được cấp, xem, thu hồi
  for (const [m, p, b] of [['POST', '/api/kiosk-devices', { name: 'x' }], ['GET', '/api/kiosk-devices'], ['DELETE', '/api/kiosk-devices/1']]) {
    assert.equal((await s.api(m, p, { token: emp.token, body: b })).status, 403, `${m} ${p} với nhân viên`);
    assert.equal((await s.api(m, p, { body: b })).status, 401, `${m} ${p} không đăng nhập`);
  }
  assert.equal((await s.api('POST', '/api/kiosk-devices', { token: mgr, body: { name: '  ' } })).status, 400);
});

test('kiosk: màn hình cần khóa hợp lệ; khóa không dùng được cho API nào khác; thu hồi có hiệu lực ngay', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const { body: { key, device } } = await s.api('POST', '/api/kiosk-devices', { token: mgr, body: { name: 'Cổng chính' } });

  assert.equal((await kioskScreen(s)).status, 401);
  assert.equal((await kioskScreen(s, 'kiosk_sai')).status, 401);
  assert.equal((await kioskScreen(s, 'x'.repeat(500))).status, 401);
  const ok = await kioskScreen(s, key);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(ok.body.device.name, 'Cổng chính');
  assert.equal(ok.body.tz_offset_minutes, 420);
  assert.equal(ok.body.shifts.length, 3);

  // khóa kiosk không mở được API nào của người dùng, dù đặt vào header nào
  for (const path of ['/api/employees', '/api/qr/current', '/api/attendance/live', '/api/me']) {
    const asBearer = await s.api('GET', path, { token: key });
    assert.equal(asBearer.status, 401, path);
    const asHeader = await fetch(s.base + path, { headers: { 'x-kiosk-key': key } });
    assert.equal(asHeader.status, 401, path);
  }

  // thu hồi
  assert.equal((await s.api('DELETE', `/api/kiosk-devices/${device.id}`, { token: mgr })).status, 204);
  assert.equal((await kioskScreen(s, key)).status, 401);
  assert.equal((await s.api('DELETE', '/api/kiosk-devices/999', { token: mgr })).status, 404);
  const list = await s.api('GET', '/api/kiosk-devices', { token: mgr });
  assert.equal(list.body.devices[0].active, false); // còn lại để tra lịch sử
});

test('kiosk: mã QR chỉ có trong giờ ca và quét được; bảng hiện người chấm công vào/ra', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const a = await s.newEmployee(mgr, 'Nguyen An');
  const b = await s.newEmployee(mgr, 'Le Binh');
  const date = '2026-12-07';
  for (const e of [a, b]) {
    await s.api('POST', '/api/schedules', { token: mgr, body: { user_id: e.employee.id, shift_id: 1, work_date: date } });
  }
  const { body: { key } } = await s.api('POST', '/api/kiosk-devices', { token: mgr, body: { name: 'Kiosk' } });

  // ngoài giờ: không có mã QR
  s.clock.ms = localMs(date, '03:00');
  const off = (await kioskScreen(s, key)).body;
  assert.equal(off.qr.token, null);
  assert.deepEqual(off.qr.active_shifts, []);
  assert.equal(off.board.records.length, 0);

  // trong giờ: có mã, nhân viên quét mã lấy từ KIOSK (không cần tài khoản quản lý) vẫn chấm công được
  s.clock.ms = localMs(date, '06:00');
  const on = (await kioskScreen(s, key)).body;
  assert.ok(on.qr.token);
  assert.equal(on.qr.active_shifts[0].name, 'Ca sáng');
  assert.equal(on.board.scheduled, 2);
  const scanA = await s.api('POST', '/api/attendance/scan', { token: a.token, body: { token: on.qr.token } });
  assert.equal(scanA.status, 200);
  assert.equal(scanA.body.action, 'check_in');

  s.clock.ms = localMs(date, '06:07');
  const t2 = (await kioskScreen(s, key)).body.qr.token;
  assert.equal((await s.api('POST', '/api/attendance/scan', { token: b.token, body: { token: t2 } })).status, 200);

  const board = (await kioskScreen(s, key)).body.board;
  assert.equal(board.checked_in, 2);
  assert.deepEqual(board.records.map((r) => r.full_name), ['Le Binh', 'Nguyen An']); // người vừa chấm ở đầu
  assert.equal(board.records[0].late_minutes, 7);

  s.clock.ms = localMs(date, '09:00');
  const t3 = (await kioskScreen(s, key)).body.qr.token;
  await s.api('POST', '/api/attendance/scan', { token: a.token, body: { token: t3 } });
  const after = (await kioskScreen(s, key)).body.board;
  assert.equal(after.checked_out, 1);
  assert.equal(after.records[0].full_name, 'Nguyen An');

  // máy kiosk ghi mốc "thấy lần cuối"
  const dev = (await s.api('GET', '/api/kiosk-devices', { token: mgr })).body.devices[0];
  assert.ok(dev.last_seen_at);
});

test('kiosk: trang tĩnh phục vụ được, không chứa khóa và có chính sách CSP', async (t) => {
  const s = await start();
  t.after(s.close);
  for (const [p, type] of [['/kiosk/', 'text/html'], ['/kiosk/kiosk.js', 'javascript'], ['/kiosk/kiosk.css', 'text/css'], ['/kiosk/vendor/qrcode.js', 'javascript']]) {
    const res = await fetch(s.base + p);
    assert.equal(res.status, 200, p);
    assert.ok(res.headers.get('content-type').includes(type), p);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  }
  const html = await (await fetch(s.base + '/kiosk/')).text();
  assert.ok(html.includes('id="qr"'));
  assert.equal(/kiosk_[A-Za-z0-9_-]{20,}/.test(html), false);
  assert.equal((await fetch(s.base + '/kiosk/../src/app.js')).status === 200 && (await (await fetch(s.base + '/kiosk/../src/app.js')).text()).includes('createApp'), false);
});

// ───────── Tài khoản máy kiosk (mã + mật khẩu → khóa thiết bị) ─────────
async function kioskLogin(s, account_code, password) {
  const res = await fetch(s.base + '/api/kiosk/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account_code, password }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test('kiosk: quản lý tạo tài khoản kiosk, mật khẩu chỉ trả một lần, CSDL chỉ lưu bản băm, chỉ quản lý được dùng', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const emp = await s.newEmployee(mgr);

  const a = await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'Quầy lễ tân' } });
  assert.equal(a.status, 201);
  assert.equal(a.body.account.account_code, 'KIOSK01');
  assert.equal(a.body.account.device, null);
  assert.match(a.body.initial_password, /^[A-Za-z0-9]{12}$/);
  const b = await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'Cổng sau' } });
  assert.equal(b.body.account.account_code, 'KIOSK02');

  const row = s.db.prepare('SELECT * FROM kiosk_accounts WHERE id = ?').get(a.body.account.id);
  assert.equal(JSON.stringify(row).includes(a.body.initial_password), false);
  const list = await s.api('GET', '/api/kiosk-accounts', { token: mgr });
  assert.equal(list.body.accounts.length, 2);
  assert.equal(JSON.stringify(list.body).includes('password'), false);
  assert.equal(JSON.stringify(list.body).includes(row.password_hash), false);

  for (const [m, p, body] of [
    ['POST', '/api/kiosk-accounts', { name: 'x' }],
    ['GET', '/api/kiosk-accounts'],
    ['PATCH', '/api/kiosk-accounts/1', { active: false }],
    ['POST', '/api/kiosk-accounts/1/reset-password'],
  ]) {
    assert.equal((await s.api(m, p, { token: emp.token, body })).status, 403, `${m} ${p} với nhân viên`);
    assert.equal((await s.api(m, p, { body })).status, 401, `${m} ${p} không đăng nhập`);
  }
  assert.equal((await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: ' ' } })).status, 400);
  assert.equal((await s.api('PATCH', '/api/kiosk-accounts/1', { token: mgr, body: { active: 'no' } })).status, 400);
  assert.equal((await s.api('PATCH', '/api/kiosk-accounts/999', { token: mgr, body: { active: false } })).status, 404);
});

test('kiosk: đăng nhập bằng tài khoản kiosk lấy khóa dùng được cho màn hình; sai mật khẩu bị từ chối', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const { body: { initial_password: pw } } = await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'Quầy lễ tân' } });

  assert.equal((await kioskLogin(s, 'KIOSK01', 'sai-mat-khau')).status, 401);
  assert.equal((await kioskLogin(s, 'KIOSK99', pw)).status, 401);
  assert.equal((await kioskLogin(s, '', '')).status, 401);
  // mật khẩu của tài khoản kiosk không dùng được để đăng nhập người dùng, và ngược lại
  assert.equal((await s.api('POST', '/api/auth/login', { body: { employee_code: 'KIOSK01', password: pw } })).status, 401);

  const ok = await kioskLogin(s, ' kiosk01 ', pw); // không phân biệt hoa thường, bỏ khoảng trắng
  assert.equal(ok.status, 200);
  assert.match(ok.body.key, /^kiosk_/);
  assert.equal(ok.body.account.account_code, 'KIOSK01');
  assert.equal(JSON.stringify(ok.body).includes('password'), false);

  const screen = await kioskScreen(s, ok.body.key);
  assert.equal(screen.status, 200);
  assert.equal(screen.body.device.name, 'Quầy lễ tân');
  // khóa chỉ gọi được API màn hình
  assert.equal((await s.api('GET', '/api/employees', { token: ok.body.key })).status, 401);

  // quản lý thấy máy đang đăng nhập và thời điểm đăng nhập
  const list = await s.api('GET', '/api/kiosk-accounts', { token: mgr });
  assert.ok(list.body.accounts[0].device.id);
  assert.ok(list.body.accounts[0].last_login_at);
  // khóa trong CSDL chỉ là bản băm
  const dev = s.db.prepare('SELECT * FROM kiosk_devices WHERE id = ?').get(ok.body.device.id);
  assert.equal(JSON.stringify(dev).includes(ok.body.key), false);
  assert.equal(dev.account_id, list.body.accounts[0].id);
});

test('kiosk: mỗi tài khoản một máy; khóa tài khoản và đặt lại mật khẩu đăng xuất máy ngay', async (t) => {
  const s = await start();
  t.after(s.close);
  const mgr = await s.managerToken();
  const { body: { account, initial_password: pw } } = await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'K' } });
  const other = await s.api('POST', '/api/kiosk-devices', { token: mgr, body: { name: 'Khóa cấp tay' } });

  const first = (await kioskLogin(s, 'KIOSK01', pw)).body.key;
  assert.equal((await kioskScreen(s, first)).status, 200);

  // đăng nhập ở máy thứ hai: máy thứ nhất bị đăng xuất
  const second = (await kioskLogin(s, 'KIOSK01', pw)).body.key;
  assert.equal((await kioskScreen(s, first)).status, 401);
  assert.equal((await kioskScreen(s, second)).status, 200);

  // khóa tài khoản: khóa hiện tại hết hiệu lực, không đăng nhập lại được; khóa cấp tay không bị ảnh hưởng
  const locked = await s.api('PATCH', `/api/kiosk-accounts/${account.id}`, { token: mgr, body: { active: false } });
  assert.equal(locked.status, 200);
  assert.equal(locked.body.account.active, false);
  assert.equal((await kioskScreen(s, second)).status, 401);
  assert.equal((await kioskLogin(s, 'KIOSK01', pw)).status, 401);
  assert.equal((await kioskScreen(s, other.body.key)).status, 200);

  // mở lại: phải đăng nhập lại, khóa cũ không sống lại
  await s.api('PATCH', `/api/kiosk-accounts/${account.id}`, { token: mgr, body: { active: true } });
  assert.equal((await kioskScreen(s, second)).status, 401);
  const third = (await kioskLogin(s, 'KIOSK01', pw)).body.key;
  assert.equal((await kioskScreen(s, third)).status, 200);

  // đặt lại mật khẩu: mật khẩu cũ và máy đang chạy đều hết hiệu lực
  const reset = await s.api('POST', `/api/kiosk-accounts/${account.id}/reset-password`, { token: mgr });
  assert.equal(reset.status, 200);
  assert.notEqual(reset.body.initial_password, pw);
  assert.equal((await kioskScreen(s, third)).status, 401);
  assert.equal((await kioskLogin(s, 'KIOSK01', pw)).status, 401);
  assert.equal((await kioskLogin(s, 'KIOSK01', reset.body.initial_password)).status, 200);
  assert.equal((await s.api('POST', '/api/kiosk-accounts/999/reset-password', { token: mgr })).status, 404);
});

test('kiosk: đăng nhập kiosk có giới hạn số lần sai; CSDL cũ chưa có cột account_id được nâng cấp', async (t) => {
  const s = await start({ loginRateLimit: { windowMs: 60000, limit: 3 } });
  t.after(s.close);
  const mgr = await s.managerToken();
  await s.api('POST', '/api/kiosk-accounts', { token: mgr, body: { name: 'K' } });
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await kioskLogin(s, 'KIOSK01', 'sai' + i)).status);
  assert.ok(codes.includes(429), 'phải có lần bị chặn: ' + codes.join(','));

  const os = require('node:os');
  const path = require('node:path');
  const fs = require('node:fs');
  const { openDb } = require('../src/core/db');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kioskdb-')), 'old.db');
  const old = openDb(file);
  old.exec('DROP TABLE kiosk_devices; DROP TABLE kiosk_accounts;');
  old.exec(`CREATE TABLE kiosk_devices (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE,
    active INTEGER NOT NULL DEFAULT 1, created_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, last_seen_at TEXT)`);
  old.close();
  const upgraded = openDb(file);
  const cols = upgraded.prepare('PRAGMA table_info(kiosk_devices)').all().map((c) => c.name);
  assert.ok(cols.includes('account_id'));
  assert.ok(upgraded.prepare("SELECT 1 FROM sqlite_master WHERE name = 'kiosk_accounts'").get());
  upgraded.close();
});

test('kiosk: trang kiosk có form đăng nhập tài khoản và không chứa mật khẩu hay khóa nào', async (t) => {
  const s = await start();
  t.after(s.close);
  const html = await (await fetch(s.base + '/kiosk/')).text();
  assert.ok(html.includes('id="pairCode"') && html.includes('id="pairPass"'));
  assert.equal(/kiosk_[A-Za-z0-9_-]{20,}/.test(html), false);
});
