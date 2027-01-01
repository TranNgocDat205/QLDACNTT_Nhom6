# App di động (Flutter)

```
lib/
  main.dart              khởi động, chọn màn hình theo trạng thái đăng nhập và vai trò
  core/                  api.dart (gọi backend, lưu token), util.dart (định dạng, Loader dùng chung)
  features/
    auth/                đăng nhập, đổi mật khẩu, menu tài khoản
    home/                khung điều hướng của nhân viên và của quản lý
    accounts/            quản lý nhân viên (quản lý)
    shifts/              lịch làm việc, giờ các ca (nhân viên xem, quản lý xếp)
    attendance/          quét QR (nhân viên), màn hình QR, tài khoản máy kiosk, sửa/bổ sung chấm công (quản lý)
    monitoring/          chuông và trang thông báo (quản lý và nhân viên), trang Kênh thông báo (quản lý)
    reports/             báo cáo tổng hợp và nhật ký thao tác (quản lý)
    payroll/             xem và sửa lương
```

Thêm màn hình mới: tạo thư mục trong `features/`, rồi thêm tab vào `features/home/manager_home.dart` hoặc `employee_home.dart`.

## Chạy

```powershell
flutter pub get
flutter run
```

Thư mục `android/` đã được tạo sẵn và đủ file Gradle. Nếu máy thiếu Android SDK 34 hoặc báo lỗi Gradle, mở Android Studio > SDK Manager cài lại. Trên Windows cần bật Developer Mode để cài thư viện.

Thư mục `test/` hiện trống: chưa có test cho app.
