import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../core/api.dart';

/// Quét mã QR trên màn hình kiosk. Trả về kết quả chấm công (Map) khi thành công.
/// Khi không mở được camera, màn hình hiện lý do (thiếu quyền, lỗi thiết bị) thay vì để khung đen.
class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key});

  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  final MobileScannerController _controller = MobileScannerController(formats: const [BarcodeFormat.qrCode]);
  bool _handling = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<Position?> _position() async {
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return null;
      return await Geolocator.getCurrentPosition(
        desiredAccuracy: LocationAccuracy.high,
        timeLimit: const Duration(seconds: 8),
      );
    } catch (_) {
      return null; // server sẽ yêu cầu định vị nếu cơ sở bật giới hạn khu vực
    }
  }

  Future<void> _submit(String token) async {
    if (_handling) return;
    _handling = true;
    try {
      final pos = await _position();
      final res = await Api.instance.post('/api/attendance/scan', {
        'token': token,
        if (pos != null) 'latitude': pos.latitude,
        if (pos != null) 'longitude': pos.longitude,
      });
      if (mounted) Navigator.of(context).pop(res);
      return;
    } on ApiException catch (e) {
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Chưa chấm công được'),
          content: Text(e.message),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng'))],
        ),
      );
    }
    _handling = false;
  }

  void _onDetect(BarcodeCapture capture) {
    for (final b in capture.barcodes) {
      final raw = b.rawValue;
      if (raw != null && raw.startsWith('ATT1.')) {
        _submit(raw);
        return;
      }
    }
  }

  Future<void> _retry() async {
    try {
      await _controller.stop();
    } catch (_) {}
    try {
      await _controller.start();
    } catch (_) {
      // lỗi (nếu còn) sẽ hiện lại trên màn hình
    }
  }

  Future<void> _manualEntry() async {
    final ctl = TextEditingController();
    final token = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Nhập mã (chỉ để thử nghiệm)'),
        content: TextField(controller: ctl, decoration: const InputDecoration(hintText: 'ATT1.xxxx.yyyy')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctl.text.trim()), child: const Text('Gửi')),
        ],
      ),
    );
    if (token != null && token.isNotEmpty) await _submit(token);
  }

  /// Hiện trong lúc camera đang khởi động. Nếu chữ này biến mất mà khung vẫn đen
  /// thì camera đã chạy nhưng hình không vẽ ra được (lỗi hiển thị, không phải lỗi quyền).
  Widget _placeholder(BuildContext context) {
    return const ColoredBox(
      color: Colors.black,
      child: Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          CircularProgressIndicator(color: Colors.white),
          SizedBox(height: 16),
          Text('Đang mở camera...', style: TextStyle(color: Colors.white, fontSize: 16)),
        ]),
      ),
    );
  }

  Widget _error(BuildContext context, MobileScannerException error) {
    final denied = error.errorCode == MobileScannerErrorCode.permissionDenied;
    return ColoredBox(
      color: Colors.black,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(denied ? Icons.no_photography : Icons.error_outline, color: Colors.white, size: 56),
            const SizedBox(height: 16),
            Text(
              denied
                  ? 'Ứng dụng chưa được phép dùng camera.\n'
                      'Vào Cài đặt > Ứng dụng > attendance_app > Quyền > Máy ảnh, chọn Cho phép, rồi bấm Thử lại.'
                  : 'Không mở được camera.',
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white, fontSize: 16),
            ),
            const SizedBox(height: 12),
            SelectableText(
              'Chi tiết lỗi: $error',
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white70, fontSize: 12),
            ),
            const SizedBox(height: 16),
            FilledButton(onPressed: _retry, child: const Text('Thử lại')),
          ]),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Quét mã chấm công'),
        actions: [
          if (kDebugMode) IconButton(onPressed: _manualEntry, icon: const Icon(Icons.keyboard)),
        ],
      ),
      body: Stack(children: [
        MobileScanner(controller: _controller, onDetect: _onDetect),
        // Lớp phủ theo trạng thái camera: dùng chung được cho mọi phiên bản mobile_scanner từ 5.x
        ValueListenableBuilder<MobileScannerState>(
          valueListenable: _controller,
          builder: (context, state, _) {
            final error = state.error;
            if (error != null) return _error(context, error);
            if (!state.isInitialized) return _placeholder(context);
            return const Align(
              alignment: Alignment.bottomCenter,
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text(
                  'Hướng camera vào mã QR trên màn hình chấm công',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.white, backgroundColor: Colors.black54, fontSize: 16),
                ),
              ),
            );
          },
        ),
      ]),
    );
  }
}
