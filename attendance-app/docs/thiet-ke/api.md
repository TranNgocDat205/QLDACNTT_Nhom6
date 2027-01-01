# Danh sách API

Mọi API trả JSON. Lỗi có dạng `{ "error": "...", "code": "..." }`. Trừ đăng nhập, mọi API cần header `Authorization: Bearer <token>`. Cột "Quyền": **NV** = đã đăng nhập (nhân viên hoặc quản lý) và đã đổi mật khẩu; **QL** = chỉ quản lý.

| Module | Phương thức và đường dẫn | Quyền | Mô tả |
|--------|--------------------------|-------|-------|
| accounts | `POST /api/auth/login` | công khai | Đăng nhập bằng `employee_code` và `password`, trả token. Nhập mã tài khoản kiosk thì trả `KIOSK_ACCOUNT` kèm hướng dẫn đăng nhập ở trang `/kiosk/` |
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
| attendance | `GET /api/attendance?from&to&user_id` | NV | Lịch sử chấm công; `edited` = true nếu quản lý đã sửa hoặc bổ sung |
| attendance | `POST /api/attendance` | QL | Bổ sung chấm công cho ca đã xếp lịch (`user_id`, `shift_id`, `work_date`, `check_in` `HH:MM`, `check_out` `HH:MM` hoặc null, `reason` bắt buộc). Tính lại đi muộn, về sớm, lương |
| attendance | `PATCH /api/attendance/:id` | QL | Sửa `check_in` và/hoặc `check_out` (null = xóa giờ ra), `reason` bắt buộc. Dùng khi nhân viên quên chấm công ra |
| attendance | `GET /api/attendance/:id/history` | QL | Lịch sử sửa của một lượt chấm công: giờ cũ, giờ mới, người sửa, lý do |
| attendance | `GET /api/kiosk-accounts` | QL | Danh sách tài khoản máy kiosk (mã KIOSK01..., máy đang đăng nhập, lần đăng nhập cuối); không có mật khẩu |
| attendance | `POST /api/kiosk-accounts` | QL | Tạo tài khoản cho một máy kiosk (`name`); trả `initial_password` đúng một lần |
| attendance | `PATCH /api/kiosk-accounts/:id` | QL | Khóa hoặc mở lại (`active`: true/false); khóa thì máy đang chạy bị đăng xuất ngay |
| attendance | `POST /api/kiosk-accounts/:id/reset-password` | QL | Đặt lại mật khẩu (trả mật khẩu mới một lần); máy đang chạy bị đăng xuất |
| attendance | `POST /api/kiosk/login` | không | Máy kiosk gửi `account_code`, `password`; trả khóa thiết bị `key`. Giới hạn số lần sai như đăng nhập thường; mỗi tài khoản một máy (đăng nhập mới thu hồi khóa máy cũ) |
| attendance | `GET /api/kiosk-devices` | QL | Danh sách máy kiosk (không bao giờ hiện khóa) |
| attendance | `POST /api/kiosk-devices` | QL | Cấp khóa cho một máy kiosk (`name`); trả khóa đúng một lần |
| attendance | `DELETE /api/kiosk-devices/:id` | QL | Thu hồi khóa; máy đó nhận 401 ngay |
| attendance | `GET /api/kiosk/screen` | khóa kiosk | Máy kiosk gọi mỗi 3 giây: mã QR hiện hành, các ca, bảng chấm công hôm nay. Khóa gửi ở header `X-Kiosk-Key` |
| payroll | `GET /api/salary?from&to&user_id` | NV | Lương từng ngày và tổng |
| payroll | `PUT /api/salary/:userId/:date` | QL | Quản lý sửa tay lương một ngày |
| payroll | `GET /api/salary/audit?from&to&user_id` | QL | Nhật ký sửa lương |
| monitoring | `GET /api/auth/logout-check` | đã đăng nhập | Trước khi đăng xuất: `warn` = true nếu nhân viên đang trong giờ làm, kèm `message` hiện cho nhân viên |
| monitoring | `POST /api/auth/logout` | đã đăng nhập | Ghi lần đăng xuất; nếu nhân viên đang trong giờ làm thì gửi thông báo (tên, mã, giờ, ngày đăng xuất, ca) cho mọi quản lý. Tối đa một thông báo mỗi 5 phút cho mỗi nhân viên |
| monitoring | `GET /api/notifications?limit` | NV | Thông báo của người đang đăng nhập, mới nhất trước, kèm `unread` |
| monitoring | `GET /api/notifications/unread-count` | NV | Số thông báo chưa đọc (app hỏi mỗi 30 giây, cả quản lý và nhân viên) |
| monitoring | `POST /api/notifications/:id/read` | NV | Đánh dấu một thông báo đã đọc |
| monitoring | `POST /api/notifications/read-all` | NV | Đánh dấu tất cả đã đọc |
| monitoring | `GET /api/logout-events?from&to&user_id` | QL | Lịch sử đăng xuất của nhân viên (`during_work`, `reason`, ca) |
| reports | `GET /api/reports/summary?from&to&user_id` | NV | Tổng hợp theo nhân viên và toàn công ty: ca xếp, đã chấm, vắng, chưa tới, đi muộn, về sớm, quên chấm ra, giờ làm trong khung ca, lương, số lần sửa chấm công, đăng xuất trong giờ làm, tỉ lệ chuyên cần. Nhân viên chỉ nhận dòng của mình |
| reports | `GET /api/reports/daily?from&to&user_id` | NV | Các chỉ số trên theo từng ngày trong kỳ |
| reports | `GET /api/audit-log?from&to&category&action&success&user_id&q&before_id&limit` | QL | Tra cứu nhật ký thao tác, mới nhất trước. `user_id`: người thao tác hoặc người bị tác động; `q`: tìm trong mã, tên, đối tượng, chi tiết; phân trang bằng `next_before_id` |
| reports | `GET /api/audit-log/actions` | QL | Danh sách nhóm và mã thao tác kèm tên tiếng Việt (cho bộ lọc) |
| notify | `GET /api/health` | công khai | Máy chủ còn sống và đọc được CSDL: `ok`, `env`, `version`, `time`, `today`, `local_time`, `uptime_s`; 503 nếu CSDL lỗi. Không chứa thông tin nhạy cảm. Dùng cho staging, lệnh smoke và giám sát |
| notify | `GET /api/notify/status` | QL | Kênh nào đang bật (`telegram`, `webhook`), loại webhook (`webhook_kind`: `discord`, `slack`, `googlechat`, `generic`), số tin đã gửi, đang chờ, lỗi; 5 lỗi gần nhất (đã che token); cấu hình nhắc việc; `jobs_running` |
| notify | `POST /api/notify/test` | QL | Gửi một tin thử ra mọi kênh đã cấu hình và chờ kết quả từng kênh; `NOT_CONFIGURED` (400) nếu chưa có kênh nào. Ghi nhật ký `notify.test` |

Trang kiosk `GET /kiosk/` là tệp tĩnh (HTML, JS, CSS), không cần đăng nhập và không chứa bí mật; khóa máy chỉ nằm trong trình duyệt của máy kiosk.

Loại thông báo (`type`) trong `GET /api/notifications` (module F và H):

| `type` | Người nhận | Khi nào | Gửi ra Telegram/webhook |
|--------|-----------|---------|------------------------|
| `logout_during_work` | quản lý | nhân viên đăng xuất trong giờ làm | có |
| `no_checkin` | quản lý | có ca hôm nay, quá giờ vào ca `NOTIFY_NO_CHECKIN_MINUTES` phút (mặc định 30) vẫn chưa chấm công vào | có |
| `forgot_checkout` | quản lý | đã vào ca, đến hạn chấm công ra (hết ca + 120 phút) vẫn chưa ra | có |
| `checkout_reminder` | nhân viên | hết ca `NOTIFY_CHECKOUT_REMINDER_MINUTES` phút (mặc định 15) mà chưa chấm công ra | không |
| `schedule_added`, `schedule_removed` | nhân viên | quản lý xếp lịch mới hoặc xóa lịch của mình | không |
| `attendance_edited` | nhân viên | quản lý sửa hoặc bổ sung chấm công của mình (kèm lý do) | không |
| `salary_edited` | nhân viên | quản lý sửa lương một ngày của mình | không |
| `test` | quản lý | quản lý bấm *Gửi tin thử* | có |

App cũ gặp loại lạ thì hiện chuông mặc định, không lỗi.

Giới hạn khoảng ngày của `from`/`to`: tối đa 93 ngày; mặc định là tháng hiện tại.

Mã lỗi thường gặp: `UNAUTHENTICATED` (401), `KIOSK_UNAUTHORIZED` (401, khóa kiosk sai hoặc bị thu hồi), `PASSWORD_CHANGE_REQUIRED` (403), `FORBIDDEN` (403), `VALIDATION` (400), `QR_INVALID` (400), `NOT_SCHEDULED` (403 khi quét, 409 khi quản lý bổ sung), `ALREADY_EXISTS` (409), `KIOSK_ACCOUNT` (401), `OUT_OF_WINDOW`, `OUT_OF_RANGE` (403), `TOO_SOON` (409), `CONFLICT` (409), `RATE_LIMITED` (429).

Nhật ký thao tác tự ghi mọi API có trong `backend/src/modules/reports/audit.catalog.js`, kể cả khi thất bại. Thêm API mới làm thay đổi dữ liệu thì thêm một dòng vào danh mục đó.
