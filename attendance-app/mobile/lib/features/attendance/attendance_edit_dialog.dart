import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';
import '../shifts/time_util.dart';

/// Quản lý sửa hoặc bổ sung giờ chấm công của một ca đã xếp lịch (module E).
/// Dùng khi nhân viên quên chấm công ra, điện thoại hỏng, quét nhầm. Bắt buộc ghi lý do; mọi lần sửa đều lưu lịch sử.
class AttendanceEditDialog extends StatefulWidget {
  const AttendanceEditDialog({super.key, required this.schedule, this.attendance});

  /// Một dòng của GET /api/schedules
  final Map<String, dynamic> schedule;

  /// Lượt chấm công tương ứng (GET /api/attendance), null nếu chưa chấm công
  final Map<String, dynamic>? attendance;

  @override
  State<AttendanceEditDialog> createState() => _AttendanceEditDialogState();
}

class _AttendanceEditDialogState extends State<AttendanceEditDialog> {
  late TimeOfDay _in;
  TimeOfDay? _out;
  final _reason = TextEditingController();
  bool _saving = false;
  String? _error;

  Map<String, dynamic> get s => widget.schedule;
  Map<String, dynamic>? get a => widget.attendance;

  @override
  void initState() {
    super.initState();
    if (a == null) {
      _in = parseHm(s['start_time'] as String);
      _out = parseHm(s['end_time'] as String);
    } else {
      _in = parseHm(hm(a!['check_in_at'] as String));
      final out = a!['check_out_at'] as String?;
      _out = out == null ? null : parseHm(hm(out));
    }
  }

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final reason = _reason.text.trim();
    if (reason.isEmpty) {
      setState(() => _error = 'Cần ghi lý do sửa');
      return;
    }
    final newOut = _out == null ? null : fmtHm(_out!);
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      if (a == null) {
        await Api.instance.post('/api/attendance', {
          'user_id': s['user_id'],
          'shift_id': s['shift_id'],
          'work_date': s['work_date'],
          'check_in': fmtHm(_in),
          'check_out': newOut,
          'reason': reason,
        });
      } else {
        final body = <String, dynamic>{'reason': reason};
        if (fmtHm(_in) != hm(a!['check_in_at'] as String)) body['check_in'] = fmtHm(_in);
        final oldOut = a!['check_out_at'] == null ? null : hm(a!['check_out_at'] as String);
        if (newOut != oldOut) body['check_out'] = newOut;
        if (body.length == 1) {
          setState(() {
            _saving = false;
            _error = 'Bạn chưa thay đổi giờ nào';
          });
          return;
        }
        await Api.instance.patch('/api/attendance/${a!['id']}', body);
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = e.message;
        });
      }
    }
  }

  Future<void> _history() async {
    try {
      final r = await Api.instance.get('/api/attendance/${a!['id']}/history');
      final rows = maps(r['history']);
      if (!mounted) return;
      String t(Object? iso) => iso == null ? 'chưa có' : hm(iso as String);
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Lịch sử sửa'),
          content: SizedBox(
            width: double.maxFinite,
            child: rows.isEmpty
                ? const Text('Chưa sửa lần nào. Giờ hiện tại do nhân viên tự quét.')
                : ListView(shrinkWrap: true, children: [
                    for (final h in rows)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          h['action'] == 'create'
                              ? 'Bổ sung: vào ${t(h['new_check_in_at'])}, ra ${t(h['new_check_out_at'])}'
                              : 'Vào ${t(h['old_check_in_at'])} → ${t(h['new_check_in_at'])}, '
                                  'ra ${t(h['old_check_out_at'])} → ${t(h['new_check_out_at'])}',
                        ),
                        subtitle: Text(
                          '${h['edited_by_name']} (${h['edited_by_code']}), ${dayLabel(ymd(DateTime.parse(h['edited_at'] as String).toLocal()))} '
                          '${hm(h['edited_at'] as String)}\nLý do: ${h['reason']}',
                        ),
                      ),
                  ]),
          ),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng'))],
        ),
      );
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(a == null ? 'Bổ sung chấm công' : 'Sửa giờ chấm công'),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('${s['full_name']} (${s['employee_code']})', style: Theme.of(context).textTheme.titleSmall),
          Text('${s['shift_name']} ${s['start_time']}-${s['end_time']}, ${dayLabel(s['work_date'] as String)}'),
          const SizedBox(height: 16),
          Row(children: [
            const Expanded(child: Text('Giờ vào')),
            OutlinedButton(
              onPressed: () async {
                final t = await pickTime24(context, _in, help: 'Giờ chấm công vào');
                if (t != null) setState(() => _in = t);
              },
              child: Text(fmtHm(_in), style: const TextStyle(fontSize: 18)),
            ),
          ]),
          const SizedBox(height: 8),
          Row(children: [
            const Expanded(child: Text('Giờ ra')),
            if (_out != null)
              IconButton(
                tooltip: 'Xóa giờ ra (chưa chấm công ra)',
                onPressed: () => setState(() => _out = null),
                icon: const Icon(Icons.clear),
              ),
            OutlinedButton(
              onPressed: () async {
                final t = await pickTime24(context, _out ?? parseHm(s['end_time'] as String), help: 'Giờ chấm công ra');
                if (t != null) setState(() => _out = t);
              },
              child: Text(_out == null ? 'Chưa có' : fmtHm(_out!), style: const TextStyle(fontSize: 18)),
            ),
          ]),
          const SizedBox(height: 12),
          TextField(
            controller: _reason,
            maxLength: 200,
            decoration: const InputDecoration(
              labelText: 'Lý do (bắt buộc)',
              hintText: 'Ví dụ: quên chấm công ra, trưởng ca xác nhận',
              border: OutlineInputBorder(),
            ),
          ),
          if (a != null)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(onPressed: _history, icon: const Icon(Icons.history), label: const Text('Xem lịch sử sửa')),
            ),
          if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ]),
      ),
      actions: [
        TextButton(onPressed: _saving ? null : () => Navigator.pop(context, false), child: const Text('Hủy')),
        FilledButton(onPressed: _saving ? null : _save, child: const Text('Lưu')),
      ],
    );
  }
}
