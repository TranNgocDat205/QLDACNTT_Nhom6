import 'package:flutter/material.dart';

import '../api.dart';
import 'change_password_screen.dart';

class AccountMenu extends StatelessWidget {
  const AccountMenu({super.key});

  @override
  Widget build(BuildContext context) {
    final user = Api.instance.user!;
    return PopupMenuButton<String>(
      icon: const Icon(Icons.account_circle),
      onSelected: (v) {
        if (v == 'pw') {
          Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ChangePasswordScreen()));
        } else if (v == 'out') {
          Api.instance.logout();
        }
      },
      itemBuilder: (_) => [
        PopupMenuItem<String>(
          enabled: false,
          child: Text('${user['full_name']}\n${user['employee_code']}'),
        ),
        const PopupMenuDivider(),
        const PopupMenuItem<String>(value: 'pw', child: Text('Đổi mật khẩu')),
        const PopupMenuItem<String>(value: 'out', child: Text('Đăng xuất')),
      ],
    );
  }
}
