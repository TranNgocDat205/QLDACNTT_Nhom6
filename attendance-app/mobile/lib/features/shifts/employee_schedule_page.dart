import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Lịch làm việc 30 ngày tới của nhân viên (module D).
class EmployeeSchedulePage extends StatelessWidget {
  const EmployeeSchedulePage({super.key});

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final from = DateTime(now.year, now.month, now.day);
    return Loader<Map<String, dynamic>>(
      load: () => Api.instance.get('/api/schedules', {'from': ymd(from), 'to': ymd(from.add(const Duration(days: 30)))}),
      builder: (context, data, reload) {
        final items = (data['schedules'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        return RefreshIndicator(
          onRefresh: reload,
          child: items.isEmpty
              ? ListView(children: const [
                  Padding(padding: EdgeInsets.all(48), child: Center(child: Text('30 ngày tới bạn chưa có lịch làm việc'))),
                ])
              : ListView.builder(
                  physics: const AlwaysScrollableScrollPhysics(),
                  itemCount: items.length,
                  itemBuilder: (context, i) {
                    final s = items[i];
                    final isToday = s['work_date'] == ymd(from);
                    return ListTile(
                      leading: Icon(Icons.event, color: isToday ? Theme.of(context).colorScheme.primary : null),
                      title: Text('${dayLabel(s['work_date'] as String)}${isToday ? '  (hôm nay)' : ''}'),
                      subtitle: Text('${s['shift_name']}: ${s['start_time']} - ${s['end_time']}'),
                    );
                  },
                ),
        );
      },
    );
  }
}
