import 'package:intl/intl.dart';

/// Payment events are instants. Render them in Ghana time on every device.
/// Calendar-only service dates and exclusive coverage ends stay separate.
String paymentTime(DateTime instant, {bool withTime = false}) {
  final pattern = withTime ? 'd MMM y, HH:mm' : 'd MMM y';
  return '${DateFormat(pattern).format(instant.toUtc())} GMT';
}
