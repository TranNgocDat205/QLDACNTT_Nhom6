# Module F: giám sát đăng xuất, cảnh báo quản trị viên

| Đường dẫn | Ai gọi | Việc |
|-----------|--------|------|
| `GET /api/auth/logout-check` | người đang đăng nhập | `warn` = true nếu nhân viên đang trong giờ làm, kèm `message` để app hiện cảnh báo |
| `POST /api/auth/logout` | người đang đăng nhập | ghi sự kiện đăng xuất; nếu đang trong giờ làm thì gửi thông báo cho mọi quản lý |
| `GET /api/notifications` | người đang đăng nhập | thông báo của mình, mới nhất trước, kèm số chưa đọc |
| `GET /api/notifications/unread-count` | người đang đăng nhập | số chưa đọc (app hỏi mỗi 30 giây) |
| `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` | người đang đăng nhập | đánh dấu đã đọc |
| `GET /api/logout-events?from&to&user_id` | quản lý | lịch sử đăng xuất |

"Trong giờ làm" nghĩa là: hôm nay đã chấm công vào mà chưa chấm công ra, hoặc giờ hiện tại nằm trong giờ một ca được xếp hôm nay.

Giới hạn: chỉ ghi nhận khi nhân viên bấm Đăng xuất trong app. Gỡ app, xóa dữ liệu app, tắt máy hoặc hết hạn phiên (12 giờ) không gửi được gì lên máy chủ. Chưa có thông báo đẩy khi app quản lý đang đóng (thuộc mục H).
