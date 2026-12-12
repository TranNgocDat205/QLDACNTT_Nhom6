import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../util.dart';
import 'account_menu.dart';
import 'salary_view.dart';
import 'scan_screen.dart';

class EmployeeHome extends StatefulWidget {
  const EmployeeHome({super.key});

  @override
  State<EmployeeHome> createState() => _EmployeeHomeState();
}

class _EmployeeHomeState extends State<EmployeeHome> {
  int _index = 0;
  static const _titles = ['Lịch làm việc', 'Chấm công', 'Lương'];

  @override
  Widget build(BuildContext context) {
    // Dựng lại tab mỗi lần chuyển để dữ liệu luôn mới (vd. lương vừa tạo sau khi chấm công).
    final Widget page = switch (_index) {
      0 => const _SchedulePage(key: ValueKey('schedule')),
      1 => const _AttendancePage(key: ValueKey('attendance')),
      _ => const SalaryView(key: ValueKey('salary'), manager: false),
    };
    return Scaffold(
      appBar: AppBar(title: Text(_titles[_index]), actions: const [AccountMenu()]),
      body: page,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.calendar_month), label: 'Lịch'),
          NavigationDestination(icon: Icon(Icons.qr_code_scanner), label: 'Chấm công'),
          NavigationDestination(icon: Icon(Icons.payments), label: 'Lương'),
        ],
      ),
    );
  }
}

class _SchedulePage extends StatelessWidget {
  const _SchedulePage({super.key});

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final from = DateTime(now.year, now.month, now.day);
    return Loader<Map<String, dynamic>>(
      load: () => Api.instance.get('/api/schedules', {'from': ymd(from), 'to': ymd(from.add(const Duration(days: 30)))}),
      builder: (context, data, reload) {
        final items = (data['schedules'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        return RefreshIndicator(
          onRefresh: reload,
          child: items.isEmpty
              ? ListView(children: const [
                  Padding(padding: EdgeInsets.all(48), child: Center(child: Text('30 ngày tới bạn chưa có lịch làm việc'))),
                ])
              : ListView.builder(
                  physics: const AlwaysScrollableScrollPhysics(),
                  itemCount: items.length,
                  itemBuilder: (context, i) {
                    final s = items[i];
                    final isToday = s['work_date'] == ymd(from);
                    return ListTile(
                      leading: Icon(Icons.event, color: isToday ? Theme.of(context).colorScheme.primary : null),
                      title: Text('${dayLabel(s['work_date'] as String)}${isToday ? '  (hôm nay)' : ''}'),
                      subtitle: Text('${s['shift_name']}: ${s['start_time']} - ${s['end_time']}'),
                    );
                  },
                ),
        );
      },
    );
  }
}

class _AttendancePage extends StatefulWidget {
  const _AttendancePage({super.key});

  @override
  State<_AttendancePage> createState() => _AttendancePageState();
}

class _AttendancePageState extends State<_AttendancePage> {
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
