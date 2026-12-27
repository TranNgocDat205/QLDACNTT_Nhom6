import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/util.dart';

/// Tra cứu nhật ký thao tác (module G): ai làm gì, với ai, lúc nào, thành công hay thất bại.
class AuditLogView extends StatefulWidget {
  const AuditLogView({super.key});

  @override
  State<AuditLogView> createState() => _AuditLogViewState();
}

const _errorLabels = {
  'BAD_CREDENTIALS': 'Sai mã hoặc mật khẩu',
  'KIOSK_ACCOUNT': 'Dùng tài khoản kiosk để đăng nhập app',
  'RATE_LIMITED': 'Sai quá nhiều lần, bị chặn tạm',
  'UNAUTHENTICATED': 'Chưa đăng nhập hoặc phiên hết hạn',
  'FORBIDDEN': 'Không có quyền',
  'PASSWORD_CHANGE_REQUIRED': 'Chưa đổi mật khẩu lần đầu',
  'VALIDATION': 'Dữ liệu không hợp lệ',
  'NOT_FOUND': 'Không tìm thấy',
  'NOT_SCHEDULED': 'Không có lịch ca này',
  'QR_INVALID': 'Mã QR không hợp lệ hoặc hết hạn',
  'OUT_OF_WINDOW': 'Ngoài giờ chấm công',
  'OUT_OF_RANGE': 'Ngoài khu vực công ty',
  'TOO_SOON': 'Quét lại quá sớm',
  'ALREADY_EXISTS': 'Đã có chấm công',
  'CONFLICT': 'Trùng dữ liệu',
};

const _detailLabels = {
  'full_name': 'Họ tên',
  'hourly_rate': 'Lương giờ mới',
  'old_hourly_rate': 'Lương giờ cũ',
  'active': 'Đang hoạt động (mới)',
  'old_active': 'Đang hoạt động (cũ)',
  'name': 'Tên',
  'reason': 'Lý do',
  'check_in': 'Giờ vào mới',
  'check_out': 'Giờ ra mới',
  'old_check_in_at': 'Giờ vào cũ',
  'old_check_out_at': 'Giờ ra cũ',
  'start_time': 'Giờ bắt đầu mới',
  'end_time': 'Giờ kết thúc mới',
  'old_start_time': 'Giờ bắt đầu cũ',
  'old_end_time': 'Giờ kết thúc cũ',
  'work_date': 'Ngày làm việc',
  'work_dates': 'Các ngày',
  'user_id': 'Mã số nhân viên (id)',
  'shift_id': 'Mã số ca (id)',
  'result': 'Kết quả',
  'shift': 'Ca',
  'late_minutes': 'Phút đi muộn',
  'early_leave_minutes': 'Phút về sớm',
  'during_work': 'Đang trong giờ làm',
  'notified': 'Số quản lý được báo',
  'amount': 'Số tiền',
  'note': 'Ghi chú',
};

class _AuditLogViewState extends State<AuditLogView> {
  late DateTimeRange _range;
  String? _category;
  String _status = 'all';
  final _q = TextEditingController();
  List<Map<String, dynamic>> _categories = [];
  List<Map<String, dynamic>> _items = [];
  int? _next;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    _range = DateTimeRange(start: today.subtract(const Duration(days: 6)), end: today);
    _loadCategories();
    _fetch();
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _loadCategories() async {
    try {
      final r = await Api.instance.get('/api/audit-log/actions');
      if (mounted) setState(() => _categories = maps(r['categories']));
    } on ApiException {
      // không có danh sách nhóm thì vẫn xem được "Tất cả"
    }
  }

  Future<void> _fetch({bool more = false}) async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final q = _q.text.trim();
      final r = await Api.instance.get('/api/audit-log', {
        'from': ymd(_range.start),
        'to': ymd(_range.end),
        'limit': '50',
        if (_category != null) 'category': _category!,
        if (_status != 'all') 'success': _status == 'ok' ? 'true' : 'false',
        if (q.isNotEmpty) 'q': q,
        if (more && _next != null) 'before_id': '$_next',
      });
      if (!mounted) return;
      final items = maps(r['entries']);
      setState(() {
        _items = more ? [..._items, ...items] : items;
        _next = (r['next_before_id'] as num?)?.toInt();
        _loading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = e.message;
        });
      }
    }
  }

  Future<void> _pickRange() async {
    final now = DateTime.now();
    final r = await showDateRangePicker(
      context: context,
      initialDateRange: _range,
      firstDate: DateTime(now.year - 2),
      lastDate: DateTime(now.year, now.month, now.day),
      helpText: 'Chọn khoảng ngày (tối đa 93 ngày)',
    );
    if (r == null) return;
    if (r.end.difference(r.start).inDays > 92) {
      if (mounted) showMessage(context, 'Chọn tối đa 93 ngày', error: true);
      return;
    }
    setState(() => _range = r);
    _fetch();
  }

  static String _when(String iso) {
    final d = DateTime.parse(iso).toLocal();
    return '${two(d.day)}/${two(d.month)}/${d.year} ${two(d.hour)}:${two(d.minute)}:${two(d.second)}';
  }

  static String _actor(Map<String, dynamic> e) {
    final code = e['actor_code'] as String?;
    final name = e['actor_name'] as String?;
    final role = e['actor_role'] as String?;
    final who = [if (code != null) code, if (name != null) name].join(' ');
    final suffix = switch (role) {
      'kiosk' => ' (máy kiosk)',
      'cli' => ' (dòng lệnh trên máy chủ)',
      _ => '',
    };
    return (who.isEmpty ? 'Không rõ' : who) + suffix;
  }

  static IconData _icon(String? category) => switch (category) {
        'auth' => Icons.login,
        'account' => Icons.person,
        'schedule' => Icons.calendar_month,
        'attendance' => Icons.qr_code_scanner,
        'salary' => Icons.payments,
        'kiosk' => Icons.tv,
        'system' => Icons.terminal,
        _ => Icons.history,
      };

  static String _value(Object? v) {
    if (v == null) return 'không có';
    if (v is bool) return v ? 'có' : 'không';
    if (v is List) return v.join(', ');
    final s = '$v';
    if (RegExp(r'^\d{4}-\d{2}-\d{2}T').hasMatch(s)) return _when(s);
    return s;
  }

  void _showDetails(Map<String, dynamic> e) {
    final details = e['details'] is Map ? Map<String, dynamic>.from(e['details'] as Map) : <String, dynamic>{};
    final ok = e['success'] == true;
    final code = e['error_code'] as String?;
    Widget row(String k, String v) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 3),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 130, child: Text(k, style: const TextStyle(fontWeight: FontWeight.w600))),
            Expanded(child: SelectableText(v)),
          ]),
        );
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('${e['action_label']}'),
        content: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            row('Thời điểm', _when(e['at'] as String)),
            row('Người thao tác', _actor(e)),
            if (e['target_label'] != null) row('Đối tượng', '${e['target_label']}'),
            row('Kết quả', ok ? 'Thành công' : 'Thất bại (${_errorLabels[code] ?? code ?? 'mã ${e['status']}'})'),
            if (e['ip'] != null) row('Địa chỉ IP', '${e['ip']}'),
            if (details.isNotEmpty) ...[
              const Divider(),
              for (final entry in details.entries) row(_detailLabels[entry.key] ?? entry.key, _value(entry.value)),
            ],
          ]),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng'))],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        child: Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          OutlinedButton.icon(
            onPressed: _pickRange,
            icon: const Icon(Icons.date_range),
            label: Text('${two(_range.start.day)}/${two(_range.start.month)} - ${two(_range.end.day)}/${two(_range.end.month)}'),
          ),
          DropdownButton<String?>(
            value: _category,
            hint: const Text('Mọi thao tác'),
            items: [
              const DropdownMenuItem<String?>(value: null, child: Text('Mọi thao tác')),
              for (final c in _categories) DropdownMenuItem<String?>(value: c['key'] as String, child: Text('${c['label']}')),
            ],
            onChanged: (v) {
              setState(() => _category = v);
              _fetch();
            },
          ),
          DropdownButton<String>(
            value: _status,
            items: const [
              DropdownMenuItem(value: 'all', child: Text('Mọi kết quả')),
              DropdownMenuItem(value: 'ok', child: Text('Thành công')),
              DropdownMenuItem(value: 'fail', child: Text('Thất bại')),
            ],
            onChanged: (v) {
              setState(() => _status = v ?? 'all');
              _fetch();
            },
          ),
        ]),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
        child: TextField(
          controller: _q,
          textInputAction: TextInputAction.search,
          onSubmitted: (_) => _fetch(),
          decoration: InputDecoration(
            isDense: true,
            prefixIcon: const Icon(Icons.search),
            hintText: 'Tìm theo mã, tên nhân viên hoặc nội dung',
            border: const OutlineInputBorder(),
            suffixIcon: IconButton(
              tooltip: 'Xóa tìm kiếm',
              icon: const Icon(Icons.clear),
              onPressed: () {
                _q.clear();
                _fetch();
              },
            ),
          ),
        ),
      ),
      if (_error != null)
        Padding(
          padding: const EdgeInsets.all(8),
          child: Text(_error!, style: TextStyle(color: scheme.error)),
        ),
      Expanded(
        child: RefreshIndicator(
          onRefresh: () => _fetch(),
          child: ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: _items.length + 1,
            itemBuilder: (context, i) {
              if (i == _items.length) {
                if (_loading) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
                if (_items.isEmpty) {
                  return const Padding(padding: EdgeInsets.all(48), child: Center(child: Text('Không có thao tác nào khớp bộ lọc')));
                }
                if (_next != null) {
                  return Center(child: TextButton(onPressed: () => _fetch(more: true), child: const Text('Tải thêm')));
                }
                return const SizedBox(height: 24);
              }
              final e = _items[i];
              final ok = e['success'] == true;
              final code = e['error_code'] as String?;
              final lines = <String>[
                '${_when(e['at'] as String)} · ${_actor(e)}',
                if (e['target_label'] != null) '→ ${e['target_label']}',
                if (!ok) 'Lỗi: ${_errorLabels[code] ?? code ?? 'mã ${e['status']}'}',
              ];
              return ListTile(
                leading: Icon(_icon(e['category'] as String?), color: ok ? null : scheme.error),
                title: Text('${e['action_label']}${ok ? '' : ' (thất bại)'}',
                    style: ok ? null : TextStyle(color: scheme.error)),
                subtitle: Text(lines.join('\n')),
                isThreeLine: lines.length > 1,
                onTap: () => _showDetails(e),
              );
            },
          ),
        ),
      ),
    ]);
  }
}
