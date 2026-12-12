# Lược đồ CSDL (SQLite)

Nguồn: `backend/src/core/db.js`. Số tiền là số nguyên VND. Ngày là `YYYY-MM-DD` giờ địa phương; thời điểm là ISO 8601 UTC.

| Bảng | Mục đích | Cột chính |
|------|----------|-----------|
| `users` | Tài khoản quản lý và nhân viên | `employee_code` (duy nhất, tên đăng nhập), `full_name`, `role` (`manager`/`employee`), `password_hash`, `must_change_password`, `hourly_rate`, `active`, `token_version` |
| `shifts` | Ca làm việc | `name`, `start_time`, `end_time` (`HH:MM`, cùng ngày); mặc định 3 ca sáng/chiều/tối |
| `schedules` | Lịch làm: nhân viên nào làm ca nào ngày nào | `user_id`, `work_date`, `shift_id`; duy nhất theo bộ ba |
| `attendance` | Lượt chấm công | `user_id`, `work_date`, `shift_id`, `check_in_at`, `check_out_at` (rỗng khi chưa ra), `late_minutes`, `early_leave_minutes`; duy nhất theo (nhân viên, ngày, ca) |
| `salary_days` | Lương từng ngày | khóa chính (`user_id`, `work_date`), `amount`, `note`, `edited_by` (rỗng = hệ thống tự tính; có giá trị = quản lý đã sửa tay, hệ thống không ghi đè nữa) |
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
  salary_audit { int id PK
    int user_id
    text work_date
    int old_amount
    int new_amount
    int edited_by FK
    text edited_at }
```

## Quan hệ dạng chữ

```
users 1─n schedules n─1 shifts
users 1─n attendance n─1 shifts
users 1─n salary_days
users 1─n salary_audit      (edited_by cũng trỏ tới users)
```

## Ghi chú

- `attendance` chỉ giữ một dòng cho mỗi (nhân viên, ngày, ca); vào ca thì tạo dòng, ra ca thì cập nhật `check_out_at`.
- Lương một ngày được tính lại mỗi khi nhân viên chấm công ra, bằng tổng thời gian nằm trong khung ca nhân với `hourly_rate`.
- DB cũ có cột `daily_rate` được tự đổi tên thành `hourly_rate` và đặt về 0 khi mở (`migrateDailyToHourly`) để tránh tính sai tiền.
- Chưa có bảng nào cho mục F (giám sát logout) hoặc G (audit log thao tác tài khoản); người làm thêm bảng vào `db.js` rồi cập nhật file này.
