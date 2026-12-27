# Module G: báo cáo tổng hợp và tra cứu nhật ký thao tác

| Đường dẫn | Ai gọi | Việc |
|-----------|--------|------|
| `GET /api/reports/summary?from&to&user_id` | quản lý; nhân viên chỉ thấy của mình | tổng hợp theo nhân viên và toàn công ty |
| `GET /api/reports/daily?from&to&user_id` | như trên | các chỉ số theo từng ngày |
| `GET /api/audit-log?from&to&category&action&success&user_id&q&before_id&limit` | quản lý | tra cứu nhật ký, mới nhất trước |
| `GET /api/audit-log/actions` | quản lý | danh sách nhóm và mã thao tác |

| File | Nội dung |
|------|----------|
| `index.js` | đăng ký route; `before` gắn middleware ghi nhật ký trước mọi route |
| `audit.catalog.js` | **danh mục API được ghi**. Thêm API mới làm thay đổi dữ liệu thì thêm một dòng ở đây |
| `audit.middleware.js` | ghi một dòng cho mỗi request khớp danh mục, kể cả khi thất bại |
| `audit.store.js` | bộ lọc bỏ dữ liệu nhạy cảm, hàm `writeAudit` (lệnh dòng lệnh cũng dùng) |
| `audit.routes.js` | API tra cứu |
| `reports.service.js` | cách tính từng chỉ số báo cáo (ghi ở đầu file) |

Nhật ký không bao giờ chứa mật khẩu, mật khẩu ban đầu, token, mã QR, khóa kiosk hay vị trí GPS; có test kiểm tra điều này (`test/audit.test.js`).

Giới hạn: chỉ ghi các API có trong danh mục; sửa thẳng file CSDL không được ghi; chưa có xuất file và chưa có chính sách xóa nhật ký cũ.
