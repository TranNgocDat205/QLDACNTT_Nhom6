import 'package:flutter/material.dart';

import 'core/api.dart';
import 'features/auth/change_password_screen.dart';
import 'features/home/employee_home.dart';
import 'features/auth/login_screen.dart';
import 'features/home/manager_home.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Api.instance.restore();
  runApp(const AttendanceApp());
}

class AttendanceApp extends StatelessWidget {
  const AttendanceApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Chấm công',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(useMaterial3: true, colorSchemeSeed: Colors.indigo),
      home: const Gate(),
    );
  }
}

/// Chọn màn hình theo trạng thái đăng nhập, bắt đổi mật khẩu lần đầu, và vai trò.
class Gate extends StatelessWidget {
  const Gate({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Api.instance,
      builder: (context, _) {
        final api = Api.instance;
        if (!api.loggedIn) return const LoginScreen();
        if (api.user!['must_change_password'] == true) return const ChangePasswordScreen(forced: true);
        return api.isManager ? const ManagerHome() : const EmployeeHome();
      },
    );
  }
}
