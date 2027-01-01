import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../monitoring/notify_channels_page.dart';
import 'change_password_screen.dart';

/// Menu tài khoản: đổi mật khẩu, đăng xuất; quản lý có thêm mục Kênh thông báo (module H).
/// Nhân viên đăng xuất trong giờ làm (đang trong ca hoặc đã chấm công vào mà chưa ra) sẽ thấy cảnh báo trước;
/// nếu vẫn đăng xuất, máy chủ gửi thông báo cho quản lý (module F).
class AccountMenu extends StatelessWidget {
  const AccountMenu({super.key});

  Future<void> _logout(BuildContext context) async {
    final api = Api.instance;
    if (!api.isManager) {
      Map<String, dynamic>? check;
      try {
        check = await api.get('/api/auth/logout-check');
      } on ApiException catch (e) {
        if (e.status == 401) return; // phiên đã hết hạn, app tự về màn hình đăng nhập
        check = null; // mất mạng: bước đăng xuất bên dưới sẽ hỏi tiếp
      }
      if (!context.mounted) return;
      if (check != null && check['warn'] == true) {
        final message = '${check['message']}';
        final ok = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            icon: const Icon(Icons.warning_amber_rounded, size: 40),
            title: const Text('Bạn đang trong giờ làm'),
            content: Text(message),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Ở lại')),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: Theme.of(ctx).colorScheme.error),
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Vẫn đăng xuất'),
              ),
            ],
          ),
        );
        if (ok != true) return;
      }
    }

    try {
      await api.logout();
    } on ApiException catch (e) {
      if (!context.mounted) return;
      if (e.status != 0) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
        return;
      }
      final force = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Không kết nối được máy chủ'),
          content: const Text(
            'Lần đăng xuất này không gửi được lên máy chủ, nên quản lý sẽ không nhận được thông báo. '
            'Bạn có thể kiểm tra mạng rồi thử lại, hoặc vẫn đăng xuất.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Thử lại sau')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Vẫn đăng xuất')),
          ],
        ),
      );
      if (force == true) await api.forgetSession();
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = Api.instance.user!;
    return PopupMenuButton<String>(
      icon: const Icon(Icons.account_circle),
      onSelected: (v) {
        if (v == 'pw') {
          Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ChangePasswordScreen()));
        } else if (v == 'notify') {
          Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const NotifyChannelsPage()));
        } else if (v == 'out') {
          _logout(context);
        }
      },
      itemBuilder: (_) => [
        PopupMenuItem<String>(
          enabled: false,
          child: Text('${user['full_name']}\n${user['employee_code']}'),
        ),
        const PopupMenuDivider(),
        if (Api.instance.isManager) const PopupMenuItem<String>(value: 'notify', child: Text('Kênh thông báo')),
        const PopupMenuItem<String>(value: 'pw', child: Text('Đổi mật khẩu')),
        const PopupMenuItem<String>(value: 'out', child: Text('Đăng xuất')),
      ],
    );
  }
}
