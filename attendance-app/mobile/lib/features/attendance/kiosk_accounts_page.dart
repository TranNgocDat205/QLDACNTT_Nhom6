import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Tài khoản máy kiosk (module E): quản lý tạo tài khoản cho máy đặt ở công ty, khóa, đặt lại mật khẩu.
/// Mật khẩu chỉ trả về một lần nên phải sao chép hoặc ghi lại ngay.
class KioskAccountsPage extends StatefulWidget {
  const KioskAccountsPage({super.key});

  @override
  State<KioskAccountsPage> createState() => _KioskAccountsPageState();
}

class _KioskAccountsPageState extends State<KioskAccountsPage> {
  int _rev = 0;

  Future<void> _showCredentials(String code, String password) {
    return showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        title: const Text('Đăng nhập máy kiosk'),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Mã tài khoản'),
          SelectableText(code, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          const Text('Mật khẩu'),
          SelectableText(password, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          Text(
            'Mật khẩu chỉ hiển thị một lần. Nhập vào trang /kiosk/ trên máy kiosk; máy không lưu mật khẩu.',
            style: TextStyle(color: Theme.of(ctx).colorScheme.error),
          ),
        ]),
        actions: [
          TextButton(
            onPressed: () => Clipboard.setData(ClipboardData(text: 'Mã tài khoản: $code\nMật khẩu: $password')),
            child: const Text('Sao chép'),
          ),
          FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đã ghi lại')),
        ],
      ),
    );
  }

  Future<void> _create() async {
    final name = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Thêm tài khoản máy kiosk'),
        content: TextField(
          controller: name,
          decoration: const InputDecoration(
            labelText: 'Tên máy',
            hintText: 'Quầy lễ tân',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Tạo')),
        ],
      ),
    );
    final machineName = name.text.trim();
    if (ok != true || !mounted) return;
    try {
      final r = await Api.instance.post('/api/kiosk-accounts', {'name': machineName});
      if (!mounted) return;
      setState(() => _rev++);
      final a = r['account'] as Map;
      await _showCredentials(a['account_code'] as String, r['initial_password'] as String);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  Future<bool> _confirm(String title, String message, String yes) async {
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(message),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(yes)),
        ],
      ),
    );
    return sure == true && mounted;
  }

  Future<void> _manage(Map<String, dynamic> acc) async {
    final active = acc['active'] as bool;
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(
            title: Text('${acc['name']}'),
            subtitle: Text('${acc['account_code']}'),
          ),
          const Divider(height: 1),
          ListTile(
            leading: Icon(active ? Icons.lock : Icons.lock_open),
            title: Text(active ? 'Khóa tài khoản' : 'Mở lại tài khoản'),
            subtitle: Text(active ? 'Máy đang chạy bị đăng xuất ngay' : 'Máy phải đăng nhập lại'),
            onTap: () => Navigator.pop(ctx, 'toggle'),
          ),
          ListTile(
            leading: const Icon(Icons.password),
            title: const Text('Đặt lại mật khẩu'),
            subtitle: const Text('Mật khẩu cũ hết hiệu lực, máy đang chạy bị đăng xuất'),
            onTap: () => Navigator.pop(ctx, 'reset'),
          ),
        ]),
      ),
    );
    if (action == null || !mounted) return;
    try {
      if (action == 'toggle') {
        if (active && !await _confirm('Khóa tài khoản?', 'Máy kiosk "${acc['name']}" sẽ bị đăng xuất và không đăng nhập lại được.', 'Khóa')) {
          return;
        }
        await Api.instance.patch('/api/kiosk-accounts/${acc['id']}', {'active': !active});
        if (mounted) setState(() => _rev++);
      } else if (action == 'reset') {
        if (!await _confirm('Đặt lại mật khẩu?', 'Máy đang chạy bị đăng xuất và phải đăng nhập lại bằng mật khẩu mới.', 'Đặt lại')) return;
        final r = await Api.instance.post('/api/kiosk-accounts/${acc['id']}/reset-password');
        if (!mounted) return;
        setState(() => _rev++);
        await _showCredentials(acc['account_code'] as String, r['initial_password'] as String);
      }
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  String _status(Map<String, dynamic> a) {
    if (a['active'] != true) return 'Đã khóa';
    final d = a['device'];
    if (d is Map) {
      final seen = d['last_seen_at'] as String?;
      return seen == null ? 'Đã đăng nhập' : 'Đang chạy, thấy lần cuối ${hm(seen)}';
    }
    return 'Chưa đăng nhập trên máy nào';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _create,
        icon: const Icon(Icons.add),
        label: const Text('Thêm máy kiosk'),
      ),
      body: Loader<Map<String, dynamic>>(
        key: ValueKey(_rev),
        load: () => Api.instance.get('/api/kiosk-accounts'),
        builder: (context, data, reload) {
          final list = maps(data['accounts']);
          return RefreshIndicator(
            onRefresh: reload,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.only(bottom: 88),
              children: [
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 16, 16, 8),
                  child: Text(
                    'Máy kiosk đặt ở công ty hiển thị mã QR và những người đã chấm công. Mở trang /kiosk/ của máy chủ '
                    'trên máy đó và đăng nhập bằng tài khoản dưới đây. Mỗi tài khoản dùng cho một máy.',
                  ),
                ),
                if (list.isEmpty)
                  const Padding(padding: EdgeInsets.all(48), child: Center(child: Text('Chưa có tài khoản kiosk nào')))
                else
                  for (final a in list)
                    ListTile(
                      leading: CircleAvatar(child: Icon(a['active'] == true ? Icons.tv : Icons.tv_off)),
                      title: Text('${a['name']}'),
                      subtitle: Text('${a['account_code']}  •  ${_status(a)}'),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => _manage(a),
                    ),
              ],
            ),
          );
        },
      ),
    );
  }
}
