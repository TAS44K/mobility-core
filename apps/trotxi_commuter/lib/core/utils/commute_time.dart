import 'package:flutter/material.dart';

/// A schedule time is already a Ghana wall clock, not an instant to convert.
/// Keep the server's HH:mm value for sorting, matching and submission.
String commuteTime(String value) {
  final parts = value.split(':');
  final hour = int.tryParse(parts.first);
  final minute = parts.length > 1 ? int.tryParse(parts[1]) : null;
  if (hour == null ||
      hour < 0 ||
      hour > 23 ||
      minute == null ||
      minute < 0 ||
      minute > 59) {
    return 'Time unavailable';
  }
  return clockLabel(TimeOfDay(hour: hour, minute: minute));
}

String clockLabel(TimeOfDay time) =>
    "${time.hourOfPeriod == 0 ? 12 : time.hourOfPeriod}:${time.minute.toString().padLeft(2, '0')} ${time.period == DayPeriod.am ? 'AM' : 'PM'}";

Future<TimeOfDay?> pickCommuteTime(
  BuildContext context,
  TimeOfDay initialTime,
) => showTimePicker(
  context: context,
  initialTime: initialTime,
  builder: (context, child) => MediaQuery(
    data: MediaQuery.of(context).copyWith(alwaysUse24HourFormat: false),
    child: child!,
  ),
);
