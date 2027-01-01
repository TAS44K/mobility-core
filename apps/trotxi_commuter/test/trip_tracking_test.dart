import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/departures_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/trip_tracking_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_map/trotxi_map.dart';
import 'replacement_fixture.dart';

Map<String, Object?> tripRow(String id) => {
  'id': id,
  'departureId': 'departure',
  'patternId': 'outbound',
  'serviceDate': '2026-09-16',
  'runNumber': 1,
  'routeId': 'route',
  'patternVersionId': 'version',
  'direction': 'outbound',
  'scheduledAt': '2026-09-17T00:15:00Z',
  'status': 'active',
  'vehicleLabel': 'Bus A',
};
Map<String, Object?> liveRow({int age = 20, String state = 'live'}) => {
  'trip': tripRow('trip'),
  'tripId': 'trip',
  'patternVersionId': 'version',
  'geometryId': null,
  'riderPickupOccurrenceId': 'pickup',
  'state': state,
  'position': {
    'location': {'latitude': 5.6, 'longitude': -.1},
    'capturedAt': timestamp,
    'receivedAt': timestamp,
    'ageSeconds': age,
  },
  'etas': [
    {
      'stopOccurrenceId': 'pickup',
      'durationSeconds': 180,
      'distanceMeters': 1000,
      'basis': 'fallback',
    },
  ],
  'serverTime': timestamp,
};
void main() {
  test('tracking polling backs off until a trip can provide live movement', () {
    expect(
      tripTrackingPollDelay(
        LiveTripStateEnum.notStarted,
        const Duration(seconds: 15),
      ),
      isNull,
    );
    expect(
      tripTrackingPollDelay(
        LiveTripStateEnum.awaitingFix,
        const Duration(seconds: 15),
      ),
      const Duration(seconds: 30),
    );
    expect(
      tripTrackingPollDelay(
        LiveTripStateEnum.live,
        const Duration(seconds: 15),
      ),
      const Duration(seconds: 15),
    );
  });

  test('tracking polling is staggered around the target interval', () {
    const interval = Duration(seconds: 15);

    expect(
      jitterTripTrackingDelay(interval, sample: 0),
      const Duration(seconds: 12),
    );
    expect(jitterTripTrackingDelay(interval, sample: .5), interval);
    expect(
      jitterTripTrackingDelay(interval, sample: 1),
      const Duration(seconds: 18),
    );
  });

  test('rate-limit jitter never schedules before Retry-After', () {
    const retryAfter = Duration(seconds: 15);

    expect(
      jitterTripTrackingDelay(retryAfter, sample: 0, notBefore: true),
      retryAfter,
    );
    expect(
      jitterTripTrackingDelay(retryAfter, sample: .5, notBefore: true),
      const Duration(milliseconds: 16500),
    );
    expect(
      jitterTripTrackingDelay(retryAfter, sample: 1, notBefore: true),
      const Duration(seconds: 18),
    );
  });

  test('trip camera keeps an Accra commuter corridor at route scale', () {
    final camera = routeCamera(const [
      LatLng(5.569607, -0.213256),
      LatLng(5.675362, -0.173796),
    ], const Size(382, 320));

    expect(camera.target.latitude, closeTo(5.6224845, .000001));
    expect(camera.target.longitude, closeTo(-.193526, .000001));
    expect(camera.zoom, greaterThan(10));
    expect(camera.zoom, lessThan(11));
  });

  test(
    'commuter excludes transitive location permissions and has no iOS location prompt',
    () {
      final manifest = File(
        'android/app/src/main/AndroidManifest.xml',
      ).readAsStringSync();
      for (final permission in [
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
        'ACCESS_BACKGROUND_LOCATION',
      ]) {
        expect(
          manifest,
          contains(
            'android:name="android.permission.$permission" tools:node="remove"',
          ),
        );
      }
      expect(
        File('ios/Runner/Info.plist').readAsStringSync(),
        isNot(contains('NSLocation')),
      );
      expect(
        File('../trotxi_map/lib/src/trotxi_map_view.dart').readAsStringSync(),
        contains('myLocationEnabled: false'),
      );
    },
  );
  late Fixture f;
  late int status, age;
  late String state;
  Future<void> drain(
    WidgetTester tester,
    Future<void> Function() action,
  ) async {
    await tester.runAsync(() async {
      await action();
      for (var i = 0; i < 100; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
        await tester.pump();
        if (find.byType(LinearProgressIndicator).evaluate().isEmpty) break;
      }
    });
    await tester.pump();
  }

  Future<void> pump(
    WidgetTester tester, {
    bool catalogue = false,
    Duration interval = const Duration(seconds: 5),
  }) async {
    status = 200;
    age = 20;
    state = 'live';
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.binding.setSurfaceSize(const Size(430, 1000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await drain(tester, () async {
      f = Fixture();
      await f.signedIn();
      f.reply = (o) {
        if (o.path.endsWith('/live')) {
          return status == 200
              ? jsonResponse({'data': liveRow(age: age, state: state)})
              : jsonResponse({
                  'error': {'code': 'not_found', 'message': 'Not found'},
                }, status);
        }
        if (o.path == '/v1/trips/trip') {
          return jsonResponse({'data': tripRow('trip')});
        }
        if (o.path == '/v1/trips') {
          return jsonResponse(
            page([
              tripRow(o.queryParameters['cursor'] == null ? 'one' : 'two'),
            ], o.queryParameters['cursor'] == null ? 'next' : null),
          );
        }
        if (o.path == '/v1/routes') return jsonResponse(page([]));
        if (o.path == '/v1/route-patterns/outbound/versions/version') {
          return jsonResponse({
            'data': {
              'id': 'version',
              'patternId': 'outbound',
              'revision': 1,
              'state': 'published',
              'effectiveFrom': '2026-09-01',
              'effectiveTo': null,
              'geometryId': null,
              'editToken': 'version:1',
              'createdAt': timestamp,
              'updatedAt': timestamp,
              'version': 1,
              'stops': [
                {
                  'id': 'first',
                  'stopId': 'stop',
                  'ordinal': 1,
                  'name': 'Circle',
                  'location': {'latitude': 5.6, 'longitude': -.1},
                },
              ],
            },
          });
        }
        return jsonResponse({
          'error': {'code': 'not_found', 'message': 'Not found'},
        }, 404);
      };
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: catalogue
              ? Scaffold(body: DeparturesTab(client: f.api))
              : TripTrackingPage(
                  client: f.api,
                  tripId: 'trip',
                  pollInterval: interval,
                ),
        ),
      );
    });
  }

  Future<void> refresh(WidgetTester tester) async {
    await tester.ensureVisible(find.text('Check latest location'));
    await drain(tester, () => tester.tap(find.text('Check latest location')));
  }

  Future<void> finish(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    f.api.dispose();
    await tester.pump();
  }

  testWidgets(
    'catalogue follows pages and displays service day separately from midnight delay',
    (tester) async {
      await pump(tester, catalogue: true);
      expect(
        find.text('Bus A', findRichText: true),
        findsNothing,
      ); // Label lives with timing, not seat proof.
      expect(find.textContaining('Departs 17 Sep, 12:15 AM'), findsNWidgets(2));
      expect(find.textContaining('Service day 16 Sep'), findsNWidgets(2));
      expect(find.textContaining('In progress'), findsNWidgets(2));
      final reads = f.requests.where((r) => r.path == '/v1/trips').toList();
      expect(reads, hasLength(2));
      expect(
        reads[0].queryParameters['fromDate'],
        reads[1].queryParameters['fromDate'],
      );
      expect(
        reads[0].queryParameters['fromDate'],
        reads[0].queryParameters['toDate'],
      );
      expect(
        find.textContaining(
          'A seat is only yours after your ride is confirmed',
        ),
        findsOneWidget,
      );
      await finish(tester);
    },
  );
  testWidgets('standalone departures has a back button and readable context', (
    tester,
  ) async {
    final fixture = Fixture();
    addTearDown(fixture.api.dispose);
    await fixture.signedIn();
    fixture.reply = (request) {
      if (request.path == '/v1/trips' || request.path == '/v1/routes') {
        return jsonResponse(page([]));
      }
      return jsonResponse({
        'error': {'code': 'not_found', 'message': 'Unexpected route'},
      }, 404);
    };
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => DeparturesPage(client: fixture.api),
                ),
              ),
              child: const Text('Open routes'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open routes'));
    await tester.pumpAndSettle();
    expect(find.byType(BackButton), findsOneWidget);
    expect(find.text('Available trips'), findsOneWidget);
    expect(
      find.textContaining('A seat is only yours after your ride is confirmed'),
      findsOneWidget,
    );
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.text('Open routes'), findsOneWidget);
  });
  testWidgets('catalogue previews stops without requesting live bus access', (
    tester,
  ) async {
    await pump(tester, catalogue: true);
    await drain(tester, () async {
      await tester.tap(find.textContaining('Service day 16 Sep').first);
      await tester.pump();
    });
    expect(find.text('Route preview'), findsWidgets);
    expect(find.text('Circle'), findsOneWidget);
    expect(find.text('Plan this commute'), findsOneWidget);
    expect(find.text('Start'), findsOneWidget);
    expect(
      f.requests.where((request) => request.path.endsWith('/live')),
      isEmpty,
    );
    await finish(tester);
  });
  testWidgets(
    'missing tiles do not hide authorized ETA; rider location is never requested',
    (tester) async {
      await pump(tester);
      expect(find.text('Map unavailable'), findsOneWidget);
      expect(find.textContaining('~3 min'), findsWidgets);
      expect(find.textContaining('Live bus'), findsOneWidget);
      expect(
        find.textContaining('does not collect your location'),
        findsOneWidget,
      );
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
      await finish(tester);
    },
  );
  testWidgets(
    '404 after a successful read removes map, position and all predictions',
    (tester) async {
      await pump(tester);
      expect(find.textContaining('~3 min'), findsWidgets);
      status = 404;
      await refresh(tester);
      expect(find.textContaining('~3 min'), findsNothing);
      expect(find.textContaining('Live bus'), findsNothing);
      expect(find.text('Map unavailable'), findsNothing);
      expect(find.textContaining('current access'), findsOneWidget);
      await finish(tester);
    },
  );
  testWidgets(
    'stale position retains age but discards server ETA past 120 seconds',
    (tester) async {
      await pump(tester);
      age = 121;
      state = 'stale';
      await refresh(tester);
      expect(find.textContaining('Last known bus position'), findsOneWidget);
      expect(find.textContaining('~3 min'), findsNothing);
      expect(find.textContaining('too old'), findsOneWidget);
      await finish(tester);
    },
  );
  testWidgets(
    'background stops polling and clears position; resume reauthorizes',
    (tester) async {
      await pump(tester, interval: const Duration(milliseconds: 100));
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      expect(find.textContaining('Live bus'), findsNothing);
      final before = f.requests.length;
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 300)),
      );
      expect(f.requests.length, before);
      status = 404;
      await drain(tester, () async {
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
      });
      expect(f.requests.length, greaterThan(before));
      expect(find.textContaining('current access'), findsOneWidget);
      expect(find.textContaining('Live bus'), findsNothing);
      await finish(tester);
    },
  );
  testWidgets('hidden Home tracking stops reads and reauthorizes on return', (
    tester,
  ) async {
    await pump(tester, interval: const Duration(milliseconds: 100));
    Widget screen(bool active) => MaterialApp(
      theme: AppTheme.lightTheme,
      home: TripTrackingPage(
        client: f.api,
        tripId: 'trip',
        isActive: active,
        pollInterval: const Duration(milliseconds: 100),
      ),
    );
    await tester.pumpWidget(screen(false));
    await tester.pump();
    expect(find.textContaining('Live bus'), findsNothing);
    final before = f.requests.length;
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 300)),
    );
    expect(f.requests.length, before);
    status = 404;
    await drain(tester, () => tester.pumpWidget(screen(true)));
    expect(f.requests.length, greaterThan(before));
    expect(find.textContaining('Live bus'), findsNothing);
    await finish(tester);
  });

  testWidgets(
    'a pushed screen pauses tracking until the route is visible again',
    (tester) async {
      await pump(tester, interval: const Duration(milliseconds: 100));
      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.push(
        MaterialPageRoute<void>(
          builder: (_) => const Scaffold(body: Text('Another screen')),
        ),
      );
      await tester.pumpAndSettle();
      final before = f.requests.length;
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 300)),
      );
      expect(f.requests.length, before);
      status = 404;
      await drain(tester, () async {
        navigator.pop();
        await tester.pump(const Duration(milliseconds: 400));
      });
      expect(f.requests.length, greaterThan(before));
      expect(find.textContaining('Live bus'), findsNothing);
      await finish(tester);
    },
  );
  testWidgets(
    'a pending response across background cannot redraw or trigger overlapping reads',
    (tester) async {
      await pump(tester, interval: const Duration(milliseconds: 100));
      final entered = Completer<void>(), release = Completer<void>();
      final reply = f.reply;
      f.reply = (o) async {
        if (o.path.endsWith('/live')) {
          if (!entered.isCompleted) entered.complete();
          await release.future;
        }
        return reply(o);
      };
      final liveReadsBefore = f.requests
          .where((r) => r.path.endsWith('/live'))
          .length;
      await tester.runAsync(() async {
        await tester.tap(find.text('Check latest location'));
        for (var i = 0; i < 100 && !entered.isCompleted; i++) {
          await tester.pump();
          await Future<void>.delayed(const Duration(milliseconds: 10));
        }
        expect(
          entered.isCompleted,
          isTrue,
          reason: 'The blocked live request must actually start.',
        );
        await Future<void>.delayed(const Duration(milliseconds: 250));
        expect(
          f.requests.where((r) => r.path.endsWith('/live')).length,
          liveReadsBefore + 1,
          reason: 'A second poll must not overlap the blocked live request.',
        );
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      });
      await tester.pump();
      final before = f.requests.length;
      await tester.runAsync(() async {
        release.complete();
        await Future<void>.delayed(const Duration(milliseconds: 100));
      });
      await tester.pump();
      expect(
        f.requests.length,
        before,
      ); // No trip/geometry reads after invalidation.
      expect(find.textContaining('Live bus'), findsNothing);
      await finish(tester);
    },
  );
  testWidgets(
    'not-started state stops automatic refresh until the rider checks again',
    (tester) async {
      await pump(tester, interval: const Duration(milliseconds: 100));
      state = 'not_started';
      await refresh(tester);
      expect(find.textContaining('Trip has not started'), findsOneWidget);
      final before = f.requests.length;
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 300)),
      );
      expect(f.requests.length, before);
      await finish(tester);
    },
  );

  testWidgets(
    'ended state removes a supplied fix and stops automatic refresh',
    (tester) async {
      await pump(tester, interval: const Duration(milliseconds: 100));
      state = 'ended';
      await refresh(tester);
      expect(find.textContaining('Trip ended'), findsOneWidget);
      expect(find.textContaining('Live bus'), findsNothing);
      expect(find.textContaining('~3 min'), findsNothing);
      final before = f.requests.length;
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 300)),
      );
      expect(f.requests.length, before);
      await finish(tester);
    },
  );
}
