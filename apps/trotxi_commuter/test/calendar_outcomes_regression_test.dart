import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/commute_calendar_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'commute_calendar_test.dart' show fixture, journey;
import 'replacement_fixture.dart';

void main() {
  testWidgets('monthly report keeps eight distinct rider outcomes', (
    tester,
  ) async {
    final f = fixture();
    addTearDown(f.api.dispose);
    f.reply = (r) => jsonResponse(
      page([
        journey('pending', 'pending'),
        {...journey('confirmed', 'pending'), 'journeyConfirmed': true},
        journey('onboard', 'boarded', tripStatus: 'active'),
        journey('completed', 'boarded', tripStatus: 'completed'),
        journey('missed', 'no_show'),
        journey('rider-cancelled', 'declined'),
        journey('operator-cancelled', 'operator_cancelled'),
        journey('unseated', 'unseated'),
      ]),
    );
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: CommuteCalendarPage(
          client: f.api,
          now: () => DateTime.utc(2026, 11, 28),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('View report'),
      200,
      scrollable: find.byType(Scrollable).first,
      maxScrolls: 40,
    );
    await tester.ensureVisible(find.text('View report'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('View report'));
    await tester.pumpAndSettle();
    for (final label in [
      'Awaiting confirmation',
      'Confirmed',
      'On board',
      'Completed',
      'Missed',
      'Not travelling',
      'Cancelled by operator',
      'Unseated',
    ]) {
      expect(find.text(label), findsWidgets);
    }
    expect(find.text('1'), findsNWidgets(8));
    expect(f.requests, hasLength(1));
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets('Ghana UTC leap day uses complete valid month', (tester) async {
    final f = fixture();
    addTearDown(f.api.dispose);
    f.reply = (r) => jsonResponse(page([]));
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: CommuteCalendarPage(
          client: f.api,
          now: () => DateTime.parse('2028-03-01T00:30:00+01:00'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(f.requests.single.queryParameters['fromDate'], '2028-02-01');
    expect(f.requests.single.queryParameters['toDate'], '2028-02-29');
    expect(find.text('February 2028'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
