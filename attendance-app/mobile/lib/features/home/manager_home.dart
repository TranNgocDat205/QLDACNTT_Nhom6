import 'package:flutter/material.dart';

import '../accounts/employees_page.dart';
import '../attendance/attendance_hub_page.dart';
import '../auth/account_menu.dart';
import '../monitoring/notifications.dart';
import '../payroll/salary_view.dart';
import '../reports/reports_page.dart';
import '../shifts/manager_schedule_page.dart';

/// Khung điều hướng của quản lý: Nhân viên, Lịch, Chấm công (mã QR và máy kiosk), Báo cáo (G), Lương.
/// Chuông thông báo (module F) nằm trên thanh tiêu đề.
class ManagerHome extends StatefulWidget {
  const ManagerHome({super.key});

  @override
  State<ManagerHome> createState() => _ManagerHomeState();
}

class _ManagerHomeState extends State<ManagerHome> {
  int _index = 0;
  static const _titles = ['Nhân viên', 'Lịch làm việc', 'Chấm công', 'Báo cáo', 'Lương'];

  @override
  Widget build(BuildContext context) {
    final Widget page = switch (_index) {
      0 => const EmployeesPage(key: ValueKey('employees')),
      1 => const ManagerSchedulePage(key: ValueKey('schedule')),
      2 => const AttendanceHubPage(key: ValueKey('attendance')),
      3 => const ReportsPage(key: ValueKey('reports')),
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
          NavigationDestination(icon: Icon(Icons.qr_code_2), label: 'Chấm công'),
          NavigationDestination(icon: Icon(Icons.insights), label: 'Báo cáo'),
          NavigationDestination(icon: Icon(Icons.payments), label: 'Lương'),
        ],
      ),
    );
  }
}
