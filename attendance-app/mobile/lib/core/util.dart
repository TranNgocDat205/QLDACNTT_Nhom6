import 'package:flutter/material.dart';

String two(int n) => n.toString().padLeft(2, '0');
String ymd(DateTime d) => '${d.year}-${two(d.month)}-${two(d.day)}';

DateTime parseYmd(String s) {
  final p = s.split('-').map(int.parse).toList();
  return DateTime(p[0], p[1], p[2]);
}

const _weekdays = ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật'];
String weekdayOf(DateTime d) => _weekdays[d.weekday - 1];
String dayLabel(String ymdStr) {
  final d = parseYmd(ymdStr);
  return '${weekdayOf(d)}, ${two(d.day)}/${two(d.month)}/${d.year}';
}

/// 300000 -> "300.000 ₫"
String fmtVnd(int v) {
  final s = v.abs().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
    b.write(s[i]);
  }
  return '${v < 0 ? '-' : ''}$b ₫';
}

/// Giờ:phút theo múi giờ của điện thoại, từ chuỗi ISO UTC của server.
String hm(String? iso) {
  if (iso == null) return '--:--';
  final d = DateTime.parse(iso).toLocal();
  return '${two(d.hour)}:${two(d.minute)}';
}

String monthStart(DateTime d) => ymd(DateTime(d.year, d.month, 1));
String monthEnd(DateTime d) => ymd(DateTime(d.year, d.month + 1, 0));
String monthLabel(DateTime d) => 'Tháng ${d.month}/${d.year}';

void showMessage(BuildContext context, Object message, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      content: Text(message.toString()),
      backgroundColor: error ? Theme.of(context).colorScheme.error : null,
    ));
}

/// Tải dữ liệu bất đồng bộ, có kéo để làm mới và nút thử lại khi lỗi.
/// Muốn tải lại với tham số khác, đặt `key` khác cho widget này.
class Loader<T> extends StatefulWidget {
  const Loader({super.key, required this.load, required this.builder});
  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;

  @override
  State<Loader<T>> createState() => _LoaderState<T>();
}

class _LoaderState<T> extends State<Loader<T>> {
  late Future<T> _future = widget.load();

  Future<void> _reload() async {
    final f = widget.load();
    setState(() => _future = f);
    try {
      await f;
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<T>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snap.hasError) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(snap.error.toString(), textAlign: TextAlign.center),
                const SizedBox(height: 12),
                FilledButton(onPressed: _reload, child: const Text('Thử lại')),
              ]),
            ),
          );
        }
        return widget.builder(context, snap.data as T, _reload);
      },
    );
  }
}

/// Ép danh sách JSON (List<dynamic>) thành List<Map<String, dynamic>>.
List<Map<String, dynamic>> maps(Object? list) =>
    (list as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
