import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/reservation_trips_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'figma_home_test.dart' show homeFixture;

void main() {
  testWidgets('featured trip loads one real detail and does not poll', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: ReservationTripsTab(client: f.api),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Adenta to Airport City'), findsOneWidget);
    expect(find.text('Pickup · Adenta'), findsOneWidget);
    expect(find.text('Drop-off · Airport City'), findsOneWidget);
    expect(find.text('6:30 AM · Morning commute'), findsOneWidget);
    final reads = f.requests
        .where((r) => r.path == '/v1/me/reservations/seat')
        .length;
    expect(reads, 1);
    await tester.pump(const Duration(minutes: 2));
    expect(
      f.requests.where((r) => r.path == '/v1/me/reservations/seat').length,
      reads,
    );
    expect(f.requests.where((r) => r.method != 'GET'), isEmpty);
    await tester.pumpWidget(const SizedBox());
  });
}
