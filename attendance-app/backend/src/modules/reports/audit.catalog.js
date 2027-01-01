'use strict';

/**
 * Danh mục thao tác được ghi vào nhật ký (module G).
 * Mỗi dòng: phương thức, đường dẫn (biểu thức), mã hành động, tên tiếng Việt, nhóm, và cách xác định đối tượng.
 *   pathTarget : lấy đối tượng từ tham số trên đường dẫn, TRƯỚC khi xử lý (để còn đọc được bản ghi sắp bị xóa/sửa)
 *   after      : lấy đối tượng sau khi xử lý, từ body gửi lên hoặc kết quả trả về (bản ghi vừa tạo)
 *   extra      : chọn vài trường an toàn trong kết quả trả về để đưa vào chi tiết
 *   snapshot   : ghi kèm giá trị cũ của đối tượng (old_...) để so với giá trị mới
 * Thêm API mới làm thay đổi dữ liệu thì thêm một dòng ở đây; API không có trong danh mục sẽ không được ghi.
 */
const CATEGORIES = [
  { key: 'auth', label: 'Đăng nhập, đăng xuất' },
  { key: 'account', label: 'Tài khoản nhân viên' },
  { key: 'schedule', label: 'Ca và lịch làm việc' },
  { key: 'attendance', label: 'Chấm công' },
  { key: 'salary', label: 'Lương' },
  { key: 'kiosk', label: 'Máy kiosk' },
  { key: 'system', label: 'Hệ thống' },
];

const ENTRIES = [
  {
    method: 'POST', path: /^\/api\/auth\/login$/, action: 'auth.login', label: 'Đăng nhập app', category: 'auth',
    actorCode: (req) => req.body?.employee_code,
    after: ({ res }) => (res?.user ? { actorId: res.user.id, actorRole: res.user.role } : null),
  },
  { method: 'POST', path: /^\/api\/auth\/change-password$/, action: 'auth.change_password', label: 'Đổi mật khẩu', category: 'auth' },
  {
    method: 'POST', path: /^\/api\/auth\/logout$/, action: 'auth.logout', label: 'Đăng xuất', category: 'auth',
    extra: (res) => ({ during_work: res?.during_work, notified: res?.notified }),
  },
  {
    method: 'POST', path: /^\/api\/employees$/, action: 'employee.create', label: 'Thêm nhân viên', category: 'account',
    after: ({ res }) => (res?.employee ? { type: 'user', id: res.employee.id } : null),
  },
  { method: 'PATCH', path: /^\/api\/employees\/(\d+)$/, action: 'employee.update', label: 'Sửa nhân viên', category: 'account', pathTarget: 'user', snapshot: true },
  {
    method: 'POST', path: /^\/api\/employees\/(\d+)\/reset-password$/, action: 'employee.reset_password',
    label: 'Cấp lại mật khẩu nhân viên', category: 'account', pathTarget: 'user',
  },
  { method: 'PUT', path: /^\/api\/shifts\/(\d+)$/, action: 'shift.update', label: 'Sửa giờ ca', category: 'schedule', pathTarget: 'shift', snapshot: true },
  {
    method: 'POST', path: /^\/api\/schedules$/, action: 'schedule.create', label: 'Xếp lịch', category: 'schedule',
    after: ({ req }) => (Number.isInteger(req.body?.user_id) ? { type: 'user', id: req.body.user_id } : null),
  },
  { method: 'DELETE', path: /^\/api\/schedules\/(\d+)$/, action: 'schedule.delete', label: 'Xóa lịch', category: 'schedule', pathTarget: 'schedule' },
  {
    method: 'POST', path: /^\/api\/attendance\/scan$/, action: 'attendance.scan', label: 'Quét mã chấm công', category: 'attendance',
    extra: (res) => ({ result: res?.action, shift: res?.shift?.name, late_minutes: res?.late_minutes, early_leave_minutes: res?.early_leave_minutes }),
  },
  {
    method: 'POST', path: /^\/api\/attendance$/, action: 'attendance.create_manual', label: 'Bổ sung chấm công', category: 'attendance',
    after: ({ res }) => (res?.attendance ? { type: 'attendance', id: res.attendance.id } : null),
  },
  {
    method: 'PATCH', path: /^\/api\/attendance\/(\d+)$/, action: 'attendance.update', label: 'Sửa giờ chấm công',
    category: 'attendance', pathTarget: 'attendance', snapshot: true,
  },
  { method: 'PUT', path: /^\/api\/salary\/(\d+)\/\d{4}-\d{2}-\d{2}$/, action: 'salary.update', label: 'Sửa lương', category: 'salary', pathTarget: 'user' },
  {
    method: 'POST', path: /^\/api\/kiosk-accounts$/, action: 'kiosk_account.create', label: 'Tạo tài khoản kiosk', category: 'kiosk',
    after: ({ res }) => (res?.account ? { type: 'kiosk_account', id: res.account.id } : null),
  },
  {
    method: 'PATCH', path: /^\/api\/kiosk-accounts\/(\d+)$/, action: 'kiosk_account.update', label: 'Khóa/mở tài khoản kiosk',
    category: 'kiosk', pathTarget: 'kiosk_account', snapshot: true,
  },
  {
    method: 'POST', path: /^\/api\/kiosk-accounts\/(\d+)\/reset-password$/, action: 'kiosk_account.reset_password',
    label: 'Đặt lại mật khẩu kiosk', category: 'kiosk', pathTarget: 'kiosk_account',
  },
  {
    method: 'POST', path: /^\/api\/kiosk-devices$/, action: 'kiosk_device.create', label: 'Cấp khóa thiết bị kiosk', category: 'kiosk',
    after: ({ res }) => (res?.device ? { type: 'kiosk_device', id: res.device.id } : null),
  },
  {
    method: 'DELETE', path: /^\/api\/kiosk-devices\/(\d+)$/, action: 'kiosk_device.revoke', label: 'Thu hồi khóa kiosk',
    category: 'kiosk', pathTarget: 'kiosk_device',
  },
  { method: 'POST', path: /^\/api\/notify\/test$/, action: 'notify.test', label: 'Gửi thông báo thử', category: 'system' },
  {
    method: 'POST', path: /^\/api\/kiosk\/login$/, action: 'kiosk.login', label: 'Máy kiosk đăng nhập', category: 'kiosk',
    actorCode: (req) => req.body?.account_code, actorRole: 'kiosk',
  },
];

// Các hành động do lệnh dòng lệnh trên máy chủ ghi (không đi qua API)
const CLI_ACTIONS = [
  { action: 'cli.reset_password', label: 'Đặt lại mật khẩu bằng dòng lệnh', category: 'system' },
  { action: 'cli.kiosk_account_create', label: 'Tạo tài khoản kiosk bằng dòng lệnh', category: 'system' },
  { action: 'cli.kiosk_key_create', label: 'Cấp khóa kiosk bằng dòng lệnh', category: 'system' },
  { action: 'cli.seed_manager', label: 'Tạo tài khoản quản lý bằng dòng lệnh', category: 'system' },
  { action: 'cli.seed_staging', label: 'Tạo dữ liệu mẫu cho staging', category: 'system' },
];

const ACTIONS = [...ENTRIES.map(({ action, label, category }) => ({ action, label, category })), ...CLI_ACTIONS];
const ACTION_BY_CODE = new Map(ACTIONS.map((a) => [a.action, a]));

function match(method, path) {
  for (const e of ENTRIES) {
    if (e.method !== method) continue;
    const m = e.path.exec(path);
    if (m) return { entry: e, pathId: m[1] ? Number(m[1]) : null };
  }
  return null;
}

module.exports = { CATEGORIES, ACTIONS, ACTION_BY_CODE, match };
