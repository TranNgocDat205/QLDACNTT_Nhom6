# Lược đồ CSDL (SQLite)

Nguồn: `backend/src/core/db.js`. Số tiền là số nguyên VND. Ngày là `YYYY-MM-DD` giờ địa phương; thời điểm là ISO 8601 UTC.

| Bảng | Mục đích | Cột chính |
|------|----------|-----------|
| `users` | Tài khoản quản lý và nhân viên | `employee_code` (duy nhất, tên đăng nhập), `full_name`, `role` (`manager`/`employee`), `password_hash`, `must_change_password`, `hourly_rate`, `active`, `token_version` |
| `shifts` | Ca làm việc | `name`, `start_time`, `end_time` (`HH:MM`, cùng ngày); mặc định 3 ca sáng/chiều/tối |
| `schedules` | Lịch làm: nhân viên nào làm ca nào ngày nào | `user_id`, `work_date`, `shift_id`; duy nhất theo bộ ba |
| `attendance` | Lượt chấm công | `user_id`, `work_date`, `shift_id`, `check_in_at`, `check_out_at` (rỗng khi chưa ra), `late_minutes`, `early_leave_minutes`; duy nhất theo (nhân viên, ngày, ca) |
| `salary_days` | Lương từng ngày | khóa chính (`user_id`, `work_date`), `amount`, `note`, `edited_by` (rỗng = hệ thống tự tính; có giá trị = quản lý đã sửa tay, hệ thống không ghi đè nữa) |
| `kiosk_accounts` | Tài khoản của máy kiosk (không nằm trong `users`) | `account_code` (KIOSK01...), `name`, `password_hash` (bcrypt), `active`, `created_by`, `last_login_at` |
| `kiosk_devices` | Máy kiosk đặt ở công ty | `name`, `key_hash` (SHA-256 của khóa; khóa thật không lưu), `active` (0 = đã thu hồi), `created_by`, `created_at`, `last_seen_at`, `account_id` (trống nếu khóa cấp tay) |
| `attendance_audit` | Nhật ký quản lý sửa hoặc bổ sung chấm công | `attendance_id`, `action` (`create`/`update`), `old_check_in_at`, `old_check_out_at`, `new_check_in_at`, `new_check_out_at`, `reason`, `edited_by`, `edited_at` |
| `logout_events` | Mỗi lần nhân viên bấm đăng xuất (module F) | `user_id`, `at`, `work_date`, `during_work` (1 = đang trong giờ làm), `reason` (`open_attendance`/`during_shift`), `shift_id`, `attendance_id` |
| `notifications` | Thông báo trong app, mỗi người nhận một dòng | `recipient_id`, `type` (vd. `logout_during_work`), `title`, `body`, `subject_user_id`, `created_at`, `read_at` |
| `notification_deliveries` | Hàng đợi tin gửi ra ngoài app (module H). Mỗi tin cho quản lý tạo một dòng cho mỗi kênh đang bật | `channel` (`telegram`/`webhook`), `type`, `title`, `body`, `status` (`pending`/`sending`/`sent`/`failed`), `attempts` (tối đa 3), `next_attempt_at`, `last_error` (đã che token và địa chỉ webhook), `created_at`, `sent_at` |
| `notify_reminders` | Đánh dấu nhắc việc đã gửi để mỗi việc chỉ nhắc một lần, kể cả khi máy chủ khởi động lại | khóa chính (`kind`, `ref_id`): `kind` là `checkout_reminder`/`forgot_checkout` (`ref_id` = `attendance.id`) hoặc `no_checkin` (`ref_id` = `schedules.id`); `sent_at` |
| `audit_log` | Nhật ký thao tác của module G, chỉ thêm, không sửa, không xóa qua API | `at`, `actor_id`, `actor_code` (với đăng nhập thất bại là mã đã gõ), `actor_role` (`manager`/`employee`/`kiosk`/`cli`), `action` (vd. `employee.reset_password`), `target_type`, `target_id`, `target_label`, `subject_user_id` (nhân viên bị tác động), `status`, `success`, `error_code`, `details` (JSON đã bỏ mật khẩu, token, khóa, vị trí GPS), `ip` |
| `salary_audit` | Nhật ký mỗi lần quản lý sửa lương | `user_id`, `work_date`, `old_amount`, `new_amount`, `note`, `edited_by`, `edited_at` |

## Sơ đồ quan hệ

```mermaid
erDiagram
  users ||--o{ schedules : "được xếp"
  shifts ||--o{ schedules : "có"
  users ||--o{ attendance : "chấm công"
  shifts ||--o{ attendance : "thuộc ca"
  users ||--o{ salary_days : "có lương ngày"
  users ||--o{ salary_audit : "bị sửa lương"
  users ||--o{ salary_audit : "người sửa (edited_by)"
  users ||--o{ kiosk_devices : "cấp bởi"
  users ||--o{ kiosk_accounts : "tạo bởi"
  kiosk_accounts ||--o{ kiosk_devices : "đăng nhập ra khóa"
  attendance ||--o{ attendance_audit : "bị sửa"
  users ||--o{ attendance_audit : "người sửa (edited_by)"
  users ||--o{ logout_events : "đăng xuất"
  users ||--o{ notifications : "nhận (recipient_id)"
  users ||--o{ audit_log : "thao tác (actor_id)"
  users { int id PK
    text employee_code UK
    text full_name
    text role
    int hourly_rate
    int active
    int token_version }
  shifts { int id PK
    text name UK
    text start_time
    text end_time }
  schedules { int id PK
    int user_id FK
    text work_date
    int shift_id FK }
  attendance { int id PK
    int user_id FK
    text work_date
    int shift_id FK
    text check_in_at
    text check_out_at
    int late_minutes
    int early_leave_minutes }
  salary_days { int user_id PK
    text work_date PK
    int amount
    text note
    int edited_by }
  kiosk_devices { int id PK
    text name
    text key_hash UK
    int active
    int created_by FK
    text created_at
    text last_seen_at
    int account_id FK }
  kiosk_accounts { int id PK
    text account_code UK
    text name
    text password_hash
    int active
    int created_by FK
    text created_at
    text last_login_at }
  salary_audit { int id PK
    int user_id
    text work_date
    int old_amount
    int new_amount
    int edited_by FK
    text edited_at }
  attendance_audit { int id PK
    int attendance_id FK
    text action
    text old_check_in_at
    text old_check_out_at
    text new_check_in_at
    text new_check_out_at
    text reason
    int edited_by FK
    text edited_at }
  logout_events { int id PK
    int user_id FK
    text at
    text work_date
    int during_work
    text reason
    int shift_id FK
    int attendance_id FK }
  notifications { int id PK
    int recipient_id FK
    text type
    text title
    text body
    int subject_user_id FK
    text created_at
    text read_at }
  audit_log { int id PK
    text at
    int actor_id FK
    text actor_code
    text actor_role
    text action
    text target_type
    int target_id
    text target_label
    int subject_user_id FK
    int status
    int success
    text error_code
    text details
    text ip }
  notification_deliveries { int id PK
    text channel
    text type
    text title
    text body
    text status
    int attempts
    text next_attempt_at
    text last_error
    text created_at
    text sent_at }
  notify_reminders { text kind PK
    int ref_id PK
    text sent_at }
```

## Quan hệ dạng chữ

```
users 1─n schedules n─1 shifts
users 1─n attendance n─1 shifts
users 1─n salary_days
users 1─n salary_audit      (edited_by cũng trỏ tới users)
attendance 1─n attendance_audit   (edited_by trỏ tới users)
users 1─n logout_events
users 1─n notifications     (recipient_id; subject_user_id là nhân viên được nhắc tới)
users 1─n audit_log         (actor_id; subject_user_id là nhân viên bị tác động)
notification_deliveries     (độc lập: bản sao nội dung tin gửi ra Telegram/webhook, không khóa ngoại)
notify_reminders            (ref_id trỏ tới attendance.id hoặc schedules.id tùy kind, không khóa ngoại)
```

## Ghi chú

- `attendance` chỉ giữ một dòng cho mỗi (nhân viên, ngày, ca); vào ca thì tạo dòng, ra ca thì cập nhật `check_out_at`.
- Lương một ngày được tính lại mỗi khi nhân viên chấm công ra, bằng tổng thời gian nằm trong khung ca nhân với `hourly_rate`.
- DB cũ có cột `daily_rate` được tự đổi tên thành `hourly_rate` và đặt về 0 khi mở (`migrateDailyToHourly`) để tránh tính sai tiền.
- Quản lý sửa giờ chấm công thì `attendance` được cập nhật tại chỗ và giờ cũ nằm trong `attendance_audit`; không xóa dòng nhật ký nào.
- `notification_deliveries` và `notify_reminders` là bảng mới của module H, được tạo tự động khi máy chủ mở CSDL cũ (không cần chạy lệnh nâng cấp). Cả hai lớn dần; chưa có chính sách xóa bớt.
- `audit_log` lớn dần theo thời gian (mỗi lần quét chấm công là một dòng). Chưa có chính sách xóa bớt dữ liệu cũ; khi cần, nhóm thống nhất thời hạn lưu (vd. 2 năm) rồi mới làm.
