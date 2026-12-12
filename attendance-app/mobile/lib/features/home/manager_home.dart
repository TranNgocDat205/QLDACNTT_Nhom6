import 'package:flutter/material.dart';

import '../accounts/employees_page.dart';
import '../attendance/kiosk_accounts_page.dart';
import '../attendance/kiosk_page.dart';
import '../auth/account_menu.dart';
import '../monitoring/notifications.dart';
import '../payroll/salary_view.dart';
import '../shifts/manager_schedule_page.dart';

/// Khung điều hướng của quản lý. Mỗi tab là màn hình của một module. Chuông thông báo (module F) nằm trên thanh tiêu đề.
class ManagerHome extends StatefulWidget {
  const ManagerHome({super.key});

  @override
  State<ManagerHome> createState() => _ManagerHomeState();
}

class _ManagerHomeState extends State<ManagerHome> {
  int _index = 0;
  static const _titles = ['Nhân viên', 'Lịch làm việc', 'Màn hình chấm công', 'Tài khoản máy kiosk', 'Lương'];

  @override
  Widget build(BuildContext context) {
    final Widget page = switch (_index) {
      0 => const EmployeesPage(key: ValueKey('employees')),
      1 => const ManagerSchedulePage(key: ValueKey('schedule')),
      2 => const KioskPage(key: ValueKey('kiosk')),
      3 => const KioskAccountsPage(key: ValueKey('kioskAccounts')),
      _ => const SalaryView(key: ValueKey('salary'), manager: true),
    };
    return Scaffold(
      appBar: AppBar(title: Text(_titles[_index]), actions: const [NotificationBell(), AccountMenu()]),
      body: page,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.people), label: 'Nhân viên'),
          NavigationDestination(icon: Icon(Icons.calendar_month), label: 'Lịch'),
          NavigationDestination(icon: Icon(Icons.qr_code_2), label: 'Mã QR'),
          NavigationDestination(icon: Icon(Icons.tv), label: 'Kiosk'),
          NavigationDestination(icon: Icon(Icons.payments), label: 'Lương'),
        ],
      ),
    );
  }
}
