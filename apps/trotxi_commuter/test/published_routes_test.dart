import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/route_preview_page.dart';
import 'package:trotxi_commuter/Features/Search/route_timetable.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/published_routes_page.dart';
import 'package:trotxi_commuter/Features/Search/route_interest_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'commuter_fonts.dart';
import 'figma_home_test.dart' show homeFixture, mountHome;
import 'journey_search_test.dart'
    show
        catalogEntry,
        changed,
        choice,
        patternData,
        routeData,
        scheduleData,
        versionData,
        savedYesterday;
import 'replacement_fixture.dart';
import 'trip_tracking_test.dart' show tripRow;

Map<String, Object?> unscheduled() => {
  'route': {
    ...routeData('extra'),
    'name': 'Legon to Achimota',
    'patternIds': ['east'],
  },
  'patterns': [],
  'versions': [],
  'schedules': [],
};

void main() {
  late Fixture f;

  setUp(() {
    f = Fixture();
    f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
    f.reply = (r) => switch (r.path) {
      '/v1/route-catalog' => jsonResponse(
        page([
          catalogEntry(
            schedules: [
              for (final direction in ['return', 'outbound'])
                {
                  ...scheduleData(direction),
                  'weekdays': [6],
                  'effectiveFrom': '2035-01-01',
                },
            ],
          ),
          unscheduled(),
          {
            ...catalogEntry(),
            'route': {
              ...routeData('old'),
              'name': 'Archived',
              'archived': true,
            },
          },
        ]),
      ),
      '/v1/route-patterns/east' => jsonResponse({
        'data': {
          ...patternData('east'),
          'routeId': 'extra',
          'direction': 'outbound',
        },
      }),
      '/v1/route-patterns/east/versions/v-east' => jsonResponse({
        'data': versionData('east'),
      }),
      '/v1/me/verification' => jsonResponse({
        'data': {
          'phone': {
            'status': 'verified',
            'maskedNumber': null,
            'verifiedAt': timestamp,
          },
          'standbyEligible': true,
          'missing': <String>[],
        },
      }),
      _ => jsonResponse(page([])),
    };
  });
  tearDown(() => f.api.dispose());

  Future<void> open(WidgetTester t, {String? routeId, double scale = 1}) async {
    await loadCommuterFonts();
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(390, 844);
    addTearDown(t.view.reset);
    await t.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(scale)),
          child: child!,
        ),
        home: RoutesPage(client: f.api, routeId: routeId),
      ),
    );
    await t.pumpAndSettle();
  }

  Future<void> tap(WidgetTester t, String text) async {
    await t.ensureVisible(find.text(text));
    await t.pumpAndSettle();
    await t.tap(find.text(text));
    await t.pumpAndSettle();
  }

  testWidgets(
    'Routes on Home opens the published catalogue, even without a plan',
    (t) async {
      final home = homeFixture(empty: true);
      addTearDown(home.api.dispose);
      final reply = home.reply;
      home.reply = (r) => r.path == '/v1/route-catalog' ? f.reply(r) : reply(r);
      await loadCommuterFonts();
      await mountHome(t, home);
      await tap(t, 'Routes');
      expect(find.text('Circle to Madina'), findsOneWidget);
      expect(find.text('Available trips'), findsNothing);
      expect(home.requests.any((r) => r.path == '/v1/trips'), isFalse);
      await t.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'Routes lists published routes without trips, including unscheduled routes',
    (t) async {
      await open(t);
      expect(find.text('Circle to Madina'), findsOneWidget);
      expect(find.text('Legon to Achimota'), findsOneWidget);
      expect(find.text('Archived'), findsNothing);
      expect(find.text('Available trips'), findsNothing);
      expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
      await tap(t, 'Circle to Madina');
      expect(find.text('Departures from Circle'), findsOneWidget);
      expect(find.text('6:30 AM'), findsOneWidget);
      expect(find.textContaining('Sat'), findsWidgets);
      expect(find.textContaining('2035'), findsWidgets);
      expect(
        t.getTopLeft(find.text('Circle')).dy,
        lessThan(t.getTopLeft(find.text('Madina')).dy),
      );
      await tap(t, 'Coming back');
      expect(find.text('Departures from Madina'), findsOneWidget);
      expect(find.text('5:30 PM'), findsOneWidget);
      expect(find.text('6:30 AM'), findsNothing);
      expect(
        t.getTopLeft(find.text('Madina')).dy,
        lessThan(t.getTopLeft(find.text('Circle')).dy),
      );
      expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
    },
  );

  testWidgets(
    'a published direction without a timetable still has its stops and a request action',
    (t) async {
      await open(t);
      await tap(t, 'Legon to Achimota');
      expect(find.text('No schedule published yet'), findsOneWidget);
      expect(find.text('37 Military Hospital'), findsOneWidget);
      expect(find.text('Plan this commute'), findsNothing);
      await tap(t, 'Request a new route');
      expect(find.byType(RouteInterestPage), findsOneWidget);
      expect(f.requests.any((r) => r.path == '/v1/trips'), isFalse);
    },
  );

  testWidgets(
    'route search opens the correct detail and the picker checks the route again',
    (t) async {
      await open(t, routeId: 'route');
      await tap(t, 'Plan this commute');
      expect(find.text('Circle to Madina'), findsOneWidget);
      expect(
        t
            .widgetList<FilterChip>(find.byType(FilterChip))
            .where((c) => c.selected),
        isEmpty,
      );
      await tap(t, 'Sat');
      await tap(t, 'Continue with this route');
      expect(find.textContaining('6:30 AM'), findsWidgets);
      expect(
        f.requests.where((r) => r.path == '/v1/route-catalog'),
        hasLength(2),
      );
    },
  );

  testWidgets('Routes opens My requests without starting another request', (
    t,
  ) async {
    final original = f.reply;
    f.reply = (r) => r.path == '/v1/me/route-interests'
        ? jsonResponse(page([pendingRoute]))
        : original(r);
    await open(t);
    expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
    await tap(t, 'My requests');
    expect(find.text('Ablekuma to Mile 7'), findsOneWidget);
    expect(find.text('Send route request'), findsNothing);
    expect(f.requests.every((r) => r.method == 'GET'), isTrue);
  });

  testWidgets(
    'planning a published route still starts with the chosen route when another request is pending',
    (t) async {
      final original = f.reply;
      f.reply = (r) => r.path == '/v1/me/route-interests'
          ? jsonResponse(page([pendingRoute]))
          : original(r);
      await open(t, routeId: 'route');
      await tap(t, 'Plan this commute');
      expect(find.text('Continue with this route'), findsOneWidget);
      expect(find.text('Circle to Madina'), findsOneWidget);
      expect(find.text('Ablekuma to Mile 7'), findsOneWidget);
      expect(find.text('Send route request'), findsNothing);
    },
  );

  testWidgets('find routes by stop and open daily trips only on request', (
    t,
  ) async {
    await open(t);
    await t.enterText(find.byType(TextField), 'military');
    await t.pumpAndSettle();
    expect(find.text('Circle to Madina'), findsOneWidget);
    expect(find.text('Legon to Achimota'), findsNothing);
    expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
    await t.tap(find.byTooltip('Clear search'));
    await t.pumpAndSettle();
    expect(find.text('Legon to Achimota'), findsOneWidget);
    await tap(t, 'View departures by date');
    expect(find.text('Available trips'), findsOneWidget);
    expect(f.requests.where((r) => r.path == '/v1/trips'), hasLength(1));
  });

  for (final state in ['empty', 'unavailable', 'still loading']) {
    testWidgets(
      'daily departures remain accessible when the catalogue is $state',
      (t) async {
        final pending = Completer<void>();
        f.reply = (r) async {
          if (r.path == '/v1/route-catalog') {
            if (state == 'still loading') await pending.future;
            if (state == 'unavailable') {
              return jsonResponse({
                'error': {'code': 'not_found', 'message': 'Unavailable'},
              }, 404);
            }
          }
          if (r.path == '/v1/trips') {
            return jsonResponse(page([tripRow('one')]));
          }
          return jsonResponse(page([]));
        };
        await loadCommuterFonts();
        await t.pumpWidget(
          MaterialApp(
            theme: AppTheme.lightTheme,
            home: RoutesPage(client: f.api),
          ),
        );
        await t.pump(Duration.zero);
        if (state != 'still loading') await t.pumpAndSettle();
        expect(find.text('View departures by date'), findsOneWidget);
        expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
        await t.tap(find.text('View departures by date'));
        await t.pumpAndSettle();
        expect(find.text('Vehicle: Bus A'), findsOneWidget);
        expect(f.requests.where((r) => r.path == '/v1/trips'), hasLength(1));
        pending.complete();
        await t.pumpAndSettle();
      },
    );
  }

  testWidgets(
    'a stale result that was withdrawn does not show an unrelated timetable',
    (t) async {
      await open(t, routeId: 'gone');
      expect(find.text('This route is no longer published.'), findsOneWidget);
      expect(find.text('Circle to Madina'), findsNothing);
      expect(find.text('Plan this commute'), findsNothing);
    },
  );

  testWidgets('a saved catalogue remains labelled until a successful retry', (
    t,
  ) async {
    f.api.dispose();
    f = Fixture(publicCache: await savedYesterday());
    f.reply = (_) => jsonResponse({
      'error': {'code': 'not_found', 'message': 'Unavailable'},
    }, 404);
    await open(t);
    expect(find.textContaining('Showing saved routes'), findsOneWidget);
    expect(find.text('Circle to Madina'), findsOneWidget);
    f.reply = (_) => jsonResponse(page([]));
    await tap(t, 'Try again');
    expect(find.textContaining('Showing saved routes'), findsNothing);
    expect(find.text('No routes published yet'), findsOneWidget);
  });

  testWidgets(
    'the map loads only the selected direction and rejects a mismatched line',
    (t) async {
      // Exercise the map inputs without starting a native platform view.
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      final messenger = t.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform_views, (
        call,
      ) async {
        if (call.method == 'create') {
          final id = call.arguments['id'];
          messenger.setMockMethodCallHandler(
            MethodChannel('plugins.flutter.io/maplibre_gl_$id'),
            (_) async => null,
          );
        }
        return null;
      });
      try {
        f.api.configuration = f.transport.serializers.deserializeWith(
          wire.Bootstrap.serializer,
          {
            ...bootstrap(),
            'mapTiles': {
              'url': null,
              'styleUrl': 'https://example.org/style.json',
              'darkStyleUrl': null,
              'attribution': 'Test',
            },
          },
        );
        f.reply = (r) => r.path == '/v1/route-catalog'
            ? jsonResponse(
                page([
                  {
                    ...catalogEntry(),
                    'versions': [
                      for (final d in ['outbound', 'return'])
                        {...versionData(d), 'geometryId': 'line-$d'},
                    ],
                  },
                ]),
              )
            : jsonResponse({
                'data': {
                  'id': r.path.split('/').last,
                  'patternVersionId': 'v-outbound',
                  'points': [
                    {'latitude': 5.6, 'longitude': -.1},
                    {'latitude': 5.7, 'longitude': -.1},
                  ],
                  'source': 'configured',
                  'createdAt': timestamp,
                },
              });
        await open(t, routeId: 'route');
        RouteStopsMap map() =>
            t.widget<RouteStopsMap>(find.byType(RouteStopsMap));
        expect(map().version.id, 'v-outbound');
        expect(map().geometry?.id, 'line-outbound');
        await tap(t, 'Coming back');
        expect(map().version.id, 'v-return');
        expect(map().geometry, isNull);
        expect(find.textContaining('Route line unavailable'), findsOneWidget);
        expect(find.text('37 Military Hospital'), findsOneWidget);
        expect(f.requests.map((r) => r.path), [
          '/v1/route-catalog',
          '/v1/route-geometries/line-outbound',
          '/v1/route-geometries/line-return',
        ]);
        await t.pumpWidget(const SizedBox());
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    },
  );

  test(
    'weekly timetable respects version boundaries at Ghana departure time',
    () {
      final c = choice();
      final today = DateTime.utc(2027, 1, 1);
      final version = c.version.rebuild(
        (b) => b
          ..effectiveFrom = DateTime.utc(2027, 1, 1, 6, 31)
          ..effectiveTo = DateTime.utc(2027, 1, 3, 6, 30),
      );
      final bounded = changed(c, version: version);
      final departure = RouteDeparture.from(bounded, today)!;
      expect(departure.start, DateTime.utc(2027, 1, 2));
      expect(departure.end, DateTime.utc(2027, 1, 2));
      expect(RouteDeparture.from(bounded, DateTime.utc(2027, 1, 3)), isNull);
      expect(
        RouteDeparture.from(
          changed(
            bounded,
            schedule: c.schedule.rebuild(
              (b) => b.weekdays.replace([1, 2, 3, 4, 5]),
            ),
          ),
          today,
        ),
        isNull,
      );
    },
  );

  testWidgets('an empty catalogue still opens the existing request form', (
    t,
  ) async {
    f.reply = (_) => jsonResponse(page([]));
    await open(t, scale: 2);
    expect(find.text('No routes published yet'), findsOneWidget);
    await tap(t, 'Request a new route');
    expect(find.byType(RouteInterestPage), findsOneWidget);
  });
}
