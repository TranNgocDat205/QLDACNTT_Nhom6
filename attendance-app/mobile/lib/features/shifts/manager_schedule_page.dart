import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';
import '../attendance/attendance_edit_dialog.dart';
import 'shift_settings_page.dart';

/// Xếp lịch làm việc cho nhân viên (module D, phía quản lý), kèm tình trạng chấm công của từng ca.
/// Chạm một dòng để sửa hoặc bổ sung giờ chấm công (module E); nút đồng hồ để sửa giờ các ca.
class ManagerSchedulePage extends StatefulWidget {
  const ManagerSchedulePage({super.key});

  @override
  State<ManagerSchedulePage> createState() => _ManagerSchedulePageState();
}

class _ManagerSchedulePageState extends State<ManagerSchedulePage> {
  DateTime _date = DateTime(DateTime.now().year, DateTime.now().month, DateTime.now().day);
  int _rev = 0;

  void _move(int days) => setState(() => _date = _date.add(Duration(days: days)));

  Future<void> _pickDate() async {
    final d = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(_date.year - 1),
      lastDate: DateTime(_date.year + 2),
    );
    if (d != null) setState(() => _date = d);
  }

  Future<void> _add() async {
    final done = await showDialog<bool>(
      context: context,
      builder: (ctx) => AddScheduleDialog(startDate: _date),
    );
    if (done == true && mounted) setState(() => _rev++);
  }

  Future<void> _editAttendance(Map<String, dynamic> s, Map<String, dynamic>? a) async {
    final done = await showDialog<bool>(
      context: context,
      builder: (_) => AttendanceEditDialog(schedule: s, attendance: a),
    );
    if (done == true && mounted) {
      setState(() => _rev++);
      showMessage(context, 'Đã lưu giờ chấm công');
    }
  }

  Future<void> _shiftSettings() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ShiftSettingsPage()));
    if (mounted) setState(() => _rev++);
  }

  Future<Map<String, dynamic>> _load(String ds) async {
    final r = await Future.wait([
      Api.instance.get('/api/schedules', {'from': ds, 'to': ds}),
      Api.instance.get('/api/attendance', {'from': ds, 'to': ds}),
    ]);
    return {'schedules': r[0]['schedules'], 'attendance': r[1]['attendance']};
  }

  /// Đã vào ca mà quá giờ kết thúc ca vẫn chưa chấm công ra.
  bool _forgotOut(Map<String, dynamic> s, Map<String, dynamic>? a) {
    if (a == null || a['check_out_at'] != null) return false;
    final end = DateTime.parse('${s['work_date']} ${s['end_time']}:00');
    return DateTime.now().isAfter(end);
  }

  String _status(Map<String, dynamic>? a) {
    if (a == null) return 'Chưa chấm công';
    final parts = <String>['Vào ${hm(a['check_in_at'] as String)}'];
    parts.add(a['check_out_at'] == null ? 'chưa chấm ra' : 'Ra ${hm(a['check_out_at'] as String)}');
    final late = (a['late_minutes'] as num).toInt();
    final early = (a['early_leave_minutes'] as num).toInt();
    if (late > 0) parts.add('muộn $late phút');
    if (early > 0) parts.add('về sớm $early phút');
    if (a['edited'] == true) parts.add('đã sửa');
    return parts.join(' · ');
  }

  Future<void> _delete(int id) async {
    try {
      await Api.instance.delete('/api/schedules/$id');
      if (mounted) setState(() => _rev++);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ds = ymd(_date);
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _add,
        icon: const Icon(Icons.add),
        label: const Text('Xếp lịch'),
      ),
      body: Column(children: [
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          IconButton(onPressed: () => _move(-1), icon: const Icon(Icons.chevron_left)),
          TextButton(onPressed: _pickDate, child: Text(dayLabel(ds), style: Theme.of(context).textTheme.titleMedium)),
          IconButton(onPressed: () => _move(1), icon: const Icon(Icons.chevron_right)),
          IconButton(tooltip: 'Giờ các ca', onPressed: _shiftSettings, icon: const Icon(Icons.schedule)),
        ]),
        Expanded(
          child: Loader<Map<String, dynamic>>(
            key: ValueKey('$ds-$_rev'),
            load: () => _load(ds),
            builder: (context, data, reload) {
              final items = maps(data['schedules']);
              final att = {for (final a in maps(data['attendance'])) '${a['user_id']}-${a['shift_id']}': a};
              return RefreshIndicator(
                onRefresh: reload,
                child: items.isEmpty
                    ? ListView(children: const [Padding(padding: EdgeInsets.all(48), child: Center(child: Text('Chưa có ai được xếp lịch ngày này')))])
                    : ListView.builder(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.only(bottom: 88),
                        itemCount: items.length,
                        itemBuilder: (context, i) {
                          final s = items[i];
                          final a = att['${s['user_id']}-${s['shift_id']}'];
                          final forgot = _forgotOut(s, a);
                          final scheme = Theme.of(context).colorScheme;
                          return ListTile(
                            leading: Icon(
                              forgot
                                  ? Icons.warning_amber_rounded
                                  : a == null
                                      ? Icons.radio_button_unchecked
                                      : a['check_out_at'] == null
                                          ? Icons.login
                                          : Icons.check_circle_outline,
                              color: forgot ? scheme.error : null,
                            ),
                            title: Text('${s['full_name']}  (${s['employee_code']})'),
                            subtitle: Text(
                              '${s['shift_name']}: ${s['start_time']} - ${s['end_time']}\n'
                              '${forgot ? 'Quên chấm công ra? ' : ''}${_status(a)}',
                              style: forgot ? TextStyle(color: scheme.error) : null,
                            ),
                            isThreeLine: true,
                            onTap: () => _editAttendance(s, a),
                            trailing: IconButton(
                              tooltip: 'Xóa khỏi lịch',
                              icon: const Icon(Icons.delete_outline),
                              onPressed: () => _delete(s['id'] as int),
                            ),
                          );
                        },
                      ),
              );
            },
          ),
        ),
      ]),
    );
  }
}

class AddScheduleDialog extends StatefulWidget {
  const AddScheduleDialog({required this.startDate});
  final DateTime startDate;

  @override
  State<AddScheduleDialog> createState() => _AddScheduleDialogState();
}

class _AddScheduleDialogState extends State<AddScheduleDialog> {
  List<Map<String, dynamic>> _employees = [];
  List<Map<String, dynamic>> _shifts = [];
  int? _userId;
  int? _shiftId;
  int _days = 1;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    try {
      final r = await Future.wait([Api.instance.get('/api/employees'), Api.instance.get('/api/shifts')]);
      if (!mounted) return;
      setState(() {
        _employees = maps(r[0]['employees']).where((e) => e['active'] == true).toList();
        _shifts = maps(r[1]['shifts']);
        _userId = _employees.isEmpty ? null : _employees.first['id'] as int;
        _shiftId = _shifts.isEmpty ? null : _shifts.first['id'] as int;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _loading = false;
        });
      }
    }
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _error = null;
    });
    final dates = [for (var i = 0; i < _days; i++) ymd(widget.startDate.add(Duration(days: i)))];
    try {
      await Api.instance.post('/api/schedules', {'user_id': _userId, 'shift_id': _shiftId, 'work_dates': dates});
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _saving = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('Xếp lịch từ ${dayLabel(ymd(widget.startDate))}'),
      content: _loading
          ? const SizedBox(height: 80, child: Center(child: CircularProgressIndicator()))
          : SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                DropdownButtonFormField<int>(
                  value: _userId,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Nhân viên', border: OutlineInputBorder()),
                  items: [
                    for (final e in _employees)
                      DropdownMenuItem<int>(value: e['id'] as int, child: Text('${e['employee_code']} - ${e['full_name']}')),
                  ],
                  onChanged: (v) => setState(() => _userId = v),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<int>(
                  value: _shiftId,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Ca', border: OutlineInputBorder()),
                  items: [
                    for (final s in _shifts)
                      DropdownMenuItem<int>(value: s['id'] as int, child: Text('${s['name']} (${s['start_time']}-${s['end_time']})')),
                  ],
                  onChanged: (v) => setState(() => _shiftId = v),
                ),
                const SizedBox(height: 12),
                Row(children: [
                  const Expanded(child: Text('Số ngày liên tiếp')),
                  IconButton(onPressed: _days > 1 ? () => setState(() => _days--) : null, icon: const Icon(Icons.remove)),
                  Text('$_days'),
                  IconButton(onPressed: _days < 31 ? () => setState(() => _days++) : null, icon: const Icon(Icons.add)),
                ]),
                if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ]),
            ),
      actions: [
        TextButton(onPressed: _saving ? null : () => Navigator.pop(context, false), child: const Text('Hủy')),
        FilledButton(
          onPressed: (_saving || _userId == null || _shiftId == null) ? null : _save,
          child: const Text('Lưu'),
        ),
      ],
    );
  }
}
