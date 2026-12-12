import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../api.dart';

/// Quét mã QR trên màn hình chung. Trả về kết quả chấm công (Map) khi thành công.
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
        const Align(
          alignment: Alignment.bottomCenter,
          child: Padding(
            padding: EdgeInsets.all(24),
            child: Text(
              'Hướng camera vào mã QR trên màn hình chấm công',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white, backgroundColor: Colors.black54, fontSize: 16),
            ),
          ),
        ),
      ]),
    );
  }
}
