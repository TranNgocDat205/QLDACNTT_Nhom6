# Module notify (mục H): dịch vụ thông báo, nhắc việc, staging

Module này làm bốn việc:

1. **Một cửa gửi thông báo** cho mọi module: `ctx.services.notify.send({ to, type, title, body, subjectUserId })`. Thông báo luôn được lưu trong app. Tin gửi cho quản lý còn được đẩy ra **webhook** (Discord, Slack, Google Chat, n8n...) và/hoặc **Telegram** nếu máy chủ đã cấu hình, nên quản lý vẫn nhận được khi app đang đóng.
2. **Nhắc việc tự động** mỗi phút: nhắc nhân viên chấm công ra, báo quản lý khi nhân viên chưa chấm công vào hoặc quên chấm công ra.
3. **Kiểm tra sức khỏe** `GET /api/health` (công khai, không có dữ liệu nhạy cảm).
4. **Staging và smoke test**: chạy một máy chủ thử song song với máy chủ thật, và một lệnh kiểm tra nhanh sau mỗi lần cập nhật.

| File | Nội dung |
|------|----------|
| `notify.service.js` | `send`, hàng đợi gửi ra ngoài (`flush`, thử lại), `sendTest`, `status`, `runReminders`, `startJobs` |
| `notify.routes.js` | `GET /api/health`, `GET /api/notify/status`, `POST /api/notify/test` |
| `../../scripts/seed-staging.js` | `npm run seed:staging`: dữ liệu mẫu cho staging |
| `../../scripts/smoke.js` | `npm run smoke`: kiểm tra nhanh một máy chủ đang chạy |
| `../../../test/notify.test.js` | test của module |

## Ai nhận thông báo gì

| Loại | Người nhận | Khi nào | Ra webhook/Telegram |
|------|-----------|---------|---------------------|
| Nhân viên đăng xuất trong giờ làm | quản lý | nhân viên bấm *Vẫn đăng xuất* khi đang trong ca (module F) | có |
| Nhân viên chưa chấm công vào | quản lý | có ca hôm nay, quá giờ vào ca 30 phút vẫn chưa chấm | có |
| Nhân viên quên chấm công ra | quản lý | đến hạn chấm công ra (hết ca + 120 phút) vẫn chưa ra | có |
| Nhắc chấm công ra | nhân viên | hết ca 15 phút mà chưa chấm công ra | không |
| Lịch mới, lịch bị hủy | nhân viên | quản lý xếp hoặc xóa lịch của mình | không |
| Chấm công được điều chỉnh | nhân viên | quản lý sửa hoặc bổ sung chấm công của mình, kèm lý do | không |
| Lương được điều chỉnh | nhân viên | quản lý sửa lương một ngày của mình | không |
| Thông báo thử | quản lý | quản lý bấm *Gửi tin thử* | có |

Thông báo cho nhân viên chỉ hiện trong app (chuông trên thanh tiêu đề, hỏi máy chủ mỗi 30 giây khi app đang mở). Đẩy thông báo về điện thoại nhân viên khi app đóng cần Firebase Cloud Messaging, chưa làm.

## Bật kênh gửi ra ngoài

Không cấu hình gì thì mọi thứ vẫn chạy, chỉ là không có tin ra ngoài app. Sau khi sửa `backend/.env`, **khởi động lại backend** rồi kiểm tra dòng log `Kênh thông báo ra ngoài: ...`. Cuối cùng, trong app quản lý: menu tài khoản, *Kênh thông báo*, *Gửi tin thử*.

### Discord (khuyên dùng ở Việt Nam)

1. Tạo một server Discord (hoặc dùng server sẵn có), tạo kênh văn bản, ví dụ `cham-cong`, chỉ cho quản lý vào.
2. Bấm biểu tượng bánh răng của kênh, chọn **Tích hợp** (Integrations), **Webhook**, **Webhook mới**, rồi **Sao chép URL webhook**.
3. Thêm vào `backend/.env`:
   ```
   NOTIFY_WEBHOOK_URL=https://discord.com/api/webhooks/....
   ```
4. Quản lý cài app Discord trên điện thoại và bật thông báo cho kênh đó.

Địa chỉ webhook là bí mật: ai có nó cũng gửi được tin vào kênh. Lộ thì xóa webhook trong Discord và tạo cái mới.

### Slack, Google Chat, n8n, Make

Dán địa chỉ webhook của dịch vụ vào `NOTIFY_WEBHOOK_URL`. Máy chủ tự nhận ra Discord, Slack (`hooks.slack.com`) và Google Chat (`chat.googleapis.com`) để gửi đúng dạng. Địa chỉ khác nhận JSON:

```json
{ "text": "[Chấm công] Tiêu đề\nNội dung", "content": "…như text…", "type": "logout_during_work",
  "title": "Tiêu đề", "body": "Nội dung", "created_at": "2026-12-20T08:50:29.729Z" }
```

### Telegram (chỉ khi máy chủ gọi được Telegram)

Nhà mạng Việt Nam chặn Telegram từ tháng 5/2025. Máy chủ đặt ở Việt Nam thường gửi không được: tin sẽ báo lỗi `Telegram: không kết nối được (...)`. Chỉ dùng kênh này khi máy chủ đặt ở nước ngoài.

1. Trong Telegram, nhắn `@BotFather`, gõ `/newbot`, đặt tên. BotFather trả về token dạng `123456789:AA...`.
2. Tạo nhóm cho quản lý, thêm bot vào nhóm, rồi gửi trong nhóm lệnh `/start@TenBotCuaBan`.
3. Trên máy chủ, mở trình duyệt vào `https://api.telegram.org/bot<TOKEN>/getUpdates`, tìm `"chat":{"id":-100...`. Số đó (kể cả dấu trừ) là chat id.
4. Thêm vào `backend/.env`: `TELEGRAM_BOT_TOKEN=...` và `TELEGRAM_CHAT_ID=-100...`.

Token là bí mật như mật khẩu. Lộ thì vào `@BotFather`, `/revoke` để lấy token mới.

### Nhắc việc

| Biến | Mặc định | Ý nghĩa |
|------|----------|---------|
| `NOTIFY_CHECKOUT_REMINDER_MINUTES` | 15 | Hết ca bao nhiêu phút thì nhắc nhân viên chấm công ra. 0 = tắt |
| `NOTIFY_NO_CHECKIN_MINUTES` | 30 | Quá giờ vào ca bao nhiêu phút thì báo quản lý nhân viên chưa chấm công vào. 0 = tắt |
| `NOTIFY_FORGOT_CHECKOUT` | true | Báo quản lý khi hết hạn chấm công ra mà nhân viên vẫn chưa ra. `false` = tắt |

Mỗi việc chỉ nhắc một lần (bảng `notify_reminders`). Máy chủ chỉ xét ca hôm nay và hôm qua, và bỏ qua việc cũ hơn 6 giờ, nên tắt máy chủ cả đêm rồi bật lại không gửi dồn tin cũ. Nhắc việc chỉ chạy khi backend chạy bằng `npm start`, `npm run dev` hoặc `npm run staging`.

## Gửi ra ngoài hoạt động thế nào

- Thao tác của người dùng chỉ ghi vào hàng đợi `notification_deliveries`; việc gửi chạy ngay sau đó, mỗi lần chờ tối đa 8 giây. Mạng chậm không làm chậm app.
- Lỗi thì thử lại sau 1 phút, rồi 5 phút; sau 3 lần thì đánh dấu lỗi. Lỗi lưu lại đã che token và địa chỉ webhook. Xem trong app ở *Kênh thông báo*, hoặc `GET /api/notify/status`.
- Máy chủ bị tắt giữa lúc đang gửi thì lần khởi động sau gửi lại tin đó (có thể trùng một tin, không mất tin).

## Staging

Staging là một máy chủ thứ hai chạy cùng mã nguồn nhưng **cổng khác (3100), CSDL khác (`data/staging.db`), khóa JWT khác**. Dùng nó để thử bản mới với dữ liệu mẫu trước khi cập nhật máy chủ thật. Máy chủ từ chối chạy staging trên `attendance.db`.

Lần đầu (PowerShell, trong thư mục `backend`):

```powershell
Copy-Item .env.staging.example .env.staging
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # chép chuỗi in ra
notepad .env.staging        # dán chuỗi vào sau JWT_SECRET=, lưu lại
npm run seed:staging        # tạo 1 quản lý, 5 nhân viên, lịch 7 ngày, chấm công hôm qua, 1 tài khoản kiosk
```

Lệnh in ra mã đăng nhập; mật khẩu mẫu của quản lý và nhân viên là `Demo@12345` (đổi bằng `STAGING_PASSWORD` trong `.env.staging`). Mật khẩu này ai cũng biết, nên không mở cổng staging ra Internet.

Mỗi lần thử:

```powershell
npm run staging             # cửa sổ 1: máy chủ staging ở cổng 3100
npm run smoke -- http://localhost:3100 QL0001 Demo@12345 --send-test   # cửa sổ 2
```

Trên app, ở màn hình đăng nhập, đổi địa chỉ máy chủ thành `http://<IP máy tính>:3100` (máy ảo: `http://10.0.2.2:3100`). Điện thoại thật cần Windows Firewall cho phép cổng 3100, giống cổng 3000.

Làm lại dữ liệu mẫu từ đầu: dừng staging, xóa `data\staging.db`, `data\staging.db-wal`, `data\staging.db-shm`, chạy lại `npm run seed:staging`.

## Kiểm tra nhanh (smoke)

`npm run smoke -- <địa chỉ> <mã quản lý> <mật khẩu> [--send-test]` chạy 10 đến 11 bước qua API thật: máy chủ sống, quản lý đăng nhập, tạo nhân viên tạm, xếp lịch ca đang diễn ra, quét QR vào ca, bảng chấm công trực tiếp, cảnh báo đăng xuất và thông báo cho quản lý, báo cáo, nhật ký thao tác, trạng thái kênh thông báo, gửi tin thử (khi có `--send-test`), rồi khóa nhân viên tạm.

- Mã thoát 0: mọi bước đạt hoặc được bỏ qua có lý do. 1: có bước lỗi. 2: không chạy.
- Ngoài giờ ca (sau 22:00 đến 05:30) hoặc khi bật giới hạn vị trí, các bước quét QR được ghi *BỎ QUA* kèm lý do.
- Lệnh để lại một nhân viên tạm đã khóa, nên **từ chối chạy khi máy chủ báo `env=production`** (thêm `--allow-production` nếu thật sự cần).

## Kết quả kiểm thử

| Ngày | Môi trường | Kết quả |
|------|-----------|---------|
| 20/12/2026 | Máy lập trình Linux, Node 22 | `npm test`: 45/45 đạt (có 8 test của module này). Staging: `seed:staging` rồi `smoke --send-test` đạt 11/11 bước; webhook thử nhận đúng tin đăng xuất, tin thử và 2 tin "chưa chấm công vào" từ nhắc việc |
| | | Chưa thử: gửi thật tới Discord/Telegram, app Flutter bản mới trên điện thoại |

Người chạy kiểm thử trên máy của nhóm ghi thêm dòng vào bảng này.

## Xử lý sự cố

| Hiện tượng | Nguyên nhân thường gặp |
|-----------|------------------------|
| Log `Kênh thông báo ra ngoài: chưa cấu hình` | `.env` chưa có biến, hoặc chạy `npm start` (không đọc `.env`); dùng `npm run dev` |
| `Telegram: không kết nối được (...)` | Nhà mạng chặn Telegram; dùng webhook |
| `Telegram trả về mã 400 ... chat not found` | Sai `TELEGRAM_CHAT_ID`, hoặc bot chưa được thêm vào nhóm |
| `Telegram trả về mã 401` | Sai token hoặc token đã bị thu hồi |
| `Webhook trả về mã 404` hoặc `401` | Webhook đã bị xóa trong Discord/Slack; tạo lại và sửa `.env` |
| Smoke báo `nhắc việc KHÔNG chạy` | Máy chủ không chạy bằng `npm start`/`dev`/`staging` |
| `npm run staging` báo thiếu `.env.staging` | Chưa sao chép `.env.staging.example` thành `.env.staging` |

## Hạn chế

- Không có thông báo đẩy về điện thoại khi app đóng (Firebase), email hay SMS.
- Tin cho nhân viên chỉ ở trong app. Tin cho quản lý ra ngoài gửi vào **một** kênh chung, không theo từng quản lý.
- Nhắc việc dựa trên đồng hồ máy chủ: máy chủ tắt thì không nhắc; bật lại trong vòng 6 giờ thì nhắc bù.
- Bảng `notification_deliveries` và `notify_reminders` lớn dần; chưa có chính sách xóa bớt.
