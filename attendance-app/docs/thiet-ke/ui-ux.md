# Thiết kế giao diện (UI/UX)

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
  R -- Quản lý --> M[Khung quản lý: Nhân viên / Lịch / Chấm công / Báo cáo / Lương, chuông thông báo]
```

Cả hai khung dùng thanh điều hướng dưới (NavigationBar); góc phải thanh tiêu đề là chuông thông báo và menu tài khoản (Đổi mật khẩu, Đăng xuất; quản lý có thêm *Kênh thông báo*). Mỗi lần chuyển tab, màn hình được dựng lại để dữ liệu luôn mới.

## 2. Danh mục màn hình

| # | Màn hình | Vai trò | Thành phần chính | Trạng thái đặc biệt |
|---|----------|---------|------------------|---------------------|
| 1 | Đăng nhập | Cả hai | Ô *Mã nhân viên*, *Mật khẩu*, nút *Đăng nhập*, mục *Máy chủ* với ô *Địa chỉ máy chủ* | Hiện thông báo lỗi khi sai mã/mật khẩu |
| 2 | Đổi mật khẩu | Cả hai | *Mật khẩu hiện tại*, *Mật khẩu mới (tối thiểu 8 ký tự)*, *Nhập lại mật khẩu mới* | Chế độ bắt buộc (lần đầu hoặc sau khi được cấp lại): chỉ có nút *Đăng xuất* để thoát |
| 3 | Menu tài khoản | Cả hai | Tên người dùng, *Kênh thông báo* (chỉ quản lý), *Đổi mật khẩu*, *Đăng xuất* | |
| 4 | Lịch làm việc (NV) | Nhân viên | Danh sách 30 ngày tới: ngày, ca, giờ; hôm nay có chú thích "(hôm nay)" và tô màu biểu tượng | Rỗng: "30 ngày tới bạn chưa có lịch làm việc"; kéo xuống để làm mới |
| 5 | Chấm công (NV) | Nhân viên | Thẻ *Hôm nay* (các ca trong ngày), nút lớn *Quét mã QR để chấm công*, danh sách *14 ngày gần nhất* (giờ vào, giờ ra, số phút muộn) | Không có ca: "Bạn không có ca làm việc hôm nay"; chưa có lịch sử: "Chưa có lần chấm công nào" |
| 6 | Quét mã chấm công | Nhân viên | Khung camera với dòng hướng dẫn quét; ở bản debug có nút bàn phím để nhập mã thử | Lỗi: hộp thoại *Chưa chấm công được* kèm lý do từ server. Thành công: quay về màn hình 5 và hiện hộp thoại kết quả (tên, ca, giờ, vào hay ra) kèm rung nhẹ |
| 7 | Lương (NV) | Nhân viên | Chọn tháng bằng mũi tên trái/phải, tổng lương trong tháng, danh sách ngày có lương và ghi chú | Rỗng: "Chưa có ngày công nào trong tháng này" |
| 8 | Nhân viên (QL) | Quản lý | Danh sách (mã, tên, lương giờ, trạng thái khóa), nút nổi *Thêm nhân viên*; chạm một dòng để sửa | Rỗng: "Chưa có nhân viên nào" |
| 9 | Thêm/sửa nhân viên | Quản lý | *Họ tên*, *Lương theo giờ (VND/giờ)*, *Mã nhân viên (để trống = tự cấp)*, công tắc *Đang hoạt động*, nút *Cấp lại mật khẩu* | Hộp xác nhận cấp lại mật khẩu cảnh báo nhân viên sẽ bị đăng xuất khỏi mọi thiết bị |
| 10 | Thông tin đăng nhập vừa cấp | Quản lý | Tên đăng nhập, *Mật khẩu tạm* (chọn được để chép), nút *Sao chép*, *Đã ghi lại* | Không đóng được bằng chạm ra ngoài; nhắc rằng mật khẩu chỉ hiện một lần |
| 11 | Lịch làm việc (QL) | Quản lý | Chọn ngày bằng mũi tên, nút đồng hồ *Giờ các ca*, danh sách theo ca kèm tình trạng chấm công (giờ vào, giờ ra, muộn, về sớm, *đã sửa*), chạm một dòng để sửa hoặc bổ sung chấm công, nút xóa từng dòng, nút nổi *Xếp lịch* | Rỗng: "Chưa có ai được xếp lịch ngày này"; ca đã vào mà quá giờ kết thúc chưa ra: dòng màu đỏ "Quên chấm công ra?" |
| 12 | Hộp thoại Xếp lịch | Quản lý | *Nhân viên*, *Ca*, *Số ngày liên tiếp* (từ 1 đến 31, nút + và −) | |
| 13 | Mã QR (tab Chấm công, thẻ *Mã QR*) | Quản lý | Mã QR lớn tự đổi, tên ca đang mở, dòng nhắc không chụp ảnh gửi người khác; bảng *Chấm công hôm nay* (Giờ, Mã NV, Họ tên, Ca, Vào, Ra, Ghi chú) và số liệu *Đã vào …* | Ngoài giờ ca: "Hiện không có ca nào đang mở chấm công"; chưa ai chấm: "Chưa có ai chấm công" |
| 14 | Lương (QL) | Quản lý | Chọn tháng, ô chọn nhân viên, nút *Thêm / sửa lương một ngày*, danh sách ngày lương | Hộp sửa lương có *Số tiền (VND)* và *Ghi chú (lý do chỉnh sửa)* |
| 15 | Máy kiosk (trang web) | Máy đặt ở công ty | Đồng hồ lớn, ca đang mở, mã QR lớn kèm thanh đếm ngược, 3 số liệu (*Đã vào ca*, *Đã ra ca*, *Chưa chấm công*), danh sách *Vừa chấm công* (tên, ca, giờ, *Đúng giờ* hoặc *Muộn N phút*), thông báo xanh khi có người vừa quét | Ngoài giờ ca: *Hiện chưa có ca chấm công* và ca kế tiếp; mất mạng: dải cảnh báo vàng và mã QR cũ bị ẩn sau 60 giây; lần đầu: form đăng nhập bằng mã và mật khẩu tài khoản kiosk (có liên kết "Dùng khóa thiết bị" cho cách cũ); khi tài khoản bị khóa hoặc đặt lại mật khẩu: tự quay về form đăng nhập kèm lời giải thích |
| 16 | Tài khoản máy kiosk (tab Chấm công, thẻ *Máy kiosk*) | Quản lý | Danh sách tài khoản kiosk (tên máy, mã KIOSK01..., trạng thái: chưa đăng nhập, đang chạy, đã khóa); nút thêm; chạm một dòng để khóa, mở lại hoặc đặt lại mật khẩu; mật khẩu hiện một lần kèm nút sao chép | Chưa có tài khoản nào; mất kết nối (nút thử lại) | Thêm và đặt lại mật khẩu hiện hộp thoại mật khẩu không đóng được bằng chạm ra ngoài |
| 17 | Cảnh báo đăng xuất (NV) | Nhân viên | Hộp thoại khi bấm Đăng xuất trong giờ làm: biểu tượng cảnh báo, câu mô tả tình trạng (ca nào, đã vào lúc mấy giờ, chưa ra) và giờ, ngày sẽ báo cho quản lý; nút *Ở lại* và nút đỏ *Vẫn đăng xuất* | Mất mạng: hộp thoại thứ hai nói rõ quản lý sẽ không nhận được thông báo, nút *Thử lại sau* và *Vẫn đăng xuất* |
| 18 | Thông báo | Cả hai | Chuông có số chưa đọc trên thanh tiêu đề; trang danh sách: tiêu đề in đậm khi chưa đọc, nội dung, giờ và ngày, chấm màu cho chưa đọc; nút *Đánh dấu đã đọc hết*; biểu tượng theo loại (đăng xuất, chưa chấm vào, quên chấm ra: nền đỏ nhạt; lịch, chấm công, lương, nhắc chấm ra: nền thường) | Chưa có thông báo nào; dòng nhắc "Có thông báo mới" khi số chưa đọc tăng |
| 19 | Sửa/bổ sung chấm công (QL) | Quản lý | Mở bằng cách chạm một dòng ở tab Lịch: tên, ca, ngày; nút chọn *Giờ vào*, *Giờ ra* (có nút xóa giờ ra), ô *Lý do* bắt buộc, *Xem lịch sử sửa* | Thiếu lý do, giờ ra trước giờ vào, giờ ở tương lai, chưa đổi gì: báo lỗi ngay trong hộp thoại |
| 20 | Giờ các ca (QL) | Quản lý | Mở bằng nút đồng hồ ở tab Lịch: danh sách ca và giờ; chạm để chọn giờ bắt đầu, kết thúc (24 giờ) | Giờ bắt đầu không trước giờ kết thúc: báo lỗi |
| 21 | Báo cáo tổng hợp (tab Báo cáo, thẻ *Tổng hợp*) | Quản lý | Chọn tháng bằng mũi tên; ô số liệu toàn công ty (nhân viên, ca đã xếp, đã chấm công, tỉ lệ chuyên cần, vắng, đi muộn, về sớm, quên chấm ra, đăng xuất trong giờ, sửa chấm công, tổng giờ làm, tổng lương; ô có vấn đề tô màu cảnh báo); danh sách nhân viên mở rộng được để xem chi tiết; danh sách theo ngày có thanh tỉ lệ chuyên cần | Tháng chưa có lịch: "Tháng này chưa có lịch làm việc"; mất kết nối: nút thử lại |
| 22 | Nhật ký thao tác (tab Báo cáo, thẻ *Nhật ký thao tác*) | Quản lý | Bộ lọc: khoảng ngày (mặc định 7 ngày gần nhất, tối đa 93), nhóm thao tác, kết quả, ô tìm theo mã/tên/nội dung; danh sách mới nhất trước: tên thao tác, thời điểm, người làm, đối tượng, lỗi (dòng thất bại tô đỏ); nút *Tải thêm*; chạm một dòng để xem đầy đủ (giá trị cũ, giá trị mới, lý do, IP) | Không có dòng nào khớp bộ lọc; chọn quá 93 ngày: báo lỗi |
| 23 | Kênh thông báo (QL) | Quản lý | Mở từ menu tài khoản: trạng thái Telegram và Webhook (*Đang bật* / *Chưa cấu hình*), nút *Gửi tin thử*, số tin *Đã gửi* / *Đang chờ* / *Lỗi*, danh sách lỗi gần đây, cấu hình nhắc việc | Chưa có kênh: nút *Gửi tin thử* mờ kèm hướng dẫn sửa `backend/.env`; kết quả gửi thử hiện trong hộp thoại theo từng kênh |

## 2b. Màn hình máy kiosk (số 15)

Trang web chạy toàn màn hình trên máy cố định, đọc được từ xa vài mét: chữ lớn, nền tối, tương phản cao. Bố cục ngang chia hai cột (mã QR bên trái, bảng chấm công bên phải); màn hình dọc xếp một cột. Danh sách chỉ hiện các dòng vừa đủ chỗ, phần dư gom vào "và N lượt chấm công khác". Bấm phím **F** để vào hoặc thoát toàn màn hình; con trỏ chuột tự ẩn sau 3 giây. Thông báo xanh hiện 6 giây (3 giây nếu có nhiều người quét liền nhau) và nằm bên phía bảng để không che mã QR.

Khác với tab "Mã QR" trong app quản lý (số 13): kiosk không cần tài khoản quản lý, chạy bằng khóa máy, và là cách nên dùng cho thiết bị đặt cố định (xem `architecture.md`).

## 3. Hành vi đáng ghi nhận cho thiết kế

- **Màn hình QR thích ứng theo bề rộng:** từ 900 điểm ảnh trở lên chia hai cột (QR rộng 380 bên trái, bảng chấm công bên phải); hẹp hơn thì xếp dọc. Bảng làm mới mỗi 3 giây; mã QR tự lấy mã mới trước khi hết hạn (cách nhau 2 đến 60 giây theo `refresh_in` của server).
- **Màn hình QR dành cho thiết bị đặt cố định** (máy tính bảng hoặc màn hình ở cửa) đăng nhập bằng tài khoản quản lý. Nếu thiết bị này bị lấy mất thì người nhặt có toàn quyền quản lý; đây là rủi ro thiết kế, xem mục 5.
- **Thông báo thành công cho nhân viên** hiện bằng hộp thoại ở màn hình Chấm công sau khi quét, kèm rung nhẹ trên thiết bị.
- **Thông báo trong app** chỉ đến khi app đang mở (hỏi mỗi 30 giây). Quản lý nhận thêm qua Telegram/webhook khi app đóng; nhân viên thì chưa (cần Firebase, chưa làm).
- **Tải dữ liệu:** các danh sách dùng chung một thành phần `Loader` (vòng xoay khi tải, lỗi kèm thử lại) và kéo xuống để làm mới.
- **Tiền** hiển thị dạng số nguyên VND; **ngày** hiển thị kèm thứ trong tuần (hàm `dayLabel`).
- **Giao diện** dùng Material 3 với màu chủ đạo chàm (indigo); chưa có chế độ tối được kiểm thử riêng.

## 4. Quy ước hiện có

| Thành phần | Quy ước trong code |
|-----------|--------------------|
| Điều hướng chính | Thanh dưới, 3 tab (NV) hoặc 5 tab (QL) |
| Hành động chính trên danh sách | Nút nổi mở rộng (*Thêm nhân viên*, *Xếp lịch*) |
| Hành động chính trên thẻ | Nút nền đặc (*Quét mã QR để chấm công*) |
| Xác nhận thao tác rủi ro | Hộp thoại có nút *Hủy* và nút hành động |
| Ngôn ngữ | Tiếng Việt, chưa tách khỏi code để đa ngôn ngữ |

## 5. Vấn đề thiết kế nhìn thấy từ code

Các điểm sau là nhận xét từ đọc code, chưa kiểm chứng với người dùng thật.

1. **Tài khoản quản lý trên thiết bị cố định.** [Có khả năng cao] Tab "Mã QR" trong app chạy dưới phiên quản lý nên mất thiết bị là mất quyền quản lý. **Đã xử lý bằng máy kiosk riêng (số 15)** dùng khóa thiết bị; vẫn nên bỏ tab này khỏi app quản lý khi triển khai thật.
2. **Khóa/mở khóa nhân viên nằm trong màn hình sửa**, không nhìn thấy trên danh sách ngoài chữ "Đã khóa" nhỏ ở dòng phụ. [Ước đoán] Người quản lý có thể bỏ sót nhân viên đã bị khóa khi nhân viên báo không đăng nhập được.
3. **Màn hình Lương của quản lý xem từng nhân viên một**, chưa có bảng tổng hợp theo kỳ cho tất cả; phần này thuộc báo cáo (mục G).
4. **Chưa có phản hồi khi không có mạng** ngoài thông báo lỗi chung; chưa có chế độ ngoại tuyến cho nhân viên.
5. **Nút nhập mã thử** trên màn hình quét chỉ có ở bản debug (`kDebugMode`); cần giữ nguyên điều kiện này khi phát hành.

## 6. Việc còn thiếu cho mục C (Trang)

- Wireframe hoặc mockup cho các màn hình ở mục 2 (có thể làm trên Figma và đặt liên kết hoặc ảnh xuất vào thư mục `ui/`).
- Bộ nguyên tắc hình ảnh: màu, cỡ chữ, khoảng cách, trạng thái nút.
- Kiểm tra khả năng tiếp cận: độ tương phản, cỡ chữ khi người dùng phóng to, vùng chạm tối thiểu.
- Thiết kế cho tính năng chưa có: thông báo đẩy (H), xuất báo cáo ra file. Màn hình cảnh báo đăng xuất, thông báo (F), báo cáo và nhật ký (G) đã có ở dạng đơn giản (số 17, 18, 21, 22), cần Trang duyệt lại.
- Kiểm thử khả dụng với vài nhân viên và một quản lý thật.
