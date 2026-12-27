import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Báo cáo tổng hợp theo tháng (module G): toàn công ty, từng nhân viên, từng ngày.
class ReportSummaryView extends StatefulWidget {
  const ReportSummaryView({super.key});

  @override
  State<ReportSummaryView> createState() => _ReportSummaryViewState();
}

class _ReportSummaryViewState extends State<ReportSummaryView> {
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);

  void _shiftMonth(int delta) => setState(() => _month = DateTime(_month.year, _month.month + delta));

  Future<Map<String, dynamic>> _load() async {
    final q = {'from': monthStart(_month), 'to': monthEnd(_month)};
    final r = await Future.wait([
      Api.instance.get('/api/reports/summary', q),
      Api.instance.get('/api/reports/daily', q),
    ]);
    return {'summary': r[0], 'daily': r[1]};
  }

  static int _n(Object? v) => v == null ? 0 : (v as num).toInt();
  static String _hours(Object? minutes) {
    final m = _n(minutes);
    return '${m ~/ 60} giờ ${two(m % 60)} phút';
  }

  static String _rate(Object? v) => v == null ? '-' : '$v%';

  Widget _header(BuildContext context, String text) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 8),
        child: Text(text, style: Theme.of(context).textTheme.titleMedium),
      );

  Widget _stat(BuildContext context, String label, String value, {bool warn = false}) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      width: 160,
      child: Card(
        color: warn ? scheme.errorContainer : null,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(value, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 4),
            Text(label),
          ]),
        ),
      ),
    );
  }

  Widget _line(String label, String value) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [Expanded(child: Text(label)), Text(value)]),
      );

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
        IconButton(onPressed: () => _shiftMonth(-1), icon: const Icon(Icons.chevron_left)),
        Text(monthLabel(_month), style: Theme.of(context).textTheme.titleMedium),
        IconButton(onPressed: () => _shiftMonth(1), icon: const Icon(Icons.chevron_right)),
      ]),
      Expanded(
        child: Loader<Map<String, dynamic>>(
          key: ValueKey(monthStart(_month)),
          load: _load,
          builder: (context, data, reload) {
            final summary = data['summary'] as Map<String, dynamic>;
            final t = Map<String, dynamic>.from(summary['totals'] as Map);
            final employees = maps(summary['employees']);
            final days = maps((data['daily'] as Map<String, dynamic>)['days'])
                .where((d) => _n(d['scheduled']) > 0 || _n(d['attended']) > 0)
                .toList();
            return RefreshIndicator(
              onRefresh: reload,
              child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
                _header(context, 'Toàn công ty'),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Wrap(spacing: 4, runSpacing: 4, children: [
                    _stat(context, 'Nhân viên', '${_n(t['employees'])}'),
                    _stat(context, 'Ca đã xếp', '${_n(t['scheduled'])}'),
                    _stat(context, 'Ca đã chấm công', '${_n(t['attended'])}'),
                    _stat(context, 'Tỉ lệ chuyên cần', _rate(t['attendance_rate'])),
                    _stat(context, 'Ca vắng', '${_n(t['absent'])}', warn: _n(t['absent']) > 0),
                    _stat(context, 'Lần đi muộn', '${_n(t['late_count'])}', warn: _n(t['late_count']) > 0),
                    _stat(context, 'Lần về sớm', '${_n(t['early_count'])}'),
                    _stat(context, 'Quên chấm công ra', '${_n(t['forgot_checkout'])}', warn: _n(t['forgot_checkout']) > 0),
                    _stat(context, 'Đăng xuất trong giờ', '${_n(t['logout_during_work'])}',
                        warn: _n(t['logout_during_work']) > 0),
                    _stat(context, 'Lần sửa chấm công', '${_n(t['manual_edits'])}'),
                    _stat(context, 'Tổng giờ làm', _hours(t['worked_minutes'])),
                    _stat(context, 'Tổng lương', fmtVnd(_n(t['salary']))),
                  ]),
                ),
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: Text(
                    'Tỉ lệ chuyên cần = ca đã chấm công / (ca đã chấm công + ca vắng); ca chưa tới giờ kết thúc không tính là vắng.',
                    style: TextStyle(fontSize: 12),
                  ),
                ),
                _header(context, 'Theo nhân viên'),
                if (employees.isEmpty)
                  const Padding(padding: EdgeInsets.all(24), child: Center(child: Text('Chưa có nhân viên nào'))),
                for (final e in employees)
                  ExpansionTile(
                    title: Text('${e['full_name']} (${e['employee_code']})${e['active'] == true ? '' : ' - đã khóa'}'),
                    subtitle: Text(
                      'Đi làm ${_n(e['attended'])}/${_n(e['scheduled'])} ca · chuyên cần ${_rate(e['attendance_rate'])} · '
                      '${fmtVnd(_n(e['salary']))}',
                    ),
                    childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                    children: [
                      _line('Ca vắng', '${_n(e['absent'])}'),
                      _line('Ca chưa tới', '${_n(e['upcoming'])}'),
                      _line('Đi muộn', '${_n(e['late_count'])} lần, ${_n(e['late_minutes'])} phút'),
                      _line('Về sớm', '${_n(e['early_count'])} lần, ${_n(e['early_minutes'])} phút'),
                      _line('Quên chấm công ra', '${_n(e['forgot_checkout'])}'),
                      _line('Đăng xuất trong giờ làm', '${_n(e['logout_during_work'])}'),
                      _line('Quản lý sửa chấm công', '${_n(e['manual_edits'])} lần'),
                      _line('Giờ làm trong khung ca', _hours(e['worked_minutes'])),
                      _line('Lương', fmtVnd(_n(e['salary']))),
                    ],
                  ),
                _header(context, 'Theo ngày'),
                if (days.isEmpty)
                  const Padding(padding: EdgeInsets.all(24), child: Center(child: Text('Tháng này chưa có lịch làm việc'))),
                for (final d in days)
                  ListTile(
                    title: Text(dayLabel(d['date'] as String)),
                    subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      const SizedBox(height: 4),
                      LinearProgressIndicator(
                        value: d['attendance_rate'] == null ? 0.0 : (d['attendance_rate'] as num) / 100,
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Chấm công ${_n(d['attended'])}/${_n(d['scheduled'])} · vắng ${_n(d['absent'])} · '
                        'muộn ${_n(d['late_count'])} · quên chấm ra ${_n(d['forgot_checkout'])}'
                        '${_n(d['upcoming']) > 0 ? ' · chưa tới ${_n(d['upcoming'])}' : ''}',
                      ),
                    ]),
                  ),
                const SizedBox(height: 24),
              ]),
            );
          },
        ),
      ),
    ]);
  }
}
