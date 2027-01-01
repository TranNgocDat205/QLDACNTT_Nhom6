import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Kênh thông báo ra ngoài app (module H), chỉ quản lý mở được.
/// Xem kênh nào đang bật, số tin đã gửi/lỗi, lỗi gần đây, cấu hình nhắc việc, và gửi một tin thử.
/// Bật/tắt kênh làm ở máy chủ (file .env), không làm trong app, để token Telegram không đi qua điện thoại.
class NotifyChannelsPage extends StatefulWidget {
  const NotifyChannelsPage({super.key});

  @override
  State<NotifyChannelsPage> createState() => _NotifyChannelsPageState();
}

class _NotifyChannelsPageState extends State<NotifyChannelsPage> {
  int _rev = 0;
  bool _sending = false;

  static const _channelNames = {'telegram': 'Telegram', 'webhook': 'Webhook'};
  static const _webhookNames = {
    'discord': 'Discord',
    'slack': 'Slack',
    'googlechat': 'Google Chat',
    'generic': 'JSON tự do',
  };

  Future<void> _sendTest() async {
    setState(() => _sending = true);
    try {
      final r = await Api.instance.post('/api/notify/test');
      final lines = maps(r['results']).map((x) {
        final name = _channelNames[x['channel']] ?? '${x['channel']}';
        return switch (x['status']) {
          'sent' => '$name: đã gửi',
          'pending' => '$name: lỗi, máy chủ sẽ thử lại (${x['last_error'] ?? ''})',
          _ => '$name: lỗi (${x['last_error'] ?? x['status']})',
        };
      }).toList();
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Kết quả gửi thử'),
          content: Text(lines.join('\n')),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng'))],
        ),
      );
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    } finally {
      if (mounted) {
        setState(() {
          _sending = false;
          _rev++;
        });
      }
    }
  }

  String _when(String iso) {
    final d = DateTime.parse(iso).toLocal();
    return '${hm(iso)} ${two(d.day)}/${two(d.month)}';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Kênh thông báo')),
      body: Loader<Map<String, dynamic>>(
        key: ValueKey(_rev),
        load: () => Api.instance.get('/api/notify/status'),
        builder: (context, s, reload) {
          final channels = (s['channels'] as Map).cast<String, dynamic>();
          final anyOn = channels.values.any((v) => v == true);
          final d = (s['deliveries'] as Map).cast<String, dynamic>();
          final rem = (s['reminders'] as Map).cast<String, dynamic>();
          final failures = maps(s['recent_failures']);
          final scheme = Theme.of(context).colorScheme;

          String minutes(dynamic v) => (v is num && v > 0) ? 'sau ${v.toInt()} phút' : 'tắt';

          return RefreshIndicator(
            onRefresh: reload,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              children: [
                Text('Kênh gửi ra ngoài app', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 4),
                const Text(
                  'Tin báo cho quản lý (đăng xuất trong giờ, quên chấm công ra, chưa chấm công vào) được gửi thêm '
                  'qua các kênh này, kể cả khi app đang đóng. Cấu hình trong file .env của máy chủ.',
                ),
                for (final e in _channelNames.entries)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      channels[e.key] == true ? Icons.check_circle : Icons.radio_button_unchecked,
                      color: channels[e.key] == true ? scheme.primary : scheme.outline,
                    ),
                    title: Text(e.value),
                    subtitle: Text(
                      channels[e.key] != true
                          ? 'Chưa cấu hình'
                          : e.key == 'webhook' && _webhookNames[s['webhook_kind']] != null
                              ? 'Đang bật (${_webhookNames[s['webhook_kind']]})'
                              : 'Đang bật',
                    ),
                  ),
                const SizedBox(height: 8),
                FilledButton.icon(
                  onPressed: anyOn && !_sending ? _sendTest : null,
                  icon: _sending
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.send),
                  label: const Text('Gửi tin thử'),
                ),
                if (!anyOn)
                  const Padding(
                    padding: EdgeInsets.only(top: 8),
                    child: Text(
                      'Chưa có kênh nào. Đặt NOTIFY_WEBHOOK_URL (ví dụ webhook Discord) hoặc TELEGRAM_BOT_TOKEN '
                      'và TELEGRAM_CHAT_ID trong backend/.env rồi khởi động lại máy chủ.',
                    ),
                  ),
                const Divider(height: 32),
                Text('Tin đã xếp hàng gửi', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  Chip(label: Text('Đã gửi: ${d['sent']}')),
                  Chip(label: Text('Đang chờ: ${d['pending']}')),
                  Chip(
                    label: Text('Lỗi: ${d['failed']}'),
                    backgroundColor: (d['failed'] as num) > 0 ? scheme.errorContainer : null,
                  ),
                ]),
                if (failures.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  const Text('Lỗi gần đây'),
                  for (final f in failures)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      leading: const Icon(Icons.error_outline),
                      title: Text('${_channelNames[f['channel']] ?? f['channel']}: ${f['title']}'),
                      subtitle: Text('${f['last_error']}\n${_when(f['created_at'] as String)}, đã thử ${f['attempts']} lần'),
                      isThreeLine: true,
                    ),
                ],
                const Divider(height: 32),
                Text('Nhắc việc tự động', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 4),
                Text(s['jobs_running'] == true ? 'Đang chạy, kiểm tra mỗi phút.' : 'Không chạy trên máy chủ này.'),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.alarm),
                  title: const Text('Nhắc nhân viên chấm công ra'),
                  subtitle: Text('${minutes(rem['checkout_reminder_minutes'])} khi hết ca (chỉ trong app)'),
                ),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.person_off_outlined),
                  title: const Text('Báo quản lý: chưa chấm công vào'),
                  subtitle: Text('${minutes(rem['no_checkin_alert_minutes'])} kể từ giờ vào ca'),
                ),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.running_with_errors),
                  title: const Text('Báo quản lý: quên chấm công ra'),
                  subtitle: Text(rem['forgot_checkout_alert'] == true ? 'Khi hết hạn chấm công ra' : 'Tắt'),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
