-- DỮ LIỆU MẪU (hư cấu). Mọi tài khoản dùng mật khẩu: Demo12345
-- Ngày tháng tính theo hôm nay (giờ UTC+7), nên dữ liệu luôn "mới": 5 ngày trước đến 13 ngày tới.

-- 3 ca mặc định
INSERT INTO shifts (name, start_time, end_time) VALUES
  ('Ca sáng',  '06:00', '12:00'),
  ('Ca chiều', '12:00', '18:00'),
  ('Ca tối',   '18:00', '22:00');

-- Tài khoản: id 1 là quản lý; id 2 đến 6 là nhân viên
-- (id 5 đã bị khóa; id 6 chưa đổi mật khẩu lần đầu)
INSERT INTO users (id, employee_code, full_name, role, password_hash, must_change_password, hourly_rate, active) VALUES
  (1, 'QL0001',     'Trần Thị Quản Lý', 'manager',  '$2b$10$1SW4c/n1j6wqXP38Joy71uNXA7Mdg.c9tJ2wE/mjN15Mu3kNiSKXm', 0, 0,     1),
  (2, 'NV23806001', 'Nguyễn Văn An',    'employee', '$2b$10$1SW4c/n1j6wqXP38Joy71uNXA7Mdg.c9tJ2wE/mjN15Mu3kNiSKXm', 0, 30000, 1),
  (3, 'NV23806002', 'Lê Thị Bình',      'employee', '$2b$10$1SW4c/n1j6wqXP38Joy71uNXA7Mdg.c9tJ2wE/mjN15Mu3kNiSKXm', 0, 32000, 1),
  (4, 'NV23806003', 'Phạm Quốc Cường',  'employee', '$2b$10$1SW4c/n1j6wqXP38Joy71uNXA7Mdg.c9tJ2wE/mjN15Mu3kNiSKXm', 0, 28000, 1),
  (5, 'NV23806004', 'Võ Minh Dũng',     'employee', '$2b$10$1SW4c/n1j6wqXP38Joy71uNXA7Mdg.c9tJ2wE/mjN15Mu3kNiSKXm', 0, 30000, 0),
  (6, 'NV23806005', 'Hoàng Thu Hà',     'employee', '$2b$10$1SW4c/n1j6wqXP38Joy71uNXA7Mdg.c9tJ2wE/mjN15Mu3kNiSKXm', 1, 35000, 1);

-- Kế hoạch tạm: mỗi nhân viên đang hoạt động một ca mỗi ngày, xoay vòng sáng/chiều/tối
CREATE TEMP TABLE _plan AS
WITH RECURSIVE d(off) AS (SELECT -5 UNION ALL SELECT off + 1 FROM d WHERE off < 13)
SELECT u.id AS user_id,
       date('now', '+7 hours', d.off || ' days') AS work_date,
       d.off AS off,
       1 + ((u.id + d.off + 100) % 3) AS shift_id,
       ((u.id + d.off + 100) % 4) * 5 AS late
FROM users u, d
WHERE u.role = 'employee' AND u.active = 1;

INSERT INTO schedules (user_id, work_date, shift_id)
SELECT user_id, work_date, shift_id FROM _plan;

-- Các ngày đã qua: có chấm công vào/ra (đi muộn 0, 5, 10 hoặc 15 phút), ra đúng giờ
INSERT INTO attendance (user_id, work_date, shift_id, check_in_at, check_out_at, late_minutes, early_leave_minutes)
SELECT p.user_id, p.work_date, p.shift_id,
       strftime('%Y-%m-%dT%H:%M:%fZ', datetime(p.work_date || ' ' || sh.start_time || ':00', '+' || p.late || ' minutes', '-7 hours')),
       strftime('%Y-%m-%dT%H:%M:%fZ', datetime(p.work_date || ' ' || sh.end_time   || ':00', '-7 hours')),
       p.late, 0
FROM _plan p JOIN shifts sh ON sh.id = p.shift_id
WHERE p.off < 0;

-- Lương từng ngày = số phút làm trong ca x lương giờ / 60 (làm tròn)
INSERT INTO salary_days (user_id, work_date, amount, note, updated_at)
SELECT m.user_id, m.work_date,
       CAST(ROUND(u.hourly_rate * m.minutes / 60.0) AS INTEGER),
       'Tự tính: ' || (m.minutes / 60) || ' giờ ' || (m.minutes % 60) || ' phút',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (SELECT p.user_id, p.work_date,
             (CAST(substr(sh.end_time, 1, 2) AS INTEGER) - CAST(substr(sh.start_time, 1, 2) AS INTEGER)) * 60 - p.late AS minutes
      FROM _plan p JOIN shifts sh ON sh.id = p.shift_id
      WHERE p.off < 0) m
JOIN users u ON u.id = m.user_id;

-- Một lần quản lý sửa tay lương (để có dữ liệu cho nhật ký sửa lương)
UPDATE salary_days SET amount = amount + 50000, note = 'Thưởng chuyên cần', edited_by = 1,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE user_id = 2 AND work_date = date('now', '+7 hours', '-2 days');
INSERT INTO salary_audit (user_id, work_date, old_amount, new_amount, note, edited_by, edited_at)
SELECT user_id, work_date, amount - 50000, amount, note, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM salary_days WHERE user_id = 2 AND work_date = date('now', '+7 hours', '-2 days');

DROP TABLE _plan;
