import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Xem lương theo ngày. `manager = true`: chọn nhân viên và sửa được từng ngày.
class SalaryView extends StatefulWidget {
  const SalaryView({super.key, required this.manager});
  final bool manager;

  @override
  State<SalaryView> createState() => _SalaryViewState();
}

class _SalaryViewState extends State<SalaryView> {
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);
  List<Map<String, dynamic>> _employees = [];
  int? _userId;
  int _rev = 0;
  String? _employeesError;

  @override
  void initState() {
    super.initState();
    if (widget.manager) _loadEmployees();
  }

  Future<void> _loadEmployees() async {
    try {
      final r = await Api.instance.get('/api/employees');
      if (!mounted) return;
      final list = (r['employees'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      setState(() {
        _employees = list;
        _userId = list.isEmpty ? null : list.first['id'] as int;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _employeesError = e.message);
    }
  }

  void _shiftMonth(int delta) => setState(() => _month = DateTime(_month.year, _month.month + delta));

  Future<Map<String, dynamic>> _load() => Api.instance.get('/api/salary', {
        'from': monthStart(_month),
        'to': monthEnd(_month),
        if (widget.manager && _userId != null) 'user_id': '$_userId',
      });

  Future<void> _edit(String date, int amount, String note) async {
    final amountCtl = TextEditingController(text: amount == 0 ? '' : amount.toString());
    final noteCtl = TextEditingController(text: note);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Lương ${dayLabel(date)}'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(
            controller: amountCtl,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Số tiền (VND)', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: noteCtl,
            maxLength: 200,
            decoration: const InputDecoration(labelText: 'Ghi chú (lý do chỉnh sửa)', border: OutlineInputBorder()),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Lưu')),
        ],
      ),
    );
    final newAmount = int.tryParse(amountCtl.text.replaceAll(RegExp(r'[^0-9]'), ''));
    final newNote = noteCtl.text.trim();
    if (ok != true || !mounted) return;
    if (newAmount == null) {
      showMessage(context, 'Số tiền không hợp lệ', error: true);
      return;
    }
    try {
      await Api.instance.put('/api/salary/$_userId/$date', {
        'amount': newAmount,
        if (newNote.isNotEmpty) 'note': newNote,
      });
      if (mounted) setState(() => _rev++);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  Future<void> _addDay() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: DateTime(_month.year, _month.month, 1),
      firstDate: DateTime(_month.year - 1),
      lastDate: DateTime(_month.year + 1, 12, 31),
    );
    if (picked != null && mounted) await _edit(ymd(picked), 0, '');
  }

  @override
  Widget build(BuildContext context) {
    final manager = widget.manager;
    return Column(children: [
      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
        IconButton(onPressed: () => _shiftMonth(-1), icon: const Icon(Icons.chevron_left)),
        Text(monthLabel(_month), style: Theme.of(context).textTheme.titleMedium),
        IconButton(onPressed: () => _shiftMonth(1), icon: const Icon(Icons.chevron_right)),
      ]),
      if (manager)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(children: [
            Expanded(
              child: DropdownButtonFormField<int>(
                value: _userId,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Nhân viên', border: OutlineInputBorder()),
                items: [
                  for (final e in _employees)
                    DropdownMenuItem<int>(value: e['id'] as int, child: Text('${e['employee_code']} - ${e['full_name']}')),
                ],
                onChanged: (v) => setState(() => _userId = v),
              ),
            ),
            const SizedBox(width: 8),
            IconButton.filledTonal(
              tooltip: 'Thêm / sửa lương một ngày',
              onPressed: _userId == null ? null : _addDay,
              icon: const Icon(Icons.add),
            ),
          ]),
        ),
      const SizedBox(height: 8),
      Expanded(child: _body(manager)),
    ]);
  }

  Widget _body(bool manager) {
    if (manager && _employeesError != null) return Center(child: Text(_employeesError!));
    if (manager && _userId == null) return const Center(child: Text('Chưa có nhân viên nào'));
    return Loader<Map<String, dynamic>>(
      key: ValueKey('$_userId-${monthStart(_month)}-$_rev'),
      load: _load,
      builder: (context, data, reload) {
        final days = (data['days'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
            children: [
              Card(
                child: ListTile(
                  title: const Text('Tổng lương trong tháng'),
                  subtitle: Text('${days.length} ngày có lương'),
                  trailing: Text(fmtVnd(data['total'] as int), style: Theme.of(context).textTheme.titleLarge),
                ),
              ),
              if (days.isEmpty)
                const Padding(padding: EdgeInsets.all(32), child: Center(child: Text('Chưa có ngày công nào trong tháng này')))
              else
                for (final d in days)
                  ListTile(
                    title: Text(dayLabel(d['work_date'] as String)),
                    subtitle: (d['note'] as String).isEmpty ? null : Text(d['note'] as String),
                    trailing: Text(fmtVnd(d['amount'] as int), style: Theme.of(context).textTheme.titleMedium),
                    onTap: manager ? () => _edit(d['work_date'] as String, d['amount'] as int, d['note'] as String) : null,
                  ),
            ],
          ),
        );
      },
    );
  }
}
