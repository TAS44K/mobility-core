import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/reservation_trips_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'figma_home_test.dart' show homeFixture;

void main() {
  for (final dark in [true, false]) {
    testWidgets('featured date is legible on the trip card (dark $dark)', (
      t,
    ) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      await t.pumpWidget(
        MaterialApp(
          theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
          home: ReservationTripsTab(client: f.api),
        ),
      );
      await t.pumpAndSettle();
      final date = find.textContaining(RegExp(r'^[A-Z]{3} · [0-9]')).first;
      final fg = t.widget<Text>(date).style!.color!;
      final bg = t
          .widgetList<DecoratedBox>(
            find.ancestor(of: date, matching: find.byType(DecoratedBox)),
          )
          .map((w) => w.decoration)
          .whereType<BoxDecoration>()
          .map((d) => d.color)
          .whereType<Color>()
          .first;
      final values = [fg.computeLuminance(), bg.computeLuminance()]..sort();
      expect(
        (values.last + .05) / (values.first + .05),
        greaterThanOrEqualTo(4.5),
      );
    });
  }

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
    expect(find.text('6:30 AM · Going'), findsOneWidget);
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
