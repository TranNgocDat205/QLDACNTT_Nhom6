# Thiết kế giao diện (UI/UX)

**Lưu ý cho gói C:** màn hình quét (số 6) dùng nút giả lập thay camera, và màn hình QR (số 13) luôn hiện mã mẫu; các màn hình còn lại giống bản đầy đủ nhưng chạy bằng dữ liệu giả.

**Phạm vi tài liệu này:** mô tả các màn hình **đang có trong app Flutter**, lập từ code (`mobile/lib/features/`). Đây là bản ghi hiện trạng, **không phải bản thiết kế do người dùng duyệt**. Chưa có wireframe, mockup, bộ màu/chữ chính thức hay kiểm tra khả năng tiếp cận; các mục đó nằm ở phần "Việc còn thiếu" cuối file.

## 1. Luồng điều hướng

Màn hình đầu tiên được chọn tự động theo trạng thái tài khoản (`main.dart`, lớp `Gate`).

```mermaid
flowchart TD
  A[Mở app] --> B{Đã đăng nhập?}
  B -- Chưa --> L[Đăng nhập]
  L --> B
  B -- Rồi --> C{Phải đổi mật khẩu?}
  C -- Có --> P[Đổi mật khẩu bắt buộc]
  P --> C
  C -- Không --> R{Vai trò}
  R -- Nhân viên --> E[Khung nhân viên: Lịch / Chấm công / Lương]
  R -- Quản lý --> M[Khung quản lý: Nhân viên / Lịch / Mã QR / Lương]
```

Cả hai khung dùng thanh điều hướng dưới (NavigationBar); góc phải thanh tiêu đề là menu tài khoản (Đổi mật khẩu, Đăng xuất). Mỗi lần chuyển tab, màn hình được dựng lại để dữ liệu luôn mới.

## 2. Danh mục màn hình

| # | Màn hình | Vai trò | Thành phần chính | Trạng thái đặc biệt |
|---|----------|---------|------------------|---------------------|
| 1 | Đăng nhập | Cả hai | Ô *Mã nhân viên*, *Mật khẩu*, nút *Đăng nhập*, mục *Máy chủ* với ô *Địa chỉ máy chủ* | Hiện thông báo lỗi khi sai mã/mật khẩu |
| 2 | Đổi mật khẩu | Cả hai | *Mật khẩu hiện tại*, *Mật khẩu mới (tối thiểu 8 ký tự)*, *Nhập lại mật khẩu mới* | Chế độ bắt buộc (lần đầu hoặc sau khi được cấp lại): chỉ có nút *Đăng xuất* để thoát |
| 3 | Menu tài khoản | Cả hai | Tên người dùng, *Đổi mật khẩu*, *Đăng xuất* | |
| 4 | Lịch làm việc (NV) | Nhân viên | Danh sách 30 ngày tới: ngày, ca, giờ; hôm nay có chú thích "(hôm nay)" và tô màu biểu tượng | Rỗng: "30 ngày tới bạn chưa có lịch làm việc"; kéo xuống để làm mới |
| 5 | Chấm công (NV) | Nhân viên | Thẻ *Hôm nay* (các ca trong ngày), nút lớn *Quét mã QR để chấm công*, danh sách *14 ngày gần nhất* (giờ vào, giờ ra, số phút muộn) | Không có ca: "Bạn không có ca làm việc hôm nay"; chưa có lịch sử: "Chưa có lần chấm công nào" |
| 6 | Quét mã chấm công | Nhân viên | Khung camera với dòng hướng dẫn quét; ở bản debug có nút bàn phím để nhập mã thử | Lỗi: hộp thoại *Chưa chấm công được* kèm lý do từ server. Thành công: quay về màn hình 5 và hiện hộp thoại kết quả (tên, ca, giờ, vào hay ra) kèm rung nhẹ |
| 7 | Lương (NV) | Nhân viên | Chọn tháng bằng mũi tên trái/phải, tổng lương trong tháng, danh sách ngày có lương và ghi chú | Rỗng: "Chưa có ngày công nào trong tháng này" |
| 8 | Nhân viên (QL) | Quản lý | Danh sách (mã, tên, lương giờ, trạng thái khóa), nút nổi *Thêm nhân viên*; chạm một dòng để sửa | Rỗng: "Chưa có nhân viên nào" |
| 9 | Thêm/sửa nhân viên | Quản lý | *Họ tên*, *Lương theo giờ (VND/giờ)*, *Mã nhân viên (để trống = tự cấp)*, công tắc *Đang hoạt động*, nút *Cấp lại mật khẩu* | Hộp xác nhận cấp lại mật khẩu cảnh báo nhân viên sẽ bị đăng xuất khỏi mọi thiết bị |
| 10 | Thông tin đăng nhập vừa cấp | Quản lý | Tên đăng nhập, *Mật khẩu tạm* (chọn được để chép), nút *Sao chép*, *Đã ghi lại* | Không đóng được bằng chạm ra ngoài; nhắc rằng mật khẩu chỉ hiện một lần |
| 11 | Lịch làm việc (QL) | Quản lý | Chọn ngày bằng mũi tên, danh sách theo ca, nút xóa từng dòng (có chú thích "Xóa khỏi lịch"), nút nổi *Xếp lịch* | Rỗng: "Chưa có ai được xếp lịch ngày này" |
| 12 | Hộp thoại Xếp lịch | Quản lý | *Nhân viên*, *Ca*, *Số ngày liên tiếp* (từ 1 đến 31, nút + và −) | |
| 13 | Mã QR / Màn hình chấm công | Quản lý | Mã QR lớn tự đổi, tên ca đang mở, dòng nhắc không chụp ảnh gửi người khác; bảng *Chấm công hôm nay* (Giờ, Mã NV, Họ tên, Ca, Vào, Ra, Ghi chú) và số liệu *Đã vào …* | Ngoài giờ ca: "Hiện không có ca nào đang mở chấm công"; chưa ai chấm: "Chưa có ai chấm công" |
| 14 | Lương (QL) | Quản lý | Chọn tháng, ô chọn nhân viên, nút *Thêm / sửa lương một ngày*, danh sách ngày lương | Hộp sửa lương có *Số tiền (VND)* và *Ghi chú (lý do chỉnh sửa)* |

## 3. Hành vi đáng ghi nhận cho thiết kế

- **Màn hình QR thích ứng theo bề rộng:** từ 900 điểm ảnh trở lên chia hai cột (QR rộng 380 bên trái, bảng chấm công bên phải); hẹp hơn thì xếp dọc. Bảng làm mới mỗi 3 giây; mã QR tự lấy mã mới trước khi hết hạn (cách nhau 2 đến 60 giây theo `refresh_in` của server).
- **Màn hình QR dành cho thiết bị đặt cố định** (máy tính bảng hoặc màn hình ở cửa) đăng nhập bằng tài khoản quản lý. Nếu thiết bị này bị lấy mất thì người nhặt có toàn quyền quản lý; đây là rủi ro thiết kế, xem mục 5.
- **Thông báo thành công cho nhân viên** hiện bằng hộp thoại ở màn hình Chấm công sau khi quét, kèm rung nhẹ trên thiết bị; chưa có thông báo đẩy.
- **Tải dữ liệu:** các danh sách dùng chung một thành phần `Loader` (vòng xoay khi tải, lỗi kèm thử lại) và kéo xuống để làm mới.
- **Tiền** hiển thị dạng số nguyên VND; **ngày** hiển thị kèm thứ trong tuần (hàm `dayLabel`).
- **Giao diện** dùng Material 3 với màu chủ đạo chàm (indigo); chưa có chế độ tối được kiểm thử riêng.

## 4. Quy ước hiện có

| Thành phần | Quy ước trong code |
|-----------|--------------------|
| Điều hướng chính | Thanh dưới, 3 tab (NV) hoặc 4 tab (QL) |
| Hành động chính trên danh sách | Nút nổi mở rộng (*Thêm nhân viên*, *Xếp lịch*) |
| Hành động chính trên thẻ | Nút nền đặc (*Quét mã QR để chấm công*) |
| Xác nhận thao tác rủi ro | Hộp thoại có nút *Hủy* và nút hành động |
| Ngôn ngữ | Tiếng Việt, chưa tách khỏi code để đa ngôn ngữ |

## 5. Vấn đề thiết kế nhìn thấy từ code

Các điểm sau là nhận xét từ đọc code, chưa kiểm chứng với người dùng thật.

1. **Tài khoản quản lý trên thiết bị cố định.** [Có khả năng cao] Màn hình QR chạy dưới phiên quản lý nên mất thiết bị là mất quyền quản lý. Hướng khắc phục cần thiết kế: vai trò "màn hình QR" chỉ có quyền xem QR và bảng chấm công, hoặc khóa thiết bị bằng PIN. Cần quyết định trước khi triển khai (liên quan mục D, E).
2. **Khóa/mở khóa nhân viên nằm trong màn hình sửa**, không nhìn thấy trên danh sách ngoài chữ "Đã khóa" nhỏ ở dòng phụ. [Ước đoán] Người quản lý có thể bỏ sót nhân viên đã bị khóa khi nhân viên báo không đăng nhập được.
3. **Màn hình Lương của quản lý xem từng nhân viên một**, chưa có bảng tổng hợp theo kỳ cho tất cả; phần này thuộc báo cáo (mục G).
4. **Chưa có phản hồi khi không có mạng** ngoài thông báo lỗi chung; chưa có chế độ ngoại tuyến cho nhân viên.
5. **Nút nhập mã thử** trên màn hình quét chỉ có ở bản debug (`kDebugMode`); cần giữ nguyên điều kiện này khi phát hành.

## 6. Việc còn thiếu cho mục C (Trang)

- Wireframe hoặc mockup cho các màn hình ở mục 2 (có thể làm trên Figma và đặt liên kết hoặc ảnh xuất vào thư mục `ui/`).
- Bộ nguyên tắc hình ảnh: màu, cỡ chữ, khoảng cách, trạng thái nút.
- Kiểm tra khả năng tiếp cận: độ tương phản, cỡ chữ khi người dùng phóng to, vùng chạm tối thiểu.
- Thiết kế cho các tính năng chưa có: cảnh báo quản trị (F), báo cáo (G), thông báo (H).
- Kiểm thử khả dụng với vài nhân viên và một quản lý thật.
