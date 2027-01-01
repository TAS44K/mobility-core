import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart';

final _wholeUnits = NumberFormat.decimalPattern('en_US');

/// Keep minor units exact, including the last two digits on large amounts.
String formatMoney(int minor, {String currency = 'GHS'}) {
  final amount = minor.abs();
  final fraction = (amount % 100).toString().padLeft(2, '0');
  return '$currency ${minor < 0 ? '-' : ''}${_wholeUnits.format(amount ~/ 100)}.$fraction';
}

extension MoneyFormat on Money {
  String get formatted => formatMoney(amountMinor, currency: currency.name);
}
