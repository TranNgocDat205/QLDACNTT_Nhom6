# Kiến trúc

```
App Flutter (nhân viên, quản lý)  ──HTTP/JSON, Bearer JWT──►  Backend Node.js (Express 5)  ──►  SQLite (better-sqlite3)
Màn hình QR chung = app Flutter đăng nhập bằng tài khoản quản lý (tab "Mã QR")
```

## Backend

- `src/app.js` dựng Express rồi gọi `register(app, ctx)` của từng module. Không chứa logic nghiệp vụ.
- `src/core/context.js` tạo `ctx` truyền cho mọi module: kết nối CSDL, đồng hồ (`now`, tiêu chuẩn hóa để test), cấu hình, các hàm bảo vệ route (`asEmployee`, `asManager`), và `ctx.services` để module này gọi module khác.
- Module hiện có: `accounts`, `shifts`, `payroll`, `attendance`; khung rỗng: `monitoring` (F), `reports` (G).
- Giờ địa phương mặc định UTC+7 (`TZ_OFFSET_MINUTES`). Thời điểm lưu trong CSDL là ISO UTC; ngày làm việc lưu `YYYY-MM-DD` theo giờ địa phương.

## Bảo mật đã có

- Mật khẩu băm bcrypt; JWT HS256 sống 12 giờ; trường `token_version` để vô hiệu hóa mọi phiên khi đổi mật khẩu, khóa hoặc đặt lại mật khẩu tài khoản.
- Giới hạn đăng nhập: 20 lần mỗi 15 phút mỗi IP.
- Mã QR do server ký HMAC-SHA256, hiệu lực tối đa 60 giây (cửa sổ hiện tại và cửa sổ trước), không do máy khách quyết định.
- Nhân viên chỉ xem được dữ liệu của chính mình; quản lý xem được tất cả.
- Giới hạn vị trí (geofence) là tùy chọn, đặt bằng biến môi trường.

## Chưa có (cần ghi nhận khi làm mục I, J)

- HTTPS: backend chỉ nói HTTP; khi triển khai thật phải đặt sau một reverse proxy có TLS.
- Không có cơ chế khóa tài khoản sau nhiều lần sai (chỉ có giới hạn theo IP).
- Không có sao lưu CSDL tự động.
- Chống gian lận chấm công hộ: nhân viên có thể chụp màn hình QR gửi người khác trong vòng 30 đến 60 giây; geofence giảm nhưng không loại bỏ rủi ro này.
