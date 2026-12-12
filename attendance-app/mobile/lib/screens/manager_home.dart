import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../api.dart';
import '../util.dart';
import 'account_menu.dart';
import 'salary_view.dart';

class ManagerHome extends StatefulWidget {
  const ManagerHome({super.key});

  @override
  State<ManagerHome> createState() => _ManagerHomeState();
}

class _ManagerHomeState extends State<ManagerHome> {
  int _index = 0;
  static const _titles = ['Nhân viên', 'Lịch làm việc', 'Màn hình chấm công', 'Lương'];

  @override
  Widget build(BuildContext context) {
    final Widget page = switch (_index) {
      0 => const _EmployeesPage(key: ValueKey('employees')),
      1 => const _SchedulePage(key: ValueKey('schedule')),
      2 => const _KioskPage(key: ValueKey('kiosk')),
      _ => const SalaryView(key: ValueKey('salary'), manager: true),
    };
    return Scaffold(
      appBar: AppBar(title: Text(_titles[_index]), actions: const [AccountMenu()]),
      body: page,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.people), label: 'Nhân viên'),
          NavigationDestination(icon: Icon(Icons.calendar_month), label: 'Lịch'),
          NavigationDestination(icon: Icon(Icons.qr_code_2), label: 'Mã QR'),
          NavigationDestination(icon: Icon(Icons.payments), label: 'Lương'),
        ],
      ),
    );
  }
}

List<Map<String, dynamic>> _maps(Object? list) =>
    (list as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();

/// Hiện mã nhân viên + mật khẩu cấp. Mật khẩu chỉ trả về một lần nên phải sao chép/ghi lại ngay.
Future<void> _showCredentials(BuildContext context, String code, String password) {
  return showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) => AlertDialog(
      title: const Text('Thông tin đăng nhập'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Tên đăng nhập'),
        SelectableText(code, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
        const SizedBox(height: 12),
        const Text('Mật khẩu tạm'),
        SelectableText(password, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
        const SizedBox(height: 12),
        Text(
          'Mật khẩu chỉ hiển thị một lần. Nhân viên sẽ phải đổi mật khẩu ở lần đăng nhập đầu tiên.',
          style: TextStyle(color: Theme.of(ctx).colorScheme.error),
        ),
      ]),
      actions: [
        TextButton(
          onPressed: () => Clipboard.setData(ClipboardData(text: 'Tên đăng nhập: $code\nMật khẩu: $password')),
          child: const Text('Sao chép'),
        ),
        FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đã ghi lại')),
      ],
    ),
  );
}

// ───────────────────────────── Nhân viên ─────────────────────────────

class _EmployeesPage extends StatefulWidget {
  const _EmployeesPage({super.key});

  @override
  State<_EmployeesPage> createState() => _EmployeesPageState();
}

class _EmployeesPageState extends State<_EmployeesPage> {
  int _rev = 0;

  Future<void> _create() async {
    final name = TextEditingController();
    final rate = TextEditingController();
    final code = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Thêm nhân viên'),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: name, decoration: const InputDecoration(labelText: 'Họ tên', border: OutlineInputBorder())),
            const SizedBox(height: 12),
            TextField(
              controller: rate,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Lương theo giờ (VND/giờ)', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: code,
              textCapitalization: TextCapitalization.characters,
              decoration: const InputDecoration(
                labelText: 'Mã nhân viên (để trống = tự cấp)',
                hintText: 'NV23806001',
                border: OutlineInputBorder(),
              ),
            ),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Tạo')),
        ],
      ),
    );
    final body = <String, dynamic>{
      'full_name': name.text.trim(),
      'hourly_rate': int.tryParse(rate.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0,
      if (code.text.trim().isNotEmpty) 'employee_code': code.text.trim(),
    };
    if (ok != true || !mounted) return;
    try {
      final r = await Api.instance.post('/api/employees', body);
      if (!mounted) return;
      setState(() => _rev++);
      final e = r['employee'] as Map;
      await _showCredentials(context, e['employee_code'] as String, r['initial_password'] as String);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  Future<void> _edit(Map<String, dynamic> emp) async {
    final name = TextEditingController(text: emp['full_name'] as String);
    final rate = TextEditingController(text: (emp['hourly_rate'] as int).toString());
    var active = emp['active'] as bool;
    final action = await showDialog<String>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(emp['employee_code'] as String),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextField(controller: name, decoration: const InputDecoration(labelText: 'Họ tên', border: OutlineInputBorder())),
              const SizedBox(height: 12),
              TextField(
                controller: rate,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Lương theo giờ (VND/giờ)',
                  helperText: 'Áp dụng khi tính lương các lần chấm công ra sau này',
                  border: OutlineInputBorder(),
                ),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Đang hoạt động'),
                value: active,
                onChanged: (v) => setLocal(() => active = v),
              ),
              OutlinedButton(onPressed: () => Navigator.pop(ctx, 'reset'), child: const Text('Cấp lại mật khẩu')),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
            FilledButton(onPressed: () => Navigator.pop(ctx, 'save'), child: const Text('Lưu')),
          ],
        ),
      ),
    );
    final newName = name.text.trim();
    final newRate = int.tryParse(rate.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
    if (action == null || !mounted) return;
    try {
      if (action == 'save') {
        await Api.instance.patch('/api/employees/${emp['id']}', {
          'full_name': newName,
          'hourly_rate': newRate,
          'active': active,
        });
        if (mounted) setState(() => _rev++);
      } else if (action == 'reset') {
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Cấp lại mật khẩu?'),
            content: const Text('Nhân viên sẽ bị đăng xuất khỏi mọi thiết bị và phải đổi mật khẩu khi đăng nhập lại.'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Cấp lại')),
            ],
          ),
        );
        if (sure != true || !mounted) return;
        final r = await Api.instance.post('/api/employees/${emp['id']}/reset-password');
        if (mounted) await _showCredentials(context, emp['employee_code'] as String, r['initial_password'] as String);
      }
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _create,
        icon: const Icon(Icons.person_add),
        label: const Text('Thêm nhân viên'),
      ),
      body: Loader<Map<String, dynamic>>(
        key: ValueKey(_rev),
        load: () => Api.instance.get('/api/employees'),
        builder: (context, data, reload) {
          final list = _maps(data['employees']);
          return RefreshIndicator(
            onRefresh: reload,
            child: list.isEmpty
                ? ListView(children: const [Padding(padding: EdgeInsets.all(48), child: Center(child: Text('Chưa có nhân viên nào')))])
                : ListView.builder(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.only(bottom: 88),
                    itemCount: list.length,
                    itemBuilder: (context, i) {
                      final e = list[i];
                      final active = e['active'] as bool;
                      return ListTile(
                        leading: CircleAvatar(child: Icon(active ? Icons.person : Icons.person_off)),
                        title: Text('${e['full_name']}'),
                        subtitle: Text('${e['employee_code']}  •  ${fmtVnd(e['hourly_rate'] as int)}/giờ${active ? '' : '  •  Đã khóa'}'),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => _edit(e),
                      );
                    },
                  ),
          );
        },
      ),
    );
  }
}

// ───────────────────────────── Lịch làm việc ─────────────────────────────

class _SchedulePage extends StatefulWidget {
  const _SchedulePage({super.key});

  @override
  State<_SchedulePage> createState() => _SchedulePageState();
}

class _SchedulePageState extends State<_SchedulePage> {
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
      builder: (ctx) => _AddScheduleDialog(startDate: _date),
    );
    if (done == true && mounted) setState(() => _rev++);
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
        ]),
        Expanded(
          child: Loader<Map<String, dynamic>>(
            key: ValueKey('$ds-$_rev'),
            load: () => Api.instance.get('/api/schedules', {'from': ds, 'to': ds}),
            builder: (context, data, reload) {
              final items = _maps(data['schedules']);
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
                          return ListTile(
                            title: Text('${s['full_name']}  (${s['employee_code']})'),
                            subtitle: Text('${s['shift_name']}: ${s['start_time']} - ${s['end_time']}'),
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

class _AddScheduleDialog extends StatefulWidget {
  const _AddScheduleDialog({required this.startDate});
  final DateTime startDate;

  @override
  State<_AddScheduleDialog> createState() => _AddScheduleDialogState();
}

class _AddScheduleDialogState extends State<_AddScheduleDialog> {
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
        _employees = _maps(r[0]['employees']).where((e) => e['active'] == true).toList();
        _shifts = _maps(r[1]['shifts']);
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

// ───────────────────────────── Màn hình QR ─────────────────────────────

/// Mở trên tablet/màn hình đặt ở cửa bằng tài khoản quản lý.
/// Một bên là mã QR tự đổi, một bên là bảng những người vừa chấm công thành công (làm mới mỗi 3 giây).
class _KioskPage extends StatefulWidget {
  const _KioskPage({super.key});

  @override
  State<_KioskPage> createState() => _KioskPageState();
}

class _KioskPageState extends State<_KioskPage> {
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
        _shifts = _maps(r['active_shifts']);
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
    final records = _maps(live['records']);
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
