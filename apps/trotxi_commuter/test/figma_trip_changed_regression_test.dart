import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/reservation_trips_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'figma_home_test.dart' show homeFixture, reservation;
import 'replacement_fixture.dart';

void main() {
  testWidgets(
    'review: changed trip allocation does not retain old stops after failed detail',
    (tester) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      final original = f.reply;
      bool reassigned = false;
      f.reply = (r) {
        if (reassigned && r.path == '/v1/me/reservations') {
          return jsonResponse(
            page([
              {...reservation(), 'tripId': 'new-trip', 'version': 2},
            ]),
          );
        }
        if (reassigned && r.path == '/v1/me/reservations/seat') {
          return jsonResponse({
            'error': {'code': 'unavailable', 'message': 'Try again'},
          }, 503);
        }
        return original(r);
      };
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: ReservationTripsTab(client: f.api),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Pickup · Adenta'), findsOneWidget);
      reassigned = true;
      final refresh = tester.state<RefreshIndicatorState>(
        find.byType(RefreshIndicator),
      );
      refresh.show();
      await tester.pumpAndSettle();
      expect(find.text('Pickup · Adenta'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );
}
