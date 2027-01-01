# Backend

```
src/
  server.js              đọc biến môi trường, mở CSDL, chạy server
  app.js                 ghép các module (không chứa logic)
  core/                  dùng chung: db, context (đăng nhập, phân quyền), errors, validate, timeutil
  modules/
    accounts/            D: đăng nhập, đổi mật khẩu, quản lý nhân viên
    shifts/              D: ca làm, lịch làm việc
    attendance/          E: mã QR động, chấm công vào/ra, quản lý sửa/bổ sung chấm công, bảng trực tiếp, máy kiosk
    monitoring/          F: cảnh báo đăng xuất trong giờ làm, thông báo cho quản lý
    reports/             G: báo cáo tổng hợp, nhật ký thao tác (audit log) tự ghi
    notify/              H: dịch vụ thông báo (trong app, webhook, Telegram), nhắc việc, /api/health
    payroll/             lương theo giờ, sửa lương, nhật ký sửa lương
  scripts/               seed.js (tạo quản lý), reset-password.js, kiosk-account.js, kiosk-key.js (cấp tài khoản và khóa cho máy kiosk),
                         seed-staging.js (dữ liệu mẫu cho staging), smoke.js (kiểm tra nhanh máy chủ đang chạy)
public/kiosk/            trang web máy kiosk (tệp tĩnh, không cần build)
test/                    mỗi module một file *.test.js, helpers.js dựng app giả
```

## Lệnh

| Lệnh | Việc |
|------|------|
| `npm test` | chạy toàn bộ test (CSDL trong bộ nhớ, không đụng dữ liệu thật) |
| `npm start` / `npm run dev` | chạy server (`dev` đọc thêm file `.env`) |
| `npm run staging` | chạy máy chủ staging (đọc `.env.staging`: cổng 3100, CSDL `data/staging.db`) |
| `npm run seed:staging` | tạo dữ liệu mẫu cho CSDL staging còn trống (từ chối với `attendance.db` và khi `NODE_ENV=production`) |
| `npm run smoke -- <địa chỉ> <mã QL> <mật khẩu> [--send-test]` | kiểm tra nhanh một máy chủ đang chạy; mã thoát khác 0 khi có lỗi |
| `npm run seed` | tạo tài khoản quản lý; đặt `MANAGER_CODE`, `MANAGER_NAME`, `MANAGER_PASSWORD` |
| `npm run kiosk-account -- "Tên máy"` | tạo tài khoản cho một máy kiosk, in mã (KIOSK01...) và mật khẩu (chỉ hiện một lần) |
| `npm run kiosk-key -- "Tên máy"` | cách cũ: cấp thẳng khóa thiết bị, in địa chỉ `/kiosk/#key=...` |
| `npm run reset-password` | đặt lại mật khẩu: `RESET_CODE=NV... RESET_PASSWORD=... npm run reset-password` (PowerShell: dùng `$env:RESET_CODE = "..."`) |

## Thêm một module

Tạo `src/modules/<tên>/index.js` xuất hàm `(app, ctx) => { ... }`, thêm một dòng `require` vào danh sách trong `src/app.js`. Mẫu ngắn nhất: `modules/payroll/`. Khi cần dùng chức năng của module khác, gọi qua `ctx.services.<tên>` thay vì `require` file của module đó.

## Thông báo ra ngoài app và staging

Đặt `NOTIFY_WEBHOOK_URL` (Discord, Slack, Google Chat...) hoặc `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID` trong `.env` để quản lý nhận tin khi app đóng. Cách lấy địa chỉ webhook, cách dựng staging và chạy smoke test: [`src/modules/notify/README.md`](src/modules/notify/README.md).
