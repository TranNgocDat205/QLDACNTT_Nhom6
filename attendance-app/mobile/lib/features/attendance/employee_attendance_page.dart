import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api.dart';
import '../../core/util.dart';
import 'scan_screen.dart';

/// Tab chấm công của nhân viên: ca hôm nay, nút quét QR, lịch sử 14 ngày (module E).
class EmployeeAttendancePage extends StatefulWidget {
  const EmployeeAttendancePage({super.key});

  @override
  State<EmployeeAttendancePage> createState() => _EmployeeAttendancePageState();
}

class _EmployeeAttendancePageState extends State<EmployeeAttendancePage> {
  int _rev = 0;

  Future<List<Map<String, dynamic>>> _load() {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    return Future.wait([
      Api.instance.get('/api/schedules', {'from': ymd(today), 'to': ymd(today)}),
      Api.instance.get('/api/attendance', {'from': ymd(today.subtract(const Duration(days: 14))), 'to': ymd(today)}),
    ]);
  }

  Future<void> _scan() async {
    final res = await Navigator.of(context).push<Map<String, dynamic>>(
      MaterialPageRoute(builder: (_) => const ScanScreen()),
    );
    if (res == null || !mounted) return;
    final checkIn = res['action'] == 'check_in';
    final shift = (res['shift'] as Map)['name'];
    final extra = checkIn
        ? ((res['late_minutes'] as int) > 0 ? '\nĐi muộn ${res['late_minutes']} phút' : '')
        : ((res['early_leave_minutes'] as int) > 0 ? '\nVề sớm ${res['early_leave_minutes']} phút' : '');
    final name = (res['employee'] as Map?)?['full_name'] ?? '';
    HapticFeedback.mediumImpact();
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.check_circle, color: Colors.green, size: 48),
        title: Text(checkIn ? 'Chấm công vào thành công' : 'Chấm công ra thành công'),
        content: Text('$name\n$shift - ${hm(res['at'] as String)}$extra', textAlign: TextAlign.center),
        actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng'))],
      ),
    );
    if (mounted) setState(() => _rev++);
  }

  @override
  Widget build(BuildContext context) {
    return Loader<List<Map<String, dynamic>>>(
      key: ValueKey(_rev),
      load: _load,
      builder: (context, data, reload) {
        final todays = (data[0]['schedules'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        final records = (data[1]['attendance'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList().reversed.toList();
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('Hôm nay', style: Theme.of(context).textTheme.titleMedium),
                    const SizedBox(height: 8),
                    if (todays.isEmpty)
                      const Text('Bạn không có ca làm việc hôm nay')
                    else
                      for (final s in todays) Text('${s['shift_name']}: ${s['start_time']} - ${s['end_time']}'),
                    const SizedBox(height: 16),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: _scan,
                        icon: const Icon(Icons.qr_code_scanner),
                        label: const Text('Quét mã QR để chấm công'),
                      ),
                    ),
                  ]),
                ),
              ),
              const SizedBox(height: 16),
              Text('14 ngày gần nhất', style: Theme.of(context).textTheme.titleMedium),
              if (records.isEmpty)
                const Padding(padding: EdgeInsets.all(24), child: Center(child: Text('Chưa có lần chấm công nào')))
              else
                for (final r in records)
                  ListTile(
                    title: Text('${dayLabel(r['work_date'] as String)} - ${r['shift_name']}'),
                    subtitle: Text(
                      'Vào ${hm(r['check_in_at'] as String?)}  •  Ra ${r['check_out_at'] == null ? 'chưa chấm' : hm(r['check_out_at'] as String?)}'
                      '${(r['late_minutes'] as int) > 0 ? '  •  Muộn ${r['late_minutes']} phút' : ''}',
                    ),
                  ),
            ],
          ),
        );
      },
    );
  }
}
