import 'package:flutter/material.dart';

import 'audit_log_view.dart';
import 'report_summary_view.dart';

/// Tab Báo cáo của quản lý (module G): báo cáo tổng hợp và tra cứu nhật ký thao tác.
class ReportsPage extends StatelessWidget {
  const ReportsPage({super.key});

  @override
  Widget build(BuildContext context) {
    return const DefaultTabController(
      length: 2,
      child: Column(children: [
        TabBar(tabs: [Tab(text: 'Tổng hợp'), Tab(text: 'Nhật ký thao tác')]),
        Expanded(child: TabBarView(children: [ReportSummaryView(), AuditLogView()])),
      ]),
    );
  }
}
