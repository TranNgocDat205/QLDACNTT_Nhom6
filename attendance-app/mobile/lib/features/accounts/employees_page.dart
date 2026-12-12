import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Quản lý nhân viên (module D): danh sách, thêm, sửa, khóa, cấp lại mật khẩu.
/// Hiện mã nhân viên + mật khẩu cấp. Mật khẩu chỉ trả về một lần nên phải sao chép/ghi lại ngay.
Future<void> showCredentials(BuildContext context, String code, String password) {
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

class EmployeesPage extends StatefulWidget {
  const EmployeesPage({super.key});

  @override
  State<EmployeesPage> createState() => _EmployeesPageState();
}

class _EmployeesPageState extends State<EmployeesPage> {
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
      await showCredentials(context, e['employee_code'] as String, r['initial_password'] as String);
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
        if (mounted) await showCredentials(context, emp['employee_code'] as String, r['initial_password'] as String);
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
          final list = maps(data['employees']);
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
