import 'package:flutter/material.dart';

import 'kiosk_accounts_page.dart';
import 'kiosk_page.dart';

/// Tab Chấm công của quản lý: mã QR trên điện thoại quản lý và tài khoản các máy kiosk.
class AttendanceHubPage extends StatelessWidget {
  const AttendanceHubPage({super.key});

  @override
  Widget build(BuildContext context) {
    return const DefaultTabController(
      length: 2,
      child: Column(children: [
        TabBar(tabs: [Tab(text: 'Mã QR'), Tab(text: 'Máy kiosk')]),
        Expanded(child: TabBarView(children: [KioskPage(), KioskAccountsPage()])),
      ]),
    );
  }
}
