import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_details_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'home_parity_test.dart' show parityFixture;

void main() {
  testWidgets('help carries the completed journey and receipt into support', (
    tester,
  ) async {
    final f = parityFixture('completed');
    addTearDown(f.api.dispose);
    await tester.binding.setSurfaceSize(const Size(430, 1500));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: TripDetailsPage(client: f.api, reservationId: 'seat'),
      ),
    );
    await tester.pumpAndSettle();
    final help = find.text('Get help with this trip');
    await tester.ensureVisible(help);
    await tester.tap(help);
    await tester.pumpAndSettle();
    final summary = tester
        .widget<SelectableText>(find.byType(SelectableText))
        .data!;
    expect(summary, contains('Adenta to Airport City'));
    expect(summary, contains('6:30 AM GMT'));
    expect(summary, contains('Receipt 00000000-0000-4000-8000-000000000001'));
    expect(find.text('Email support'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
