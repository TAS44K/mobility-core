import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Trips/commute_calendar_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_receipt_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'replacement_fixture.dart';

Map<String, Object?> journey(
  String id,
  String status, {
  String day = '2026-11-28',
  String? tripStatus,
}) => {
  'id': id,
  'tripId': 'trip-$id',
  'travelDate': day,
  'direction': 'outbound',
  'status': status,
  'tripStatus': tripStatus,
  'source': 'confirmation',
  'pickupOccurrenceId': 'pickup',
  'dropoffOccurrenceId': 'dropoff',
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};
Fixture fixture() {
  final f = Fixture();
  f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
  return f;
}

Future<void> mount(
  WidgetTester tester,
  Fixture f, {
  bool dark = true,
  double scale = 1,
  Size size = const Size(390, 844),
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    MaterialApp(
      theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(
          context,
        ).copyWith(textScaler: TextScaler.linear(scale)),
        child: child!,
      ),
      home: CommuteCalendarPage(
        client: f.api,
        now: () => DateTime.utc(2026, 11, 28),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('calendar reads the whole month, follows pages and never polls', (
    tester,
  ) async {
    final f = fixture();
    addTearDown(f.api.dispose);
    f.reply = (r) => jsonResponse(
      r.queryParameters['cursor'] == null
          ? page([
              journey('complete', 'boarded', tripStatus: 'completed'),
            ], 'next')
          : page([journey('missed', 'no_show')]),
    );
    await mount(tester, f);
    expect(f.requests, hasLength(2));
    for (final request in f.requests) {
      expect(request.queryParameters['fromDate'], '2026-11-01');
      expect(request.queryParameters['toDate'], '2026-11-30');
      expect(request.method, 'GET');
    }
    expect(find.text('Completed'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Missed'),
      120,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Missed'), findsOneWidget);
    await tester.pump(const Duration(minutes: 2));
    expect(f.requests, hasLength(2));
    await tester.scrollUntilVisible(
      find.text('View report'),
      180,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.tap(find.text('View report'));
    await tester.pumpAndSettle();
    expect(find.text('November report'), findsOneWidget);
    expect(find.textContaining('not a billing statement'), findsOneWidget);
    expect(find.text('Completed'), findsWidgets);
    expect(f.requests, hasLength(2));
    await tester.scrollUntilVisible(
      find.text('Receipt'),
      180,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Receipt'));
    await tester.pumpAndSettle();
    expect(find.byType(TripReceiptPage), findsOneWidget);
    expect(f.requests.last.path, '/v1/me/reservations/complete');
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'newer month wins when an older calendar request completes late',
    (tester) async {
      final f = fixture();
      addTearDown(f.api.dispose);
      final pending = Completer<ResponseBody>();
      f.reply = (r) => r.queryParameters['fromDate'] == '2026-11-01'
          ? pending.future
          : jsonResponse(page([journey('dec', 'reserved', day: '2026-12-01')]));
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
      await tester.pump();
      await tester.tap(find.byTooltip('Next month'));
      await tester.pumpAndSettle();
      expect(find.text('December 2026'), findsOneWidget);
      expect(find.text('Confirmed'), findsOneWidget);
      pending.complete(jsonResponse(page([journey('old', 'no_show')])));
      await tester.pumpAndSettle();
      expect(find.text('Missed'), findsNothing);
      expect(find.text('Confirmed'), findsOneWidget);
      expect(find.text('December 2026'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'month errors have explicit retry and no invented calendar entries',
    (tester) async {
      final f = fixture();
      addTearDown(f.api.dispose);
      var failing = true;
      f.reply = (r) => failing
          ? jsonResponse({
              'error': {
                'code': 'unavailable',
                'message': 'Calendar unavailable',
              },
            }, 503)
          : jsonResponse(page([]));
      await mount(tester, f);
      expect(find.text('Calendar unavailable'), findsOneWidget);
      expect(find.text('View report'), findsNothing);
      failing = false;
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.text('No journeys recorded for this day.'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('0 recorded journeys'),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('0 recorded journeys'), findsOneWidget);
      expect(f.requests, hasLength(2));
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final dark in [false, true]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets('calendar and report fit 320px dark=$dark scale=$scale', (
        tester,
      ) async {
        final f = fixture();
        addTearDown(f.api.dispose);
        f.reply = (r) => jsonResponse(
          page([
            journey('complete', 'boarded', tripStatus: 'completed'),
            journey('active', 'boarded', tripStatus: 'active'),
            journey('cancelled', 'operator_cancelled'),
          ]),
        );
        await mount(
          tester,
          f,
          dark: dark,
          scale: scale,
          size: const Size(320, 720),
        );
        expect(tester.takeException(), isNull);
        final date = find.byKey(const ValueKey('calendar-day-28'));
        await tester.scrollUntilVisible(
          date,
          150,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();
        expect(tester.getSize(date).width, greaterThanOrEqualTo(44));
        await tester.scrollUntilVisible(
          find.text('View report'),
          180,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(find.text('View report'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('View report'));
        await tester.pumpAndSettle();
        expect(find.text('On board'), findsWidgets);
        expect(find.text('Cancelled by operator'), findsWidgets);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
