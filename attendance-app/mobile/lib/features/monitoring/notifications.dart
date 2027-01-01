import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Chuông thông báo trên thanh tiêu đề của quản lý và nhân viên (module F, H).
/// Hỏi máy chủ số thông báo chưa đọc mỗi 30 giây khi app đang mở; có thông báo mới thì hiện một dòng nhắc.
/// Khi app đóng, app không nhận được gì: thông báo cho quản lý đi qua Telegram/webhook (mục H, cấu hình ở máy chủ).
/// Thông báo đẩy về điện thoại (Firebase) chưa làm.
class NotificationBell extends StatefulWidget {
  const NotificationBell({super.key});

  @override
  State<NotificationBell> createState() => _NotificationBellState();
}

class _NotificationBellState extends State<NotificationBell> {
  Timer? _timer;
  int _unread = 0;
  bool _first = true;

  @override
  void initState() {
    super.initState();
    _poll();
    _timer = Timer.periodic(const Duration(seconds: 30), (_) => _poll());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _poll() async {
    try {
      final r = await Api.instance.get('/api/notifications/unread-count');
      final n = (r['unread'] as num).toInt();
      if (!mounted) return;
      final grew = !_first && n > _unread;
      setState(() {
        _unread = n;
        _first = false;
      });
      if (grew) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: const Text('Có thông báo mới'),
          action: SnackBarAction(label: 'Xem', onPressed: _open),
        ));
      }
    } on ApiException {
      // mất mạng tạm thời: lần hỏi sau thử lại
    }
  }

  Future<void> _open() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const NotificationsPage()));
    _poll();
  }

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: 'Thông báo',
      onPressed: _open,
      icon: Badge(
        isLabelVisible: _unread > 0,
        label: Text(_unread > 99 ? '99+' : '$_unread'),
        child: const Icon(Icons.notifications_outlined),
      ),
    );
  }
}

/// Biểu tượng và màu theo loại thông báo. Loại lạ (máy chủ mới hơn app) dùng chuông mặc định.
({IconData icon, bool alert}) notificationStyle(String? type) => switch (type) {
      'logout_during_work' => (icon: Icons.logout, alert: true),
      'forgot_checkout' => (icon: Icons.running_with_errors, alert: true),
      'no_checkin' => (icon: Icons.person_off_outlined, alert: true),
      'checkout_reminder' => (icon: Icons.alarm, alert: false),
      'schedule_added' => (icon: Icons.event_available, alert: false),
      'schedule_removed' => (icon: Icons.event_busy, alert: true),
      'attendance_edited' => (icon: Icons.edit_calendar, alert: false),
      'salary_edited' => (icon: Icons.payments_outlined, alert: false),
      'test' => (icon: Icons.campaign_outlined, alert: false),
      _ => (icon: Icons.notifications, alert: false),
    };

/// Danh sách thông báo, mới nhất ở trên. Chạm một thông báo để đánh dấu đã đọc.
class NotificationsPage extends StatefulWidget {
  const NotificationsPage({super.key});

  @override
  State<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<NotificationsPage> {
  int _rev = 0;

  Future<void> _readAll() async {
    try {
      await Api.instance.post('/api/notifications/read-all');
      if (mounted) setState(() => _rev++);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  Future<void> _read(Map<String, dynamic> n) async {
    if (n['read_at'] != null) return;
    try {
      await Api.instance.post('/api/notifications/${n['id']}/read');
      if (mounted) setState(() => _rev++);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  String _when(String iso) {
    final d = DateTime.parse(iso).toLocal();
    return '${hm(iso)}  ${two(d.day)}/${two(d.month)}/${d.year}';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Thông báo'),
        actions: [
          IconButton(tooltip: 'Đánh dấu đã đọc hết', onPressed: _readAll, icon: const Icon(Icons.done_all)),
        ],
      ),
      body: Loader<Map<String, dynamic>>(
        key: ValueKey(_rev),
        load: () => Api.instance.get('/api/notifications', {'limit': '100'}),
        builder: (context, data, reload) {
          final items = maps(data['notifications']);
          return RefreshIndicator(
            onRefresh: reload,
            child: items.isEmpty
                ? ListView(children: const [Padding(padding: EdgeInsets.all(48), child: Center(child: Text('Chưa có thông báo nào')))])
                : ListView.separated(
                    physics: const AlwaysScrollableScrollPhysics(),
                    itemCount: items.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final n = items[i];
                      final unread = n['read_at'] == null;
                      final style = notificationStyle(n['type'] as String?);
                      return ListTile(
                        leading: CircleAvatar(
                          backgroundColor: style.alert ? Theme.of(context).colorScheme.errorContainer : null,
                          child: Icon(style.icon),
                        ),
                        title: Text(
                          '${n['title']}',
                          style: TextStyle(fontWeight: unread ? FontWeight.bold : FontWeight.normal),
                        ),
                        subtitle: Text('${n['body']}\n${_when(n['created_at'] as String)}'),
                        isThreeLine: true,
                        trailing: unread ? Icon(Icons.circle, size: 10, color: Theme.of(context).colorScheme.primary) : null,
                        onTap: () => _read(n),
                      );
                    },
                  ),
          );
        },
      ),
    );
  }
}
