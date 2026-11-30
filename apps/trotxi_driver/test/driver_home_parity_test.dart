import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Notifications/pages/notifications_page.dart';
import 'package:trotxi_driver/Presentations/Today/widgets/location_status.dart';
import 'package:trotxi_driver/Presentations/Today/widgets/next_run_card.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/state/driver_notifications.dart';
import 'package:trotxi_driver/data/trips_repository.dart';
import 'support/replacement_client.dart';

class _EmptyTrips extends TripsRepository {
  _EmptyTrips() : super(client: replacementClient(authenticate: false));
  @override
  Future<List<DriverRun>> myRuns({
    String? date,
    String? from,
    String? to,
  }) async => [];
}

void main() {
  testWidgets('notifications opens a usable schedule with a back button', (
    tester,
  ) async {
    final alerts = DriverNotifications(
      api: replacementClient(authenticate: false),
      refresh: () async {},
    );
    addTearDown(alerts.dispose);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<DriverNotifications>.value(value: alerts),
          Provider<TripsRepository>.value(value: _EmptyTrips()),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const DriverNotificationsPage(),
        ),
      ),
    );
    await tester.tap(find.text('View schedule'));
    await tester.pumpAndSettle();
    expect(find.text('Schedule'), findsOneWidget);
    expect(find.byType(BackButton), findsOneWidget);
    expect(find.text('Nothing assigned on this day.'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.text('Notifications'), findsOneWidget);
  });

  for (final dark in [false, true]) {
    testWidgets(
      'idle GPS status stays off in ${dark ? 'dark' : 'light'} mode',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
            home: const Scaffold(body: TodayLocationStatus()),
          ),
        );
        expect(find.text('Location sharing is off'), findsOneWidget);
        expect(find.text('OFF'), findsOneWidget);
        expect(find.text('Location sharing live'), findsNothing);
        expect(
          find.text('Location is shared only during an active trip.'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
      },
    );
  }

  testWidgets(
    'leading card does not invent headcounts or skip pre-trip review',
    (tester) async {
      tester.view.physicalSize = const Size(320, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      var reviews = 0;
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: Scaffold(
            body: SingleChildScrollView(
              child: MediaQuery(
                data: const MediaQueryData(textScaler: TextScaler.linear(2)),
                child: NextRunCard(
                  run: DriverRun(
                    id: 'trip',
                    routeId: 'route',
                    routeName: 'Madina – Circle',
                    scheduledAt: DateTime.utc(2026, 11, 30, 6),
                    status: RunStatus.scheduled,
                  ),
                  onPrimary: () {
                    reviews++;
                  },
                ),
              ),
            ),
          ),
        ),
      );
      expect(find.textContaining('booked'), findsNothing);
      expect(find.textContaining('riders'), findsNothing);
      await tester.ensureVisible(find.text('Start trip'));
      await tester.tap(find.text('Start trip'));
      expect(reviews, 1);
      expect(tester.takeException(), isNull);
    },
  );
}
