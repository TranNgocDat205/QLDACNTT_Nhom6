# Kiến trúc

```
App Flutter (nhân viên, quản lý)  ──HTTP/JSON, Bearer JWT──►  Backend Node.js (Express 5)  ──►  SQLite (better-sqlite3)
Màn hình QR chung = app Flutter đăng nhập bằng tài khoản quản lý (tab "Mã QR")
```

## Backend

- `src/app.js` dựng Express rồi gọi `register(app, ctx)` của từng module. Không chứa logic nghiệp vụ.
- `src/core/context.js` tạo `ctx` truyền cho mọi module: kết nối CSDL, đồng hồ (`now`, tiêu chuẩn hóa để test), cấu hình, các hàm bảo vệ route (`asEmployee`, `asManager`), và `ctx.services` để module này gọi module khác.
- Module hiện có: `accounts`, `shifts`, `payroll`, `attendance`, `monitoring` (F), `reports` (G).
- Module nào cần middleware chạy trước mọi route thì xuất thêm hàm `before(app, ctx)`; `app.js` gọi `before` của mọi module trước khi đăng ký route (hiện chỉ module G dùng, để ghi nhật ký).
- Giờ địa phương mặc định UTC+7 (`TZ_OFFSET_MINUTES`). Thời điểm lưu trong CSDL là ISO UTC; ngày làm việc lưu `YYYY-MM-DD` theo giờ địa phương.

## Máy kiosk

Máy cố định ở công ty (PC, máy tính bảng, màn hình thông minh) mở trình duyệt toàn màn hình vào `http://<máy chủ>:3000/kiosk/`. Trang này hiện mã QR đổi mỗi 30 giây và danh sách người vừa chấm công; khi có người quét xong, một thông báo lớn hiện tên người đó.

- Máy kiosk **có tài khoản riêng** (mã `KIOSK01`, `KIOSK02`...), tách khỏi bảng `users`: không phải nhân viên hay quản lý. Quản lý tạo tài khoản bằng `npm run kiosk-account -- "Tên máy"` (hoặc API); mật khẩu ngẫu nhiên chỉ hiện một lần, CSDL lưu bản băm bcrypt.
- Máy kiosk đăng nhập **một lần**: mật khẩu đổi lấy một khóa thiết bị ngẫu nhiên và không được lưu trên máy. Khóa chỉ mở được đúng một API (`GET /api/kiosk/screen`), CSDL chỉ lưu bản băm SHA-256.
- Mỗi tài khoản một máy: đăng nhập ở máy thứ hai thì máy thứ nhất bị đăng xuất. Khóa tài khoản hoặc đặt lại mật khẩu thì máy đang chạy bị đăng xuất ngay ở lần hỏi kế tiếp (tối đa 3 giây).
- Cách cũ vẫn dùng được: `npm run kiosk-key` cấp khóa thiết bị trực tiếp, không cần tài khoản.
- Mất máy hoặc lộ khóa: khóa tài khoản (hoặc thu hồi khóa), không ảnh hưởng tài khoản nào khác.
- Trang là tệp tĩnh tự chứa thư viện vẽ QR, chạy được khi mạng công ty không ra Internet, miễn là máy kiosk tới được máy chủ.

## Giám sát đăng xuất (module F)

- Khi nhân viên bấm **Đăng xuất**, app hỏi `GET /api/auth/logout-check`. Nếu nhân viên đang trong giờ làm (đã chấm công vào mà chưa ra, hoặc đang trong giờ một ca được xếp hôm nay), app hiện cảnh báo và cho chọn *Ở lại* hoặc *Vẫn đăng xuất*.
- Vẫn đăng xuất thì app gọi `POST /api/auth/logout` rồi mới xóa phiên ở máy. Máy chủ ghi vào `logout_events` và, nếu đang trong giờ làm, tạo một thông báo cho từng quản lý đang hoạt động: tên, mã nhân viên, giờ và ngày đăng xuất, ca, tình trạng chấm công.
- App quản lý hỏi số thông báo chưa đọc mỗi 30 giây (chuông trên thanh tiêu đề) và hiện dòng nhắc khi có thông báo mới. Chưa có thông báo đẩy khi app quản lý đóng; việc đó cần Firebase Cloud Messaging (mục H).
- Mất mạng lúc đăng xuất: app nói rõ quản lý sẽ không nhận được thông báo và để nhân viên chọn thử lại hay vẫn đăng xuất.
- **Không phát hiện được:** gỡ app, xóa dữ liệu app, tắt máy, phiên hết hạn sau 12 giờ. Chỉ có lần bấm nút Đăng xuất trong app được ghi nhận.

## Sửa và bổ sung chấm công (module E)

- Quản lý chạm một dòng trong tab Lịch để sửa giờ vào, giờ ra, hoặc bổ sung chấm công cho ca đã xếp lịch. Bắt buộc ghi lý do; giờ cũ, giờ mới, người sửa lưu trong `attendance_audit`.
- Sau mỗi lần sửa, số phút đi muộn, về sớm và lương ngày đó được tính lại (trừ ngày quản lý đã sửa tay lương).
- Tab Lịch đánh dấu đỏ ca đã vào mà quá giờ kết thúc vẫn chưa chấm công ra ("Quên chấm công ra?").

## Báo cáo và nhật ký thao tác (module G)

- **Nhật ký thao tác** do một middleware ghi tự động, không cần sửa route của module khác. Danh mục API được ghi nằm ở `reports/audit.catalog.js`: đăng nhập app và kiosk (cả thành công lẫn thất bại), đổi mật khẩu, đăng xuất, thêm/sửa nhân viên, cấp lại mật khẩu, sửa giờ ca, xếp/xóa lịch, quét chấm công, bổ sung/sửa chấm công, sửa lương, tài khoản và khóa kiosk. Các lệnh dòng lệnh trên máy chủ (`seed`, `reset-password`, `kiosk-account`, `kiosk-key`) cũng ghi vào nhật ký.
- Mỗi dòng ghi: thời điểm, người thao tác, hành động, đối tượng (tên đọc được, kể cả khi bản ghi vừa bị xóa), nhân viên bị tác động, kết quả và mã lỗi, IP, chi tiết. Với thao tác sửa, chi tiết có cả giá trị cũ (`old_...`) và giá trị mới.
- **Không bao giờ lưu:** mật khẩu, mật khẩu ban đầu, token đăng nhập, mã QR, khóa thiết bị kiosk, vị trí GPS. Bộ lọc bỏ mọi trường có tên chứa `pass`, `token`, `secret`, `key`, `lat`, `lng`; kết quả trả về chỉ được đọc vài trường an toàn đã chọn.
- Ghi nhật ký lỗi thì chỉ in ra console, không làm hỏng thao tác của người dùng.
- **Báo cáo tổng hợp** tính trực tiếp từ dữ liệu lịch, chấm công, lương, nhật ký sửa và đăng xuất; không lưu bảng riêng nên luôn khớp dữ liệu hiện tại. Cách tính từng chỉ số ghi ở đầu `reports/reports.service.js`.
- **Giới hạn:** sửa thẳng file CSDL hoặc gọi API không có trong danh mục thì không được ghi; nhật ký nằm cùng CSDL nên ai sửa được file CSDL cũng sửa được nhật ký; chưa có xuất file (CSV, Excel); chưa có chính sách xóa nhật ký cũ.

## Bảo mật đã có

- Mật khẩu băm bcrypt; JWT HS256 sống 12 giờ; trường `token_version` để vô hiệu hóa mọi phiên khi đổi mật khẩu, khóa hoặc đặt lại mật khẩu tài khoản.
- Giới hạn đăng nhập: 20 lần mỗi 15 phút mỗi IP.
- Mã QR do server ký HMAC-SHA256, hiệu lực tối đa 60 giây (cửa sổ hiện tại và cửa sổ trước), không do máy khách quyết định.
- Nhân viên chỉ xem được dữ liệu của chính mình; quản lý xem được tất cả.
- Giới hạn vị trí (geofence) là tùy chọn, đặt bằng biến môi trường.
- Khóa máy kiosk: 256 bit ngẫu nhiên, chỉ lưu SHA-256, gửi qua header, trang kiosk có chính sách CSP chặn script ngoài. Đăng nhập kiosk có giới hạn số lần sai theo địa chỉ IP, giống đăng nhập thường; mật khẩu kiosk là 12 ký tự ngẫu nhiên.

## Chưa có (cần ghi nhận khi làm mục I, J)

- HTTPS: backend chỉ nói HTTP; khi triển khai thật phải đặt sau một reverse proxy có TLS.
- Không có cơ chế khóa tài khoản sau nhiều lần sai (chỉ có giới hạn theo IP).
- Không có sao lưu CSDL tự động.
- Màn hình kiosk công khai tên và giờ chấm công của nhân viên cho ai đứng gần máy; cần có sự đồng ý của công ty và nhân viên về việc hiển thị này.
- Khóa kiosk nằm trong trình duyệt của máy kiosk (`localStorage`); ai có quyền tại máy đó đọc được khóa. Chỉ dùng máy do công ty kiểm soát.
- Chống gian lận chấm công hộ: nhân viên có thể chụp màn hình QR gửi người khác trong vòng 30 đến 60 giây; geofence giảm nhưng không loại bỏ rủi ro này.
