import 'package:flutter/material.dart';

import '../../core/util.dart';

TimeOfDay parseHm(String hm) {
  final p = hm.split(':');
  return TimeOfDay(hour: int.parse(p[0]), minute: int.parse(p[1]));
}

String fmtHm(TimeOfDay t) => '${two(t.hour)}:${two(t.minute)}';

/// Chọn giờ theo định dạng 24 giờ.
Future<TimeOfDay?> pickTime24(BuildContext context, TimeOfDay initial, {String? help}) {
  return showTimePicker(
    context: context,
    initialTime: initial,
    helpText: help,
    builder: (ctx, child) => MediaQuery(
      data: MediaQuery.of(ctx).copyWith(alwaysUse24HourFormat: true),
      child: child!,
    ),
  );
}
