import 'api.dart';
import 'util.dart';

/// DỮ LIỆU MẪU (hư cấu) cho bản giao diện. Cùng người, cùng ca, cùng quy tắc xoay ca
/// với `database/seed.sql`, nên app và cơ sở dữ liệu mẫu trông giống nhau.
/// Ngày tháng tính theo hôm nay: 5 ngày trước đến 13 ngày tới.
class MockData {
  MockData._();

  static const List<Map<String, dynamic>> shifts = [
    {'id': 1, 'name': 'Ca sáng', 'start_time': '06:00', 'end_time': '12:00'},
    {'id': 2, 'name': 'Ca chiều', 'start_time': '12:00', 'end_time': '18:00'},
    {'id': 3, 'name': 'Ca tối', 'start_time': '18:00', 'end_time': '22:00'},
  ];

  /// id 1 là quản lý; NV23806004 đã bị khóa; NV23806005 phải đổi mật khẩu ở lần đăng nhập đầu.
  static const List<Map<String, dynamic>> users = [
    {'id': 1, 'employee_code': 'QL0001', 'full_name': 'Trần Thị Quản Lý', 'role': 'manager', 'hourly_rate': 0, 'active': true, 'must_change_password': false},
    {'id': 2, 'employee_code': 'NV23806001', 'full_name': 'Nguyễn Văn An', 'role': 'employee', 'hourly_rate': 30000, 'active': true, 'must_change_password': false},
    {'id': 3, 'employee_code': 'NV23806002', 'full_name': 'Lê Thị Bình', 'role': 'employee', 'hourly_rate': 32000, 'active': true, 'must_change_password': false},
    {'id': 4, 'employee_code': 'NV23806003', 'full_name': 'Phạm Quốc Cường', 'role': 'employee', 'hourly_rate': 28000, 'active': true, 'must_change_password': false},
    {'id': 5, 'employee_code': 'NV23806004', 'full_name': 'Võ Minh Dũng', 'role': 'employee', 'hourly_rate': 30000, 'active': false, 'must_change_password': false},
    {'id': 6, 'employee_code': 'NV23806005', 'full_name': 'Hoàng Thu Hà', 'role': 'employee', 'hourly_rate': 35000, 'active': true, 'must_change_password': true},
  ];

  static int _scans = 0;

  static Map<String, dynamic>? findUser(String code) {
    for (final u in users) {
      if (u['employee_code'] == code) return u;
    }
    return null;
  }

  // ───────────────────────── Định tuyến giả ─────────────────────────

  static Map<String, dynamic> respond(
    String method,
    String path,
    Map<String, String> q,
    Map<String, dynamic> body,
    Map<String, dynamic>? me,
  ) {
    if (method == 'GET') {
      if (path == '/api/me') return {'user': me};
      if (path == '/api/employees') return {'employees': _employees()};
      if (path == '/api/shifts') return {'shifts': shifts};
      if (path == '/api/schedules') return {'schedules': _schedules(q, me)};
      if (path == '/api/attendance') return {'attendance': _attendance(q, me)};
      if (path == '/api/attendance/live') return _live();
      if (path == '/api/qr/current') return _qr();
      if (path == '/api/salary') return _salary(q, me);
    }
    if (method == 'POST') {
      if (path == '/api/employees') {
        final code = (body['employee_code'] as String?) ?? '';
        return {
          'employee': {
            'id': 99,
            'employee_code': code.isEmpty ? 'NV23806006' : code,
            'full_name': body['full_name'],
            'role': 'employee',
            'hourly_rate': body['hourly_rate'] ?? 0,
            'active': true,
            'must_change_password': true,
          },
          'initial_password': 'Demo12345',
        };
      }
      if (path.endsWith('/reset-password')) return {'initial_password': 'Demo12345'};
      if (path == '/api/schedules') {
        final dates = body['work_dates'];
        return {'created': dates is List ? dates.length : 1};
      }
      if (path == '/api/attendance/scan') return _scan(me);
    }
    if (method == 'PATCH' && path.startsWith('/api/employees/')) return {'employee': body};
    if (method == 'PUT' && path.startsWith('/api/salary/')) return {'amount': body['amount'], 'note': body['note']};
    if (method == 'DELETE' && path.startsWith('/api/schedules/')) return <String, dynamic>{};
    throw ApiException(404, 'Bản giao diện mẫu chưa có dữ liệu cho $method $path', 'NOT_FOUND');
  }

  // ───────────────────────── Kế hoạch ca mẫu ─────────────────────────

  static DateTime _dayOffset(int off) {
    final n = DateTime.now();
    return DateTime(n.year, n.month, n.day + off);
  }

  static int _hour(String hm) => int.parse(hm.split(':')[0]);

  /// Mỗi nhân viên đang hoạt động một ca mỗi ngày, xoay vòng sáng, chiều, tối (giống seed.sql).
  static List<Map<String, dynamic>> _plan() {
    final out = <Map<String, dynamic>>[];
    for (var off = -5; off <= 13; off++) {
      for (final u in users) {
        if (u['role'] != 'employee' || u['active'] != true) continue;
        final id = u['id'] as int;
        out.add({
          'user': u,
          'off': off,
          'date': ymd(_dayOffset(off)),
          'shift': shifts[(id + off + 100) % 3],
          'late': ((id + off + 100) % 4) * 5,
        });
      }
    }
    return out;
  }

  static int? _userFilter(Map<String, String> q, Map<String, dynamic>? me) {
    if (me != null && me['role'] == 'employee') return me['id'] as int;
    final v = q['user_id'];
    return v == null ? null : int.tryParse(v);
  }

  static bool _inRange(String date, Map<String, String> q) {
    final from = q['from'];
    final to = q['to'];
    return (from == null || date.compareTo(from) >= 0) && (to == null || date.compareTo(to) <= 0);
  }

  static void _sortBy(List<Map<String, dynamic>> rows, List<String> keys) {
    rows.sort((a, b) {
      for (final k in keys) {
        final c = (a[k] ?? '').toString().compareTo((b[k] ?? '').toString());
        if (c != 0) return c;
      }
      return 0;
    });
  }

  // ───────────────────────── Dữ liệu từng màn hình ─────────────────────────

  static List<Map<String, dynamic>> _employees() => [
        for (final u in users)
          if (u['role'] == 'employee') Map<String, dynamic>.from(u),
      ];

  static List<Map<String, dynamic>> _schedules(Map<String, String> q, Map<String, dynamic>? me) {
    final uid = _userFilter(q, me);
    final rows = <Map<String, dynamic>>[];
    var n = 0;
    for (final p in _plan()) {
      n++;
      final u = p['user'] as Map<String, dynamic>;
      final s = p['shift'] as Map<String, dynamic>;
      if (uid != null && u['id'] != uid) continue;
      if (!_inRange(p['date'] as String, q)) continue;
      rows.add({
        'id': n,
        'user_id': u['id'],
        'employee_code': u['employee_code'],
        'full_name': u['full_name'],
        'work_date': p['date'],
        'shift_id': s['id'],
        'shift_name': s['name'],
        'start_time': s['start_time'],
        'end_time': s['end_time'],
      });
    }
    _sortBy(rows, ['work_date', 'start_time', 'employee_code']);
    return rows;
  }

  static List<Map<String, dynamic>> _attendance(Map<String, String> q, Map<String, dynamic>? me) {
    final uid = _userFilter(q, me);
    final rows = <Map<String, dynamic>>[];
    var n = 0;
    for (final p in _plan()) {
      if ((p['off'] as int) >= 0) continue;
      n++;
      final u = p['user'] as Map<String, dynamic>;
      final s = p['shift'] as Map<String, dynamic>;
      if (uid != null && u['id'] != uid) continue;
      if (!_inRange(p['date'] as String, q)) continue;
      final d = _dayOffset(p['off'] as int);
      final late = p['late'] as int;
      final inAt = DateTime(d.year, d.month, d.day, _hour(s['start_time'] as String), late);
      final outAt = DateTime(d.year, d.month, d.day, _hour(s['end_time'] as String));
      rows.add({
        'id': n,
        'user_id': u['id'],
        'employee_code': u['employee_code'],
        'full_name': u['full_name'],
        'work_date': p['date'],
        'shift_id': s['id'],
        'shift_name': s['name'],
        'start_time': s['start_time'],
        'check_in_at': inAt.toUtc().toIso8601String(),
        'check_out_at': outAt.toUtc().toIso8601String(),
        'late_minutes': late,
        'early_leave_minutes': 0,
      });
    }
    _sortBy(rows, ['work_date', 'start_time', 'employee_code']);
    return rows;
  }

  static Map<String, dynamic> _salary(Map<String, String> q, Map<String, dynamic>? me) {
    final uid = _userFilter(q, me);
    final rows = <Map<String, dynamic>>[];
    var total = 0;
    for (final p in _plan()) {
      final off = p['off'] as int;
      if (off >= 0) continue;
      final u = p['user'] as Map<String, dynamic>;
      final s = p['shift'] as Map<String, dynamic>;
      if (uid != null && u['id'] != uid) continue;
      if (!_inRange(p['date'] as String, q)) continue;
      final minutes = (_hour(s['end_time'] as String) - _hour(s['start_time'] as String)) * 60 - (p['late'] as int);
      var amount = ((u['hourly_rate'] as int) * minutes / 60).round();
      var note = 'Tự tính: ${minutes ~/ 60} giờ ${minutes % 60} phút';
      if (u['id'] == 2 && off == -2) {
        amount += 50000; // một lần quản lý sửa tay, giống seed.sql
        note = 'Thưởng chuyên cần';
      }
      total += amount;
      rows.add({
        'user_id': u['id'],
        'employee_code': u['employee_code'],
        'full_name': u['full_name'],
        'work_date': p['date'],
        'amount': amount,
        'note': note,
      });
    }
    _sortBy(rows, ['work_date', 'employee_code']);
    return {'from': q['from'], 'to': q['to'], 'days': rows, 'total': total};
  }

  /// Bảng chấm công trực tiếp: những ca của hôm nay đã bắt đầu (theo giờ của máy).
  static Map<String, dynamic> _live() {
    final now = DateTime.now();
    final today = _dayOffset(0);
    final rows = <Map<String, dynamic>>[];
    var scheduled = 0;
    var n = 0;
    for (final p in _plan()) {
      if ((p['off'] as int) != 0) continue;
      scheduled++;
      n++;
      final u = p['user'] as Map<String, dynamic>;
      final s = p['shift'] as Map<String, dynamic>;
      final late = p['late'] as int;
      final inAt = DateTime(today.year, today.month, today.day, _hour(s['start_time'] as String), late);
      final outAt = DateTime(today.year, today.month, today.day, _hour(s['end_time'] as String));
      if (now.isBefore(inAt)) continue;
      rows.add({
        'id': n,
        'employee_code': u['employee_code'],
        'full_name': u['full_name'],
        'shift_id': s['id'],
        'shift_name': s['name'],
        'check_in_at': inAt.toUtc().toIso8601String(),
        'check_out_at': now.isAfter(outAt) ? outAt.toUtc().toIso8601String() : null,
        'late_minutes': late,
        'early_leave_minutes': 0,
      });
    }
    rows.sort((a, b) => (b['check_in_at'] as String).compareTo(a['check_in_at'] as String));
    return {
      'date': ymd(today),
      'server_time': now.toUtc().toIso8601String(),
      'scheduled': scheduled,
      'checked_in': rows.length,
      'checked_out': rows.where((r) => r['check_out_at'] != null).length,
      'records': rows,
    };
  }

  /// Luôn có mã QR để xem giao diện, kể cả ngoài giờ ca (bản thật chỉ phát mã trong giờ ca).
  static Map<String, dynamic> _qr() {
    final now = DateTime.now();
    final minutes = now.hour * 60 + now.minute;
    final active = shifts.where((s) {
      final start = _hour(s['start_time'] as String) * 60;
      final end = _hour(s['end_time'] as String) * 60;
      return minutes >= start - 30 && minutes <= end + 120;
    }).toList();
    return {
      'active_shifts': active.isEmpty ? [shifts[0]] : active,
      'token': 'ATT1.00000000.GIAODIENMAU',
      'refresh_in': 25,
      'server_time': now.toUtc().toIso8601String(),
    };
  }

  /// Quét lần lẻ là chấm công vào (đi muộn 5 phút), lần chẵn là chấm công ra (về sớm 10 phút).
  static Map<String, dynamic> _scan(Map<String, dynamic>? me) {
    _scans++;
    final checkIn = _scans.isOdd;
    return {
      'action': checkIn ? 'check_in' : 'check_out',
      'shift': {'id': 1, 'name': 'Ca sáng'},
      'late_minutes': checkIn ? 5 : 0,
      'early_leave_minutes': checkIn ? 0 : 10,
      'employee': {'employee_code': me?['employee_code'], 'full_name': me?['full_name']},
      'at': DateTime.now().toUtc().toIso8601String(),
    };
  }
}
