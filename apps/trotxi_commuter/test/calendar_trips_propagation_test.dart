import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/reservation_trips_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'commute_calendar_test.dart' show fixture, journey;
import 'replacement_fixture.dart';

void main() {
  for (final viaReport in [false, true]) {
    for (final outcome in ['confirmed', 'unseated']) {
      testWidgets(
        'Trips reflects $outcome via ${viaReport ? 'report' : 'calendar'}',
        (tester) async {
          final f = fixture();
          addTearDown(f.api.dispose);
          var changed = false;
          final now = DateTime.now().toUtc();
          final day =
              '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
          Map<String, Object?> row() => {
            ...journey(
              'seat',
              changed && outcome == 'unseated' ? 'unseated' : 'pending',
              day: day,
            ),
            'journeyConfirmed': changed && outcome == 'confirmed',
          };
          f.reply = (r) {
            if (r.path == '/v1/me/reservation-decisions') {
              changed = true;
              return jsonResponse({
                'data': {'reservation': row(), 'pass': null},
              });
            }
            if (r.path == '/v1/me/reservations') {
              return jsonResponse(page([row()]));
            }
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
              home: ReservationTripsTab(client: f.api),
            ),
          );
          await tester.pumpAndSettle();
          Future<void> tapText(String text) async {
            final target = text == 'Awaiting confirmation' && viaReport
                ? find.text(text).last
                : find.text(text);
            await tester.scrollUntilVisible(
              target,
              150,
              scrollable: find.byType(Scrollable).first,
            );
            await tester.ensureVisible(find.text(text).last);
            await tester.pumpAndSettle();
            await tester.tap(find.text(text).last);
            await tester.pumpAndSettle();
          }

          await tapText('Commute calendar');
          final readOnlyCount = f.requests
              .where((r) => r.path == '/v1/me/reservations')
              .length;
          await tester.pageBack();
          await tester.pumpAndSettle();
          expect(
            f.requests.where((r) => r.path == '/v1/me/reservations').length,
            readOnlyCount,
          );
          await tapText('Commute calendar');
          if (viaReport) await tapText('View report');
          await tapText('Awaiting confirmation');
          await tapText('Review and confirm ride');
          await tapText('Confirm ride');
          expect(changed, isTrue);
          await tester.pageBack();
          await tester.pumpAndSettle();
          if (viaReport) {
            await tester.pageBack();
            await tester.pumpAndSettle();
          }
          final beforeReturn = f.requests
              .where((r) => r.path == '/v1/me/reservations')
              .length;
          await tester.pageBack();
          await tester.pumpAndSettle();
          expect(
            f.requests.where((r) => r.path == '/v1/me/reservations').length,
            beforeReturn + 2,
          );
          expect(find.text('Awaiting confirmation'), findsNothing);
          if (outcome == 'confirmed') {
            expect(find.text('CONFIRMED'), findsOneWidget);
          } else {
            expect(find.text('No upcoming trips'), findsOneWidget);
            await tapText('History');
            expect(find.text('Unseated'), findsOneWidget);
          }
          expect(tester.takeException(), isNull);
          await tester.pumpWidget(const SizedBox());
        },
      );
    }
  }
}
