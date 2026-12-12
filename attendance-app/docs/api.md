# Danh sách API

> **Trong gói C chưa có backend.** Bảng dưới là thiết kế API; app mẫu trả dữ liệu giả cho các đường dẫn này (`mobile/lib/core/mock_data.dart`) và chưa gọi API thật. API thật nằm ở kho chính, mục D, E.

Mọi API trả JSON. Lỗi có dạng `{ "error": "...", "code": "..." }`. Trừ đăng nhập, mọi API cần header `Authorization: Bearer <token>`. Cột "Quyền": **NV** = đã đăng nhập (nhân viên hoặc quản lý) và đã đổi mật khẩu; **QL** = chỉ quản lý.

| Module | Phương thức và đường dẫn | Quyền | Mô tả |
|--------|--------------------------|-------|-------|
| accounts | `POST /api/auth/login` | công khai | Đăng nhập bằng `employee_code` và `password`, trả token |
| accounts | `GET /api/me` | đã đăng nhập | Thông tin tài khoản hiện tại (kể cả khi chưa đổi mật khẩu) |
| accounts | `POST /api/auth/change-password` | đã đăng nhập | Đổi mật khẩu, trả token mới |
| accounts | `GET /api/employees` | QL | Danh sách nhân viên |
| accounts | `POST /api/employees` | QL | Thêm nhân viên; trả mật khẩu ban đầu đúng một lần |
| accounts | `PATCH /api/employees/:id` | QL | Sửa tên, mức lương giờ, khóa/mở tài khoản |
| accounts | `POST /api/employees/:id/reset-password` | QL | Cấp lại mật khẩu, trả mật khẩu mới một lần |
| shifts | `GET /api/shifts` | NV | Danh sách ca |
| shifts | `PUT /api/shifts/:id` | QL | Sửa giờ ca |
| shifts | `GET /api/schedules?from&to&user_id` | NV | Xem lịch; nhân viên chỉ thấy lịch của mình |
| shifts | `POST /api/schedules` | QL | Xếp lịch (`user_id`, `shift_id`, `work_dates[]`) |
| shifts | `DELETE /api/schedules/:id` | QL | Xóa một dòng lịch |
| attendance | `GET /api/qr/current` | QL | Mã QR hiện hành và ca đang diễn ra |
| attendance | `POST /api/attendance/scan` | nhân viên | Quét QR (`token`, tùy chọn `latitude`, `longitude`); trả `action` là `check_in` hoặc `check_out` |
| attendance | `GET /api/attendance/live` | QL | Bảng chấm công hôm nay |
| attendance | `GET /api/attendance?from&to&user_id` | NV | Lịch sử chấm công |
| payroll | `GET /api/salary?from&to&user_id` | NV | Lương từng ngày và tổng |
| payroll | `PUT /api/salary/:userId/:date` | QL | Quản lý sửa tay lương một ngày |
| payroll | `GET /api/salary/audit?from&to&user_id` | QL | Nhật ký sửa lương |

Giới hạn khoảng ngày của `from`/`to`: tối đa 93 ngày; mặc định là tháng hiện tại.

Mã lỗi thường gặp: `UNAUTHENTICATED` (401), `PASSWORD_CHANGE_REQUIRED` (403), `FORBIDDEN` (403), `VALIDATION` (400), `QR_INVALID` (400), `NOT_SCHEDULED`, `OUT_OF_WINDOW`, `OUT_OF_RANGE` (403), `TOO_SOON` (409), `CONFLICT` (409), `RATE_LIMITED` (429).

API của F và G chưa tồn tại; người làm thêm dòng vào bảng này.
