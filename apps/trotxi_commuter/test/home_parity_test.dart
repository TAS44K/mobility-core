import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/commuter_trip_tracking.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/pages/home_page.dart';
import 'package:trotxi_commuter/Features/Home/pages/home_page_provider.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/home_journey_presentation.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_details_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_commuter/main.dart';
import 'figma_home_test.dart' show membership;
import 'replacement_fixture.dart';

final parityNow = DateTime.utc(2026, 11, 28, 21, 12);
const parityPhases = [
  'awaiting',
  'confirmed',
  'approaching',
  'ready',
  'in-trip',
  'completed',
];

Map<String, Object?> paritySeat(String phase) => {
  'id': 'seat',
  'tripId': 'trip',
  'travelDate': ['awaiting', 'confirmed', 'unassigned'].contains(phase)
      ? '2026-11-29'
      : '2026-11-28',
  'direction': 'outbound',
  'status': phase == 'awaiting' || phase == 'unassigned'
      ? 'pending'
      : ['in-trip', 'completed'].contains(phase)
      ? 'boarded'
      : 'reserved',
  'tripStatus': phase == 'completed'
      ? 'completed'
      : ['approaching', 'ready', 'in-trip'].contains(phase)
      ? 'active'
      : 'scheduled',
  'journeyConfirmed': phase != 'awaiting',
  'source': 'confirmation',
  'pickupOccurrenceId': 'pickup',
  'dropoffOccurrenceId': 'dropoff',
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};
List<Map<String, Object?>> parityStops() => [
  {
    'id': 'pickup',
    'stopId': 'stop-one',
    'ordinal': 1,
    'name': 'Adenta',
    'location': {'latitude': 5.7, 'longitude': -.1},
  },
  {
    'id': 'middle',
    'stopId': 'stop-two',
    'ordinal': 2,
    'name': '37',
    'location': {'latitude': 5.65, 'longitude': -.15},
  },
  {
    'id': 'dropoff',
    'stopId': 'stop-three',
    'ordinal': 3,
    'name': 'Airport City',
    'location': {'latitude': 5.6, 'longitude': -.2},
  },
];
Map<String, Object?> parityTrip(String phase) => {
  'id': 'trip',
  'departureId': 'departure',
  'patternId': 'outbound',
  'patternVersionId': 'version',
  'routeId': 'route',
  'serviceDate': paritySeat(phase)['travelDate'],
  'runNumber': 1,
  'direction': 'outbound',
  'scheduledAt': ['awaiting', 'confirmed', 'unassigned'].contains(phase)
      ? '2026-11-29T06:30:00Z'
      : '2026-11-28T06:30:00Z',
  'status': paritySeat(phase)['tripStatus'],
  'vehicleLabel': phase == 'unassigned' ? null : 'Toyota Hiace',
};
Map<String, Object?> parityDetail(String phase) => {
  'reservation': paritySeat(phase),
  'route': {'id': 'route', 'name': 'Adenta to Airport City'},
  'trip': {
    ...parityTrip(phase),
    'vehiclePlate': phase == 'unassigned' ? null : 'GT 1234-20',
  },
  'pickupStop': {...parityStops().first, 'occurrenceId': 'pickup'},
  'dropoffStop': {...parityStops().last, 'occurrenceId': 'dropoff'},
  if (phase == 'completed')
    'receipt': {
      'reference': '00000000-0000-4000-8000-000000000001',
      'plan': 'monthly',
      'rideDeductedAt': '2026-11-28T06:45:00Z',
      'tripCompletedAt': '2026-11-28T07:18:00Z',
      'ridesUsed': 1,
      'ridesRemainingAfter': 11,
    },
};
Map<String, Object?> parityLive(
  String phase, {
  int age = 1,
  String? reached,
  bool omitReached = false,
  bool far = false,
}) => {
  'trip': parityTrip(phase),
  'tripId': 'trip',
  'patternVersionId': 'version',
  'geometryId': null,
  'riderPickupOccurrenceId': 'pickup',
  if (!omitReached)
    'lastReachedStopOccurrenceId':
        reached ??
        (phase == 'ready'
            ? 'pickup'
            : phase == 'in-trip'
            ? 'middle'
            : null),
  'state': age > 30 ? 'stale' : 'live',
  'position': {
    'location': {'latitude': far ? 5.65 : 5.7, 'longitude': far ? -.15 : -.1},
    'ageSeconds': age,
    'capturedAt': parityNow.toIso8601String(),
    'receivedAt': parityNow.toIso8601String(),
  },
  'etas': [
    if (phase == 'approaching')
      {
        'stopOccurrenceId': 'pickup',
        'durationSeconds': 360,
        'distanceMeters': 1600,
        'basis': 'observed',
      },
    {
      'stopOccurrenceId': 'dropoff',
      'durationSeconds': 1080,
      'distanceMeters': 5400,
      'basis': 'observed',
    },
  ],
  'serverTime': parityNow.toIso8601String(),
};
Fixture parityFixture(String phase) {
  final f = Fixture();
  f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
  f.reply = (r) {
    if (r.path == '/v1/me') {
      return jsonResponse({'data': account('Kofi Mensah')});
    }
    if (r.path == '/v1/me/membership') {
      final plan = membership();
      return jsonResponse({
        'data': phase == 'completed'
            ? {
                ...plan,
                'entitlements': {
                  ...(plan['entitlements']! as Map),
                  'remainingRides': 11,
                },
              }
            : plan,
      });
    }
    if (r.path == '/v1/me/reservations') {
      final todayOnly =
          r.queryParameters['fromDate'] == '2026-11-28' &&
          r.queryParameters['toDate'] == '2026-11-28';
      return jsonResponse(
        page(
          todayOnly && ['awaiting', 'confirmed', 'unassigned'].contains(phase)
              ? []
              : [paritySeat(phase)],
        ),
      );
    }
    if (r.path == '/v1/me/reservations/seat') {
      return jsonResponse({'data': parityDetail(phase)});
    }
    if (r.path == '/v1/me/reservations/seat/pass') {
      return jsonResponse({
        'data': {
          'reservationId': 'seat',
          'tripId': 'trip',
          'qrToken': 'sample-proof',
          'boardingCode': 'B7K9',
          'expiresAt': DateTime.now()
              .toUtc()
              .add(const Duration(minutes: 5))
              .toIso8601String(),
        },
      });
    }
    if (r.path == '/v1/trips/trip/live') {
      return jsonResponse({'data': parityLive(phase)});
    }
    if (r.path == '/v1/route-patterns/outbound') {
      return jsonResponse({
        'data': {
          'id': 'outbound',
          'routeId': 'route',
          'direction': 'outbound',
          'publishedVersionId': 'version',
          'createdAt': timestamp,
          'updatedAt': timestamp,
          'version': 1,
        },
      });
    }
    if (r.path == '/v1/route-patterns/outbound/versions/version') {
      return jsonResponse({
        'data': {
          'id': 'version',
          'patternId': 'outbound',
          'revision': 1,
          'state': 'published',
          'effectiveFrom': '2026-09-01T00:00:00Z',
          'effectiveTo': null,
          'geometryId': null,
          'editToken': 'version:1',
          'createdAt': timestamp,
          'updatedAt': timestamp,
          'version': 1,
          'stops': parityStops(),
        },
      });
    }
    if (r.path == '/v1/routes/route') {
      return jsonResponse({
        'data': {
          'id': 'route',
          'name': 'Adenta to Airport City',
          'description': null,
          'patternIds': ['outbound'],
          'acceptsDriverRequests': false,
          'archived': false,
          'editToken': 'route:1',
          'createdAt': timestamp,
          'updatedAt': timestamp,
          'version': 1,
        },
      });
    }
    if (r.path == '/v1/me/notifications') return jsonResponse(page([]));
    return jsonResponse({
      'error': {'code': 'not_found', 'message': 'No test fixture'},
    }, 404);
  };
  return f;
}

Future<void> mountParity(
  WidgetTester tester,
  Fixture f, {
  bool dark = true,
  double scale = 1,
  Size size = const Size(390, 844),
  bool fonts = false,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
  if (fonts) {
    final poppins = FontLoader('Poppins');
    for (final weight in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
      poppins.addFont(rootBundle.load('assets/fonts/Poppins-$weight.ttf'));
    }
    await poppins.load();
    await (FontLoader(
      'Inter',
    )..addFont(rootBundle.load('assets/fonts/Inter.ttf'))).load();
    await (FontLoader(
      'MaterialIcons',
    )..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
  }
  final controller = AppThemeController(
    initialMode: dark ? ThemeMode.dark : ThemeMode.light,
  );
  addTearDown(controller.dispose);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        trotxiClientProvider.overrideWithValue(f.api),
        homeServiceDayProvider.overrideWithValue(wire.Date(2026, 11, 28)),
      ],
      child: AppThemeControllerScope(
        controller: controller,
        child: MaterialApp(
          theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: TextScaler.linear(scale)),
            child: child!,
          ),
          home: RepaintBoundary(
            key: const ValueKey('parity-screen'),
            child: HomePage(
              client: f.api,
              now: () => parityNow,
              mapBuilder: (snapshot, style) => const ColoredBox(
                key: ValueKey('live-map-test'),
                color: Color(0xFF142A20),
                child: Center(child: Text('Native map omitted in preview')),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('the visible boarding action opens the confirmed pass', (
    t,
  ) async {
    final f = parityFixture('confirmed');
    addTearDown(f.api.dispose);
    await mountParity(t, f);
    final button = find.text('Show boarding pass');
    expect(button, findsOneWidget);
    await t.ensureVisible(button);
    await t.tap(button);
    await t.pumpAndSettle();
    expect(find.text('Boarding pass'), findsOneWidget);
  });
  testWidgets('tracking recognises the same fresh arrival as Home', (
    tester,
  ) async {
    final f = parityFixture('ready');
    addTearDown(f.api.dispose);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: TripDetailsPage(client: f.api, reservationId: 'seat'),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Track trip'));
    await tester.tap(find.text('Track trip'));
    await tester.pumpAndSettle();
    expect(find.text('Your van is here'), findsOneWidget);
    expect(find.textContaining('No current pickup'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'next-day boarding shows the in-trip map rather than a later confirmation',
    (tester) async {
      final f = parityFixture('in-trip');
      addTearDown(f.api.dispose);
      final original = f.reply;
      final seat = {...paritySeat('in-trip'), 'travelDate': '2026-11-29'};
      final trip = {
        ...parityTrip('in-trip'),
        'serviceDate': '2026-11-29',
        'scheduledAt': '2026-11-29T06:30:00Z',
      };
      f.reply = (request) {
        if (request.path == '/v1/me/reservations') {
          return jsonResponse(page([seat]));
        }
        if (request.path == '/v1/me/reservations/seat') {
          return jsonResponse({
            'data': {
              ...parityDetail('in-trip'),
              'reservation': seat,
              'trip': trip,
            },
          });
        }
        if (request.path == '/v1/trips/trip/live') {
          return jsonResponse({
            'data': {...parityLive('in-trip'), 'trip': trip},
          });
        }
        return original(request);
      };
      await mountParity(tester, f);
      expect(find.text('Trip in progress'), findsOneWidget);
      expect(find.byKey(const ValueKey('live-map-test')), findsOneWidget);
      expect(find.byTooltip('Show boarding pass'), findsNothing);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );
  test(
    'countdown preserves the scheduled instant across timezones and never implies arrival',
    () {
      expect(
        departureHeadline(
          DateTime.parse('2026-11-29T07:30:00+01:00'),
          parityNow,
        ),
        'Departs in 9h 18m',
      );
      expect(
        departureHeadline(
          parityNow.subtract(const Duration(minutes: 2)),
          parityNow,
        ),
        'Departure time passed',
      );
      expect(
        departureHeadline(
          parityNow.add(const Duration(seconds: 20)),
          parityNow,
        ),
        'Departs in <1 min',
      );
    },
  );
  testWidgets(
    'countdown updates locally and stops while hidden or backgrounded',
    (tester) async {
      final origin = tester.binding.clock.now();
      DateTime now() =>
          parityNow.add(tester.binding.clock.now().difference(origin));
      Widget clock(bool active) => MaterialApp(
        home: DepartureCountdown(
          scheduledAt: parityNow.add(const Duration(hours: 1)),
          style: const TextStyle(fontSize: 20),
          isActive: active,
          now: now,
        ),
      );
      await tester.pumpWidget(clock(true));
      expect(find.text('Departs in 1h 0m'), findsOneWidget);
      await tester.pump(const Duration(minutes: 1));
      expect(find.text('Departs in 59 min'), findsOneWidget);
      await tester.pumpWidget(clock(false));
      final text = tester.widget<Text>(find.byType(Text)).data;
      await tester.pump(const Duration(minutes: 2));
      expect(tester.widget<Text>(find.byType(Text)).data, text);
      await tester.pumpWidget(clock(true));
      expect(find.text('Departs in 57 min'), findsOneWidget);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump(const Duration(minutes: 1));
      expect(find.text('Departs in 57 min'), findsOneWidget);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(find.text('Departs in 56 min'), findsOneWidget);
      final navigator = Navigator.of(
        tester.element(find.byType(DepartureCountdown)),
      );
      navigator.push<void>(
        MaterialPageRoute(
          builder: (_) => const Scaffold(body: Text('Covered route')),
        ),
      );
      await tester.pumpAndSettle();
      Finder hiddenText() => find.descendant(
        of: find.byType(DepartureCountdown, skipOffstage: false),
        matching: find.byType(Text, skipOffstage: false),
      );
      final coveredText = tester.widget<Text>(hiddenText()).data;
      await tester.pump(const Duration(minutes: 2));
      expect(tester.widget<Text>(hiddenText()).data, coveredText);
      navigator.pop();
      await tester.pumpAndSettle();
      expect(find.text('Departs in 54 min'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );
  test(
    'boarding readiness needs recorded arrival, fresh nearby GPS and matching allocated trip',
    () {
      final f = parityFixture('ready');
      addTearDown(f.api.dispose);
      final detail = f.transport.serializers.deserializeWith(
        wire.ReservationDetail.serializer,
        parityDetail('ready'),
      )!;
      CommuterTripSnapshot snapshot(Map<String, Object?> live) =>
          CommuterTripSnapshot(
            trip: f.transport.serializers.deserializeWith(
              wire.Trip.serializer,
              parityTrip('ready'),
            )!,
            live: f.transport.serializers.deserializeWith(
              wire.LiveTrip.serializer,
              live,
            )!,
            elapsed: () => Duration.zero,
          );
      expect(boardingReady(snapshot(parityLive('ready')), detail), isTrue);
      expect(
        pickupPhase(
          snapshot(parityLive('in-trip')),
          detail.rebuild(
            (b) => b.reservation.status = wire.ReservationStatusEnum.boarded,
          ),
        ),
        PickupPhase.boarded,
      );
      expect(
        pickupPhase(
          snapshot({
            ...parityLive('ready'),
            'state': 'ended',
            'position': null,
          }),
          detail,
        ),
        PickupPhase.ended,
      );
      expect(
        pickupPhase(
          snapshot(parityLive('approaching', reached: 'pickup', far: true)),
          detail,
        ),
        PickupPhase.unavailable,
      );
      expect(
        pickupPhase(snapshot(parityLive('ready', age: 30)), detail),
        PickupPhase.arrived,
      );
      expect(
        pickupPhase(snapshot(parityLive('ready', age: 31)), detail),
        PickupPhase.stale,
      );
      expect(
        pickupPhase(snapshot(parityLive('approaching')), detail),
        PickupPhase.approaching,
      );
      expect(
        pickupPhase(snapshot(parityLive('ready', omitReached: true)), detail),
        PickupPhase.unavailable,
      );
      expect(
        boardingReady(
          snapshot({
            ...parityLive('ready'),
            'state': 'awaiting_fix',
            'position': null,
          }),
          detail,
        ),
        isFalse,
      );
      expect(
        boardingReady(
          snapshot({
            ...parityLive('ready'),
            'state': 'not_started',
            'position': null,
          }),
          detail,
        ),
        isFalse,
      );
      expect(
        boardingReady(
          snapshot(parityLive('ready')),
          detail.rebuild(
            (b) =>
                b.trip.status = wire.ReservationDetailTripStatusEnum.scheduled,
          ),
        ),
        isFalse,
      );

      expect(
        boardingReady(snapshot(parityLive('ready', age: 31)), detail),
        isFalse,
      );
      expect(
        boardingReady(snapshot(parityLive('ready', far: true)), detail),
        isFalse,
      );
      expect(
        boardingReady(snapshot(parityLive('ready', omitReached: true)), detail),
        isFalse,
      );
      expect(
        boardingReady(snapshot(parityLive('ready', reached: 'middle')), detail),
        isFalse,
      );
      expect(
        boardingReady(
          snapshot(parityLive('ready')),
          detail.rebuild((b) => b.reservation.tripId = 'different-trip'),
        ),
        isFalse,
      );
      expect(
        boardingReady(
          snapshot(parityLive('ready')),
          detail.rebuild(
            (b) => b.reservation.status = wire.ReservationStatusEnum.pending,
          ),
        ),
        isFalse,
      );
      expect(
        boardingReady(
          snapshot({
            ...parityLive('approaching', omitReached: true),
            'etas': [
              {
                'stopOccurrenceId': 'pickup',
                'durationSeconds': 0,
                'distanceMeters': 0,
                'basis': 'observed',
              },
            ],
          }),
          detail,
        ),
        isFalse,
      );
    },
  );
  for (final phase in parityPhases) {
    for (final dark in [false, true]) {
      for (final scale in [1.0, 2.0]) {
        testWidgets('$phase Home fits 320px dark=$dark scale=$scale', (
          tester,
        ) async {
          final f = parityFixture(phase);
          addTearDown(f.api.dispose);
          await mountParity(
            tester,
            f,
            dark: dark,
            scale: scale,
            size: const Size(320, 720),
          );
          expect(tester.takeException(), isNull);
          for (final tab in ['home', 'trips', 'wallet', 'profile', 'search']) {
            final target = find.byKey(ValueKey('dock-$tab'));
            expect(tester.getSize(target).width, greaterThanOrEqualTo(44));
          }

          if (phase == 'ready') {
            expect(find.text('Your van is here'), findsOneWidget);
          }
          if (phase == 'completed') {
            expect(find.text('TRIP COMPLETED'), findsOneWidget);
          }
          if (phase == 'awaiting') {
            expect(find.text('Confirm tomorrow’s ride'), findsOneWidget);
          }
          if (phase != 'completed') {
            await tester.scrollUntilVisible(
              find.text('Quick actions'),
              150,
              scrollable: find.byType(Scrollable).first,
            );
            expect(find.text('Call driver'), findsOneWidget);
            expect(find.text('Share trip'), findsOneWidget);
            expect(
              find.text(phase == 'in-trip' ? 'Trip details' : 'Pickup info'),
              findsOneWidget,
            );
          }
          await tester.drag(
            find.byType(Scrollable).first,
            const Offset(0, -1200),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          await tester.pumpWidget(const SizedBox());
        });
      }
    }
  }
  testWidgets(
    'ready card reveals the journey code on demand and clears it in the background',
    (tester) async {
      final f = parityFixture('ready');
      addTearDown(f.api.dispose);
      await mountParity(tester, f);
      expect(f.requests.where((r) => r.path.endsWith('/pass')), isEmpty);
      await tester.ensureVisible(find.text('Show code'));
      await tester.tap(find.text('Show code'));
      await tester.pumpAndSettle();
      expect(find.text('B7K9'), findsOneWidget);
      expect(f.requests.where((r) => r.path.endsWith('/pass')), hasLength(1));
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      expect(find.text('B7K9'), findsNothing);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(f.requests.where((r) => r.path.endsWith('/pass')), hasLength(1));
      await tester.pumpWidget(const SizedBox());
    },
  );
  for (final phase in ['confirmed', 'unassigned']) {
    testWidgets(
      '$phase future journey keeps its pass available without polling or automatic pass reads',
      (tester) async {
        final f = parityFixture(phase);
        addTearDown(f.api.dispose);
        await mountParity(tester, f);
        expect(
          find.text('Your journey is confirmed for tomorrow.'),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('seat-reserved')),
          phase == 'unassigned' ? findsNothing : findsOneWidget,
        );
        expect(f.requests.where((r) => r.path.endsWith('/pass')), isEmpty);
        final count = f.requests.length;
        await tester.pump(const Duration(minutes: 5));
        await tester.pumpAndSettle();
        expect(f.requests, hasLength(count));
        await tester.scrollUntilVisible(
          find.byTooltip('Show boarding pass'),
          160,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Show boarding pass'));
        await tester.pumpAndSettle();
        expect(find.byType(PassTab), findsOneWidget);
        expect(
          f.requests.where((r) => r.path == '/v1/me/reservations/seat/pass'),
          hasLength(1),
        );
        final tripsTab = find.byKey(const ValueKey('dock-trips')).hitTestable();
        expect(tripsTab, findsOneWidget);
        await tester.tap(tripsTab);
        await tester.pumpAndSettle();
        expect(find.byType(PassTab), findsNothing);
        expect(find.text('History'), findsOneWidget);
        expect(f.requests.where((r) => r.path.endsWith('/pass')), hasLength(1));
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
  testWidgets(
    'confirmed hero View trip opens the same reservation without issuing a pass',
    (tester) async {
      final f = parityFixture('confirmed');
      addTearDown(f.api.dispose);
      await mountParity(tester, f);
      await tester.scrollUntilVisible(
        find.text('View trip'),
        140,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('View trip'));
      await tester.pumpAndSettle();
      expect(find.byType(TripDetailsPage), findsOneWidget);
      expect(f.requests.where((r) => r.path.endsWith('/pass')), isEmpty);
      final change = find.text('Request a commute change');
      await tester.scrollUntilVisible(
        change,
        180,
        scrollable: find
            .descendant(
              of: find.byType(TripDetailsPage),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      await tester.tap(change);
      await tester.pumpAndSettle();
      expect(find.text('My commute'), findsOneWidget);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await tester.pumpWidget(const SizedBox());
    },
  );
  testWidgets(
    'future pickup action drops obsolete enrichment while the new detail is delayed',
    (tester) async {
      final f = parityFixture('confirmed');
      addTearDown(f.api.dispose);
      await mountParity(tester, f);
      expect(find.text('Pickup info'), findsOneWidget);
      final original = f.reply;
      final delayed = Completer<ResponseBody>();
      final nextSeat = {
        ...paritySeat('confirmed'),
        'id': 'seat-new',
        'tripId': 'trip-new',
      };
      f.reply = (r) {
        if (r.path == '/v1/me/reservations' &&
            r.queryParameters['fromDate'] != r.queryParameters['toDate']) {
          return jsonResponse(page([nextSeat]));
        }
        if (r.path == '/v1/me/reservations/seat-new') return delayed.future;
        return original(r);
      };
      final refresh = tester
          .widget<RefreshIndicator>(find.byType(RefreshIndicator))
          .onRefresh();
      await tester.pumpAndSettle();
      expect(
        f.requests.where((r) => r.path.endsWith('/seat-new')),
        hasLength(1),
      );
      expect(find.text('Pickup info'), findsOneWidget);
      expect(find.text('Pickup · Adenta'), findsNothing);
      delayed.complete(
        jsonResponse({
          'data': {
            ...parityDetail('confirmed'),
            'reservation': nextSeat,
            'trip': {...parityTrip('confirmed'), 'id': 'trip-new'},
            'pickupStop': {
              ...parityStops().first,
              'occurrenceId': 'pickup',
              'name': 'New pickup',
            },
          },
        }),
      );
      await tester.pumpAndSettle();
      await refresh;
      expect(find.text('Pickup info'), findsOneWidget);
      expect(find.text('Pickup · New pickup'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );
  testWidgets('future confirmed hero remains usable through slow refresh', (
    tester,
  ) async {
    final f = parityFixture('confirmed');
    addTearDown(f.api.dispose);
    await mountParity(tester, f);
    expect(find.byTooltip('Show boarding pass'), findsOneWidget);
    final original = f.reply;
    final gate = Completer<void>();
    f.reply = (r) => r.path == '/v1/me/reservations'
        ? gate.future.then((_) => original(r))
        : original(r);
    final refreshing = tester
        .widget<RefreshIndicator>(find.byType(RefreshIndicator).first)
        .onRefresh();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    final retainedPass = find.byTooltip('Show boarding pass').evaluate().length;
    final wrongPrompt = find.text('Confirm ride').evaluate().length;
    gate.complete();
    await tester.pumpAndSettle();
    await refreshing;
    await tester.pumpWidget(const SizedBox());
    expect(
      retainedPass,
      1,
      reason: 'Retain tomorrow’s pass during an unresolved refresh',
    );
    expect(
      wrongPrompt,
      0,
      reason:
          'Do not replace tomorrow’s confirmed journey with a request for today',
    );
  });
  const output = String.fromEnvironment('HOME_PARITY_OUTPUT');
  if (output.isNotEmpty) {
    for (final phase in parityPhases) {
      for (final dark in [false, true]) {
        testWidgets('render $phase ${dark ? 'dark' : 'light'}', (tester) async {
          final f = parityFixture(phase);
          addTearDown(f.api.dispose);
          await mountParity(tester, f, dark: dark, fonts: true);
          expect(
            find.byKey(const ValueKey('dock-home')).hitTestable(),
            findsOneWidget,
          );
          await expectLater(
            find.byKey(const ValueKey('parity-screen')),
            matchesGoldenFile('$output/$phase-${dark ? 'dark' : 'light'}.png'),
          );
          await tester.pumpWidget(const SizedBox());
        });
      }
    }
  }
}
