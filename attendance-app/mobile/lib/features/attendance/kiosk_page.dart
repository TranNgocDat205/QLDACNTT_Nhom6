import 'dart:async';

import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Mở trên tablet/màn hình đặt ở cửa bằng tài khoản quản lý.
/// Một bên là mã QR tự đổi, một bên là bảng những người vừa chấm công thành công (làm mới mỗi 3 giây).
class KioskPage extends StatefulWidget {
  const KioskPage({super.key});

  @override
  State<KioskPage> createState() => _KioskPageState();
}

class _KioskPageState extends State<KioskPage> {
  Timer? _qrTimer;
  Timer? _liveTimer;
  String? _token;
  List<Map<String, dynamic>> _shifts = [];
  String? _error;
  bool _first = true;
  Map<String, dynamic>? _live;
  String? _liveError;
  bool _liveBusy = false;

  @override
  void initState() {
    super.initState();
    _tickQr();
    _tickLive();
    _liveTimer = Timer.periodic(const Duration(seconds: 3), (_) => _tickLive());
  }

  @override
  void dispose() {
    _qrTimer?.cancel();
    _liveTimer?.cancel();
    super.dispose();
  }

  Future<void> _tickQr() async {
    var wait = 5;
    try {
      final r = await Api.instance.get('/api/qr/current');
      if (!mounted) return;
      setState(() {
        _token = r['token'] as String?;
        _shifts = maps(r['active_shifts']);
        _error = null;
        _first = false;
      });
      wait = (r['refresh_in'] as num).toInt() + 1;
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _first = false;
      });
    }
    if (!mounted) return;
    _qrTimer = Timer(Duration(seconds: wait.clamp(2, 60).toInt()), _tickQr);
  }

  Future<void> _tickLive() async {
    if (_liveBusy) return;
    _liveBusy = true;
    try {
      final r = await Api.instance.get('/api/attendance/live');
      if (!mounted) return;
      setState(() {
        _live = r;
        _liveError = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _liveError = e.message);
    } finally {
      _liveBusy = false;
    }
  }

  Widget _qrPanel(ThemeData theme) {
    return Column(mainAxisSize: MainAxisSize.min, children: [
      if (_error != null)
        Text(_error!, style: TextStyle(color: theme.colorScheme.error), textAlign: TextAlign.center)
      else if (_token == null)
        Text('Hiện không có ca nào đang mở chấm công', style: theme.textTheme.titleMedium, textAlign: TextAlign.center)
      else ...[
        Text('Quét mã để chấm công', style: theme.textTheme.headlineSmall),
        const SizedBox(height: 16),
        Container(
          color: Colors.white,
          padding: const EdgeInsets.all(12),
          child: QrImageView(data: _token!, size: 280, backgroundColor: Colors.white),
        ),
        const SizedBox(height: 16),
        Text('Mã tự đổi sau vài chục giây, không chụp ảnh gửi người khác.', style: theme.textTheme.bodySmall),
      ],
      const SizedBox(height: 16),
      for (final s in _shifts) Text('${s['name']}: ${s['start_time']} - ${s['end_time']}'),
    ]);
  }

  DataRow _row(Map<String, dynamic> r, DateTime now, ThemeData theme) {
    final lastIso = (r['check_out_at'] ?? r['check_in_at']) as String;
    // Lượt chấm công trong 30 giây gần nhất được tô nổi để dễ thấy.
    final fresh = now.difference(DateTime.parse(lastIso).toLocal()).inSeconds < 30;
    final notes = <String>[
      if ((r['late_minutes'] as int) > 0) 'Muộn ${r['late_minutes']} phút',
      if (r['check_out_at'] != null && (r['early_leave_minutes'] as int) > 0) 'Về sớm ${r['early_leave_minutes']} phút',
    ];
    return DataRow(
      color: fresh ? WidgetStatePropertyAll(theme.colorScheme.primaryContainer) : null,
      cells: [
        DataCell(Text(hm(lastIso))),
        DataCell(Text('${r['employee_code']}')),
        DataCell(Text('${r['full_name']}')),
        DataCell(Text('${r['shift_name']}')),
        DataCell(Text(hm(r['check_in_at'] as String))),
        DataCell(Text(r['check_out_at'] == null ? '—' : hm(r['check_out_at'] as String))),
        DataCell(Text(notes.join(', '))),
      ],
    );
  }

  Widget _liveContent(ThemeData theme) {
    final live = _live;
    if (live == null) {
      return Padding(padding: const EdgeInsets.all(24), child: Center(child: Text(_liveError ?? 'Đang tải...')));
    }
    final records = maps(live['records']);
    final now = DateTime.now();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Chấm công hôm nay', style: theme.textTheme.titleLarge),
      const SizedBox(height: 4),
      Text('Đã vào ${live['checked_in']}/${live['scheduled']} ca  •  Đã ra ${live['checked_out']}'),
      if (_liveError != null) Text(_liveError!, style: TextStyle(color: theme.colorScheme.error)),
      const SizedBox(height: 12),
      if (records.isEmpty)
        const Padding(padding: EdgeInsets.all(24), child: Center(child: Text('Chưa có ai chấm công')))
      else
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: DataTable(
            columns: const [
              DataColumn(label: Text('Giờ')),
              DataColumn(label: Text('Mã NV')),
              DataColumn(label: Text('Họ tên')),
              DataColumn(label: Text('Ca')),
              DataColumn(label: Text('Vào')),
              DataColumn(label: Text('Ra')),
              DataColumn(label: Text('Ghi chú')),
            ],
            rows: [for (final r in records) _row(r, now, theme)],
          ),
        ),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    if (_first) return const Center(child: CircularProgressIndicator());
    final theme = Theme.of(context);
    return LayoutBuilder(builder: (context, c) {
      if (c.maxWidth >= 900) {
        return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(
            width: 380,
            child: Center(child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: _qrPanel(theme))),
          ),
          const VerticalDivider(width: 1),
          Expanded(child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: _liveContent(theme))),
        ]);
      }
      return ListView(padding: const EdgeInsets.all(16), children: [
        Center(child: _qrPanel(theme)),
        const SizedBox(height: 24),
        _liveContent(theme),
      ]);
    });
  }
}
