# Ứng dụng quản lý chấm công

Một dự án gồm backend, app di động và màn hình kiosk. Quản lý cấp tài khoản và xếp lịch theo ca (sáng, chiều, tối); mã QR tự đổi hiện trên **máy kiosk đặt ở công ty**; nhân viên quét QR bằng app để vào/ra ca; lương tính theo giờ làm.

| Phần | Công nghệ | Thư mục |
|------|-----------|---------|
| Backend API | Node.js, Express 5, SQLite | `backend/` |
| App di động (quản lý và nhân viên) | Flutter, Android | `mobile/` |
| Màn hình kiosk | Trang web tĩnh do backend phục vụ tại `/kiosk/` | `backend/public/kiosk/` |
| Thiết kế (kiến trúc, CSDL, API, giao diện) | Markdown | `docs/thiet-ke/` |

Chức năng: đăng nhập và phân quyền, quản lý nhân viên, ca và lịch làm việc, sửa giờ ca, QR động, chấm công vào/ra, quản lý sửa hoặc bổ sung chấm công (có nhật ký), bảng chấm công trực tiếp, lương theo giờ, sửa lương có nhật ký, kiosk, cảnh báo khi nhân viên đăng xuất trong giờ làm và thông báo cho quản lý.
Thông báo (H): quản lý và nhân viên có chuông thông báo trong app; quản lý nhận thêm qua webhook (Discord, Slack, Google Chat) hoặc Telegram khi app đóng; máy chủ tự nhắc nhân viên chấm công ra và báo quản lý khi nhân viên chưa chấm công vào hoặc quên chấm công ra. Có máy chủ staging và lệnh kiểm tra nhanh (smoke).
Báo cáo tổng hợp theo tháng (theo nhân viên, theo ngày) và tra cứu nhật ký thao tác (ai làm gì, với ai, lúc nào, kể cả đăng nhập sai) nằm ở tab **Báo cáo** của quản lý.
Chưa có: thông báo đẩy về điện thoại khi app đóng (Firebase), email, xuất báo cáo ra file.

## Chạy backend

Cần Node.js 22.9 trở lên.

```powershell
cd backend
npm install
npm test                 # 45 test phải qua
$env:MANAGER_PASSWORD = "MatKhauTam123"   # mật khẩu tạm của quản lý, sẽ bắt đổi khi đăng nhập
npm run seed             # tạo tài khoản quản lý QL0001 (chỉ cần một lần cho mỗi CSDL)
npm start                # http://localhost:3000
```

Biến cấu hình xem `backend/.env.example`; có thể tạo `backend/.env` rồi dùng `npm run dev`.

## Chạy app di động

```powershell
cd mobile
flutter pub get
flutter run              # máy ảo Android; ô "Địa chỉ máy chủ" mặc định http://10.0.2.2:3000
```

Máy thật cần nhập địa chỉ IP của máy đang chạy backend (cùng mạng Wi-Fi), ví dụ `http://192.168.1.10:3000`.

## Máy kiosk

Trang toàn màn hình hiện mã QR và những người vừa chấm công. Máy kiosk có tài khoản riêng (mã `KIOSK01`...), không phải nhân viên hay quản lý:

```powershell
cd backend
$env:PUBLIC_URL = "http://192.168.1.10:3000"      # địa chỉ máy chủ mà máy kiosk truy cập được
npm run kiosk-account -- "Quầy lễ tân"           # in mã tài khoản và mật khẩu, chỉ hiện một lần
```

Trên máy kiosk mở `http://<máy chủ>:3000/kiosk/` bằng Chrome hoặc Edge, nhập mã và mật khẩu **một lần**, rồi bấm **F** để vào toàn màn hình. Máy chỉ giữ một khóa thiết bị, không lưu mật khẩu. Mỗi tài khoản một máy: đăng nhập ở máy khác thì máy cũ bị đăng xuất. Tạo tài khoản, khóa và đặt lại mật khẩu cũng làm được trong app quản lý, tab **Kiosk** (hoặc bằng API `/api/kiosk-accounts`). Mất máy: khóa tài khoản.

## Thử chấm công

1. Đăng nhập app bằng `QL0001`, đổi mật khẩu, thêm nhân viên (app hiện mật khẩu tạm một lần), xếp lịch cho hôm nay.
2. Mở kiosk (hoặc tab "Mã QR" trong app quản lý khi chưa có kiosk).
3. Đăng nhập nhân viên trên thiết bị khác, đổi mật khẩu, vào tab "Chấm công" và quét mã. Kiosk hiện tên người vừa chấm công; tab "Lương" cập nhật theo giờ làm.

## Thử cảnh báo đăng xuất và sửa chấm công

1. Nhân viên đang trong ca (hoặc đã chấm công vào mà chưa ra) bấm menu tài khoản, chọn **Đăng xuất**: app hiện cảnh báo. Chọn **Vẫn đăng xuất**.
2. Trên app quản lý, chuông thông báo hiện số 1 trong vòng 30 giây; mở ra thấy "... đã đăng xuất lúc HH:MM ngày DD/MM/YYYY ...".
3. Tab **Lịch**: chạm dòng của nhân viên để sửa giờ vào/ra hoặc bổ sung chấm công (bắt buộc ghi lý do). Nút đồng hồ cạnh ngày để sửa giờ các ca.

## Thử báo cáo và nhật ký

Tab **Báo cáo**, thẻ *Tổng hợp*: chọn tháng, xem số liệu toàn công ty và từng nhân viên. Thẻ *Nhật ký thao tác*: thử đăng nhập sai một lần trên điện thoại rồi lọc "Thất bại", sẽ thấy dòng "Đăng nhập app (thất bại)" kèm mã đã gõ và IP. Nhật ký chỉ có từ lúc cài bản này; các thao tác trước đó không có.

## Thông báo ra ngoài app và staging

Quản lý nhận tin đăng xuất trong giờ, chưa chấm công vào, quên chấm công ra qua Discord (hoặc Slack, Google Chat, Telegram) kể cả khi app đóng: thêm `NOTIFY_WEBHOOK_URL=...` vào `backend/.env`, chạy lại `npm run dev`, rồi trong app quản lý vào menu tài khoản, **Kênh thông báo**, **Gửi tin thử**. Nhà mạng Việt Nam chặn Telegram, nên máy chủ đặt ở Việt Nam nên dùng webhook.

Thử bản mới trên staging (cổng 3100, CSDL riêng) trước khi cập nhật máy chủ thật:

```powershell
cd backend
Copy-Item .env.staging.example .env.staging     # lần đầu; điền JWT_SECRET
npm run seed:staging                            # lần đầu: dữ liệu mẫu, mật khẩu Demo@12345
npm run staging                                 # cửa sổ 1
npm run smoke -- http://localhost:3100 QL0001 Demo@12345 --send-test   # cửa sổ 2
```

Chi tiết: [`backend/src/modules/notify/README.md`](backend/src/modules/notify/README.md).

## Hạn chế đã biết

- Cảnh báo đăng xuất chỉ bắt được lần bấm nút Đăng xuất trong app. Gỡ app, xóa dữ liệu app, tắt máy hoặc phiên hết hạn thì quản lý không được báo.
- Chuông thông báo trong app chỉ cập nhật khi app đang mở (hỏi máy chủ mỗi 30 giây). Khi app đóng, chỉ quản lý nhận được tin, và chỉ khi máy chủ đã cấu hình webhook hoặc Telegram; nhân viên thì không (cần Firebase).
- Tên nhân viên hiện công khai trên kiosk. Khóa thiết bị nằm trong trình duyệt của máy kiosk và không hết hạn (khóa tài khoản kiosk để vô hiệu).
- Màn hình kiosk phải tắt chế độ ngủ trong hệ điều hành.
- Mã QR có thể bị chụp ảnh gửi người ở xa; chỉ giảm được bằng thời hạn 30 giây và giới hạn vị trí tùy chọn.
- Tab "Mã QR" trong app quản lý chạy dưới phiên quản lý; nên bỏ khi dùng kiosk thật.

**Không đưa lên GitHub:** `backend/data/`, file `*.db`, `.env`, `.env.staging` (CSDL thật chứa mật khẩu đã băm; `.env` chứa khóa JWT, token Telegram, địa chỉ webhook). `.gitignore` đã chặn.
