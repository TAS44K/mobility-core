import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/commute_calendar_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'commute_calendar_test.dart' show fixture, journey;
import 'replacement_fixture.dart';

void main() {
  testWidgets('report propagates confirmation back to calendar', (
    tester,
  ) async {
    final f = fixture();
    addTearDown(f.api.dispose);
    bool confirmed = false;
    Map<String, Object?> row() => {
      ...journey('seat', 'pending'),
      'journeyConfirmed': confirmed,
    };
    f.reply = (r) {
      if (r.path == '/v1/me/reservation-decisions') {
        confirmed = true;
        return jsonResponse({
          'data': {'reservation': row(), 'pass': null},
        });
      }
      if (r.path == '/v1/me/reservations') return jsonResponse(page([row()]));
      if (r.path == '/v1/me/reservations/seat') {
        return jsonResponse({
          'data': {
            'reservation': row(),
            'route': null,
            'trip': null,
            'pickupStop': null,
            'dropoffStop': null,
          },
        });
      }
      return jsonResponse({
        'error': {'code': 'not_found', 'message': 'No fixture'},
      }, 404);
    };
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
      150,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(find.text('View report'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('View report'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Awaiting confirmation').last,
      150,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(find.text('Awaiting confirmation').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Awaiting confirmation').last);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Review and confirm ride'),
      150,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(find.text('Review and confirm ride'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Review and confirm ride'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Confirm ride'),
      150,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(find.text('Confirm ride'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm ride'));
    await tester.pumpAndSettle();
    expect(confirmed, isTrue);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('Confirmed'), findsWidgets);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('Confirmed'), findsOneWidget);
    expect(find.text('Awaiting confirmation'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });
}
