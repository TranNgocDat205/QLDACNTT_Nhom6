import 'package:flutter/material.dart';

import '../attendance/employee_attendance_page.dart';
import '../auth/account_menu.dart';
import '../monitoring/notifications.dart';
import '../payroll/salary_view.dart';
import '../shifts/employee_schedule_page.dart';

/// Khung điều hướng của nhân viên.
class EmployeeHome extends StatefulWidget {
  const EmployeeHome({super.key});

  @override
  State<EmployeeHome> createState() => _EmployeeHomeState();
}

class _EmployeeHomeState extends State<EmployeeHome> {
  int _index = 0;
  static const _titles = ['Lịch làm việc', 'Chấm công', 'Lương'];

  @override
  Widget build(BuildContext context) {
    // Dựng lại tab mỗi lần chuyển để dữ liệu luôn mới (vd. lương vừa tạo sau khi chấm công).
    final Widget page = switch (_index) {
      0 => const EmployeeSchedulePage(key: ValueKey('schedule')),
      1 => const EmployeeAttendancePage(key: ValueKey('attendance')),
      _ => const SalaryView(key: ValueKey('salary'), manager: false),
    };
    return Scaffold(
      appBar: AppBar(title: Text(_titles[_index]), actions: const [NotificationBell(), AccountMenu()]),
      body: page,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.calendar_month), label: 'Lịch'),
          NavigationDestination(icon: Icon(Icons.qr_code_scanner), label: 'Chấm công'),
          NavigationDestination(icon: Icon(Icons.payments), label: 'Lương'),
        ],
      ),
    );
  }
}
