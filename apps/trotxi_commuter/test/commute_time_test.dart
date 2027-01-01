import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Payments/payment_time.dart';

void main() {
  test('schedule clock labels preserve wall time across noon and midnight', () {
    expect(commuteTime('00:00'), '12:00 AM');
    expect(commuteTime('06:05'), '6:05 AM');
    expect(commuteTime('12:00'), '12:00 PM');
    expect(commuteTime('17:30'), '5:30 PM');
    expect(commuteTime('23:59'), '11:59 PM');
    expect(commuteTime('24:00'), 'Time unavailable');
    expect(commuteTime(''), 'Time unavailable');
  });

  test('payment time follows the Ghana calendar across midnight', () {
    final at = DateTime.parse('2027-01-01T01:05:00+02:00');
    expect(paymentTime(at), '31 Dec 2026');
    expect(paymentTime(at, withTime: true), '31 Dec 2026, 11:05 PM');
  });

  testWidgets('the 12-hour picker keeps the selected evening time', (
    tester,
  ) async {
    TimeOfDay? selected;
    tester.platformDispatcher.alwaysUse24HourFormatTestValue = true;
    addTearDown(tester.platformDispatcher.clearAlwaysUse24HourTestValue);
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) {
            return TextButton(
              onPressed: () async {
                selected = await pickCommuteTime(
                  context,
                  const TimeOfDay(hour: 17, minute: 30),
                );
              },
              child: const Text('Pick time'),
            );
          },
        ),
      ),
    );
    await tester.tap(find.text('Pick time'));
    await tester.pumpAndSettle();
    expect(find.text('PM'), findsOneWidget);
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    expect(selected, const TimeOfDay(hour: 17, minute: 30));
    expect(clockLabel(selected!), '5:30 PM');
  });
}
