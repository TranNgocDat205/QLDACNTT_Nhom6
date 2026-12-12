import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';
import 'time_util.dart';

/// Sửa giờ bắt đầu và kết thúc của các ca (module D, quản lý).
class ShiftSettingsPage extends StatefulWidget {
  const ShiftSettingsPage({super.key});

  @override
  State<ShiftSettingsPage> createState() => _ShiftSettingsPageState();
}

class _ShiftSettingsPageState extends State<ShiftSettingsPage> {
  int _rev = 0;

  Future<void> _edit(Map<String, dynamic> shift) async {
    var start = parseHm(shift['start_time'] as String);
    var end = parseHm(shift['end_time'] as String);
    String? error;
    var saving = false;
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) {
          Future<void> save() async {
            setLocal(() {
              saving = true;
              error = null;
            });
            try {
              await Api.instance.put('/api/shifts/${shift['id']}', {'start_time': fmtHm(start), 'end_time': fmtHm(end)});
              if (ctx.mounted) Navigator.pop(ctx, true);
            } on ApiException catch (e) {
              setLocal(() {
                saving = false;
                error = e.message;
              });
            }
          }

          return AlertDialog(
            title: Text('${shift['name']}'),
            content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                const Expanded(child: Text('Bắt đầu')),
                OutlinedButton(
                  onPressed: () async {
                    final t = await pickTime24(ctx, start, help: 'Giờ bắt đầu ca');
                    if (t != null) setLocal(() => start = t);
                  },
                  child: Text(fmtHm(start), style: const TextStyle(fontSize: 18)),
                ),
              ]),
              const SizedBox(height: 8),
              Row(children: [
                const Expanded(child: Text('Kết thúc')),
                OutlinedButton(
                  onPressed: () async {
                    final t = await pickTime24(ctx, end, help: 'Giờ kết thúc ca');
                    if (t != null) setLocal(() => end = t);
                  },
                  child: Text(fmtHm(end), style: const TextStyle(fontSize: 18)),
                ),
              ]),
              if (error != null) ...[
                const SizedBox(height: 8),
                Text(error!, style: TextStyle(color: Theme.of(ctx).colorScheme.error)),
              ],
            ]),
            actions: [
              TextButton(onPressed: saving ? null : () => Navigator.pop(ctx, false), child: const Text('Hủy')),
              FilledButton(onPressed: saving ? null : save, child: const Text('Lưu')),
            ],
          );
        },
      ),
    );
    if (saved == true && mounted) {
      setState(() => _rev++);
      showMessage(context, 'Đã lưu giờ ${shift['name']}');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Giờ các ca')),
      body: Loader<Map<String, dynamic>>(
        key: ValueKey(_rev),
        load: () => Api.instance.get('/api/shifts'),
        builder: (context, data, reload) {
          final shifts = maps(data['shifts']);
          return ListView(children: [
            for (final s in shifts)
              ListTile(
                leading: const Icon(Icons.schedule),
                title: Text('${s['name']}'),
                subtitle: Text('${s['start_time']} - ${s['end_time']}'),
                trailing: const Icon(Icons.edit_outlined),
                onTap: () => _edit(s),
              ),
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'Giờ mới áp dụng ngay cho mã QR và các lần chấm công từ lúc lưu. Số phút đi muộn, về sớm và lương '
                'của các ngày đã chấm công trước đó không tự tính lại.',
              ),
            ),
          ]);
        },
      ),
    );
  }
}
