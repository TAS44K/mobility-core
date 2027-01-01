import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderParagraph;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/pages/home_page.dart';
import 'package:trotxi_commuter/Features/Home/pages/home_page_provider.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/home_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/home_overview.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_commuter/main.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';
import 'commuter_fonts.dart';
import 'replacement_fixture.dart';

Map<String, Object?> reservation({
  String status = 'reserved',
  String id = 'seat',
  int days = 0,
}) => {
  'id': id,
  'tripId': 'trip',
  'travelDate': DateTime.now()
      .toUtc()
      .add(Duration(days: days))
      .toIso8601String()
      .substring(0, 10),
  'direction': 'outbound',
  'status': status,
  'source': 'confirmation',
  'pickupOccurrenceId': 'pickup',
  'dropoffOccurrenceId': 'dropoff',
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};

/// The trip after [reservation], so Home has something left to list.
Map<String, Object?> returnReservation() => {
  ...reservation(id: 'back', days: 2),
  'tripId': 'trip-back',
  'direction': 'return',
};

Map<String, Object?> membership({bool active = true}) => {
  'membership': null,
  'coverage': active
      ? {
          'id': 'period',
          'startsAt': timestamp,
          'endsAt': '2030-11-10T00:00:00Z',
          'state': 'open',
          'paused': false,
          'renewalMode': 'manual',
        }
      : null,
  'upcomingCoverage': null,
  'lastCoverageEndedAt': null,
  'commute': null,
  'access': {'canReserve': active, 'blocks': []},
  'entitlements': {
    'remainingRides': active ? 12 : 0,
    for (final key in ['credit', 'heldCredit', 'availableCredit'])
      key: {'amountMinor': 0, 'currency': 'GHS'},
  },
};

Fixture homeFixture({bool empty = false, bool returning = false}) {
  final f = Fixture();
  f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
  f.reply = (r) {
    if (r.path == '/v1/me') {
      return jsonResponse({'data': account('Kofi Mensah')});
    }
    if (r.path == '/v1/me/membership') {
      return jsonResponse({'data': membership(active: !empty)});
    }
    if (r.path == '/v1/me/reservations') {
      return jsonResponse(
        page(empty ? [] : [reservation(), if (returning) returnReservation()]),
      );
    }
    if (returning && r.path == '/v1/me/reservations/back') {
      return jsonResponse({
        'data': {
          'reservation': returnReservation(),
          'route': {'id': 'route', 'name': 'Adenta to Airport City'},
          'trip': {
            'id': 'trip-back',
            'scheduledAt': '${returnReservation()['travelDate']}T17:00:00Z',
            'status': 'scheduled',
          },
          'pickupStop': {
            'occurrenceId': 'pickup-back',
            'name': 'Airport City',
            'location': {'latitude': 5.6, 'longitude': -.2},
            'ordinal': 1,
          },
          'dropoffStop': {
            'occurrenceId': 'dropoff-back',
            'name': 'Adenta',
            'location': {'latitude': 5.7, 'longitude': -.1},
            'ordinal': 2,
          },
        },
      });
    }
    if (r.path == '/v1/me/reservations/seat') {
      return jsonResponse({
        'data': {
          'reservation': reservation(),
          'route': {'id': 'route', 'name': 'Adenta to Airport City'},
          'trip': {
            'id': 'trip',
            'scheduledAt': '${reservation()['travelDate']}T06:30:00Z',
            'status': 'scheduled',
          },
          'pickupStop': {
            'occurrenceId': 'pickup',
            'name': 'Adenta',
            'location': {'latitude': 5.7, 'longitude': -.1},
            'ordinal': 1,
          },
          'dropoffStop': {
            'occurrenceId': 'dropoff',
            'name': 'Airport City',
            'location': {'latitude': 5.6, 'longitude': -.2},
            'ordinal': 2,
          },
        },
      });
    }
    return jsonResponse({
      'error': {'code': 'unavailable', 'message': 'Try again'},
    }, 503);
  };
  return f;
}

Future<void> mountHome(
  WidgetTester tester,
  Fixture f, {
  bool dark = false,
  bool settle = true,
  CommuterNotifications? notifications,
  double scale = 1,
  Size size = const Size(390, 844),
  DateTime Function() now = DateTime.now,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
  final platform = tester.platformDispatcher;
  platform.platformBrightnessTestValue = dark
      ? Brightness.dark
      : Brightness.light;
  addTearDown(platform.clearPlatformBrightnessTestValue);
  final controller = AppThemeController();
  addTearDown(controller.dispose);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        trotxiClientProvider.overrideWithValue(f.api),
        homeClockProvider.overrideWithValue(now),
      ],
      child: AppThemeControllerScope(
        controller: controller,
        child: ListenableBuilder(
          listenable: controller,
          builder: (context, _) => MaterialApp(
            theme: AppTheme.lightTheme,
            darkTheme: AppTheme.darkTheme,
            themeMode: controller.themeMode,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(scale)),
              child: notifications == null
                  ? child!
                  : CommuterNotificationsScope(
                      notifications: notifications,
                      child: child!,
                    ),
            ),
            home: RepaintBoundary(
              key: const ValueKey('figma-home-render'),
              child: HomePage(client: f.api, now: now),
            ),
          ),
        ),
      ),
    ),
  );
  // Flush the account read first. Home starts its own reads on mount,
  // and static placeholders do not schedule animation frames for the test.
  await tester.pump(Duration.zero);
  if (settle) {
    await tester.pumpAndSettle();
    // An empty membership starts the separate request and payment lookup.
    await tester.pump(Duration.zero);
    await tester.pumpAndSettle();
  }
}

void main() {
  testWidgets(
    'confirmed journey, quick actions and navigation use at least 12px',
    (tester) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      await mountHome(
        tester,
        f,
        now: () => DateTime.now().toUtc().copyWith(hour: 4),
      );
      for (final label in [
        'Seat',
        'Pickup info',
        'Call driver',
        'Home',
        'Trips',
        'Wallet',
        'Profile',
      ]) {
        expect(
          tester.widget<Text>(find.text(label).first).style!.fontSize,
          greaterThanOrEqualTo(12),
          reason: label,
        );
      }
      await tester.pumpWidget(const SizedBox());
    },
  );
  testWidgets('at 2x the greeting and every tab label remain readable', (
    tester,
  ) async {
    await loadCommuterFonts();
    final f = homeFixture();
    addTearDown(f.api.dispose);
    await mountHome(
      tester,
      f,
      scale: 2,
      now: () => DateTime.now().toUtc().copyWith(hour: 4),
    );
    final greeting = tester.renderObject<RenderParagraph>(
      find.text('Good morning, Kofi'),
    );
    expect(greeting.didExceedMaxLines, isFalse);
    for (final label in ['Home', 'Trips', 'Wallet', 'Profile']) {
      final tab = find.text(label).last;
      expect(tester.getSize(tab).height, lessThan(40), reason: label);
    }
    expect(
      tester.getTopLeft(find.text('Wallet').last).dy,
      greaterThan(tester.getBottomLeft(find.text('Home').last).dy),
    );
    await tester.pumpWidget(const SizedBox());
  });
  test('Figma source colours replace the lime palette', () {
    expect(AppSemanticColors.dark.backgroundDefault, const Color(0xFF0E110F));
    expect(AppSemanticColors.dark.surfaceStrong, const Color(0xFF1F2822));
    expect(
      AppSemanticColors.dark.actionPrimaryDefault,
      const Color(0xFF058740),
    );
    expect(AppSemanticColors.dark.actionOnPrimary, Colors.white);
    expect(AppSemanticColors.light.backgroundDefault, const Color(0xFFF8FAF9));
    expect(AppSemanticColors.light.surfaceStrong, const Color(0xFF061421));
    expect(
      AppSemanticColors.light.actionPrimaryDefault,
      const Color(0xFF058740),
    );
  });

  for (final dark in [false, true]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets('compact home and dock fit 320px dark=$dark scale=$scale', (
        tester,
      ) async {
        final f = homeFixture(returning: true);
        addTearDown(f.api.dispose);
        await mountHome(
          tester,
          f,
          dark: dark,
          scale: scale,
          size: const Size(320, 720),
        );
        expect(tester.takeException(), isNull);
        await tester.scrollUntilVisible(
          find.text('Quick actions'),
          150,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Call driver'), findsOneWidget);
        expect(find.text('Share trip'), findsOneWidget);
        for (final name in ['home', 'trips', 'wallet', 'profile', 'search']) {
          final target = find.byKey(ValueKey('dock-$name'));
          expect(tester.getSize(target).width, greaterThanOrEqualTo(44));
          expect(tester.getSize(target).height, greaterThanOrEqualTo(44));
          expect(tester.getBottomRight(target).dy, lessThanOrEqualTo(720));
        }
        await tester.scrollUntilVisible(
          find.text('Upcoming'),
          300,
          scrollable: find
              .descendant(
                of: find.byType(HomeTab),
                matching: find.byType(Scrollable),
              )
              .first,
          maxScrolls: 30,
        );
        await tester.pumpAndSettle();
        expect(find.text('Airport City → Adenta'), findsWidgets);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      });
    }
  }

  testWidgets('home shows real balance, pickup, and shared detail request', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    await mountHome(tester, f);
    await tester.scrollUntilVisible(
      find.text('12 rides remaining'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('12 rides remaining'), findsOneWidget);
    expect(find.text('Pickup info'), findsOneWidget);
    expect(
      f.requests.where((r) => r.path == '/v1/me/reservations/seat'),
      hasLength(1),
    );
    await tester.scrollUntilVisible(
      find.byTooltip('Switch to dark mode'),
      -200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Switch to dark mode'));
    await tester.pumpAndSettle();
    expect(
      Theme.of(tester.element(find.byType(HomePage))).brightness,
      Brightness.dark,
    );
    await tester.tap(find.byTooltip('Use device appearance'));
    await tester.pumpAndSettle();
    expect(
      Theme.of(tester.element(find.byType(HomePage))).brightness,
      Brightness.light,
    );
    await tester.scrollUntilVisible(
      find.text('12 rides remaining'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('12 rides remaining'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('dock-search')));
    await tester.pumpAndSettle();
    expect(find.byType(TextField), findsWidgets);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('empty home never advertises an active plan or pickup', (
    tester,
  ) async {
    final f = homeFixture(empty: true);
    addTearDown(f.api.dispose);
    await mountHome(tester, f);
    expect(find.text('Plan your commute'), findsOneWidget);
    expect(find.text('Commute plan active'), findsNothing);
    expect(find.text('Pickup info'), findsNothing);
    expect(find.text('Find my commute'), findsOneWidget);
    expect(
      find.text('Your next reservation will appear here.'),
      findsOneWidget,
    );
    await tester.pumpWidget(const SizedBox());
  });

  for (final viaInbox in [false, true]) {
    testWidgets(
      'home refreshes after returning from ${viaInbox ? 'inbox' : 'Wallet'}',
      (tester) async {
        final f = homeFixture();
        addTearDown(f.api.dispose);
        final originalReply = f.reply;
        var changed = false;
        f.reply = (r) {
          if (r.path == '/v1/me/membership') {
            return jsonResponse({'data': membership(active: !changed)});
          }
          if (r.path == '/v1/me/reservations' && changed) {
            return jsonResponse(page([]));
          }
          if ([
            '/v1/me/notifications',
            '/v1/me/ride-entries',
            '/v1/me/purchases',
          ].contains(r.path)) {
            return jsonResponse(page([]));
          }
          return originalReply(r);
        };
        await mountHome(tester, f);
        await tester.scrollUntilVisible(
          find.text('12 rides remaining'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('12 rides remaining'), findsOneWidget);
        if (viaInbox) {
          final bell = find.byTooltip('Open notifications');
          await tester.scrollUntilVisible(
            bell,
            -180,
            scrollable: find.byType(Scrollable).first,
          );
          await tester.pumpAndSettle();
          await tester.tap(bell);
        } else {
          await tester.tap(find.byKey(const ValueKey('dock-wallet')));
        }
        await tester.pumpAndSettle();
        changed = true;
        if (viaInbox) {
          await tester.pageBack();
        } else {
          await tester.tap(find.byKey(const ValueKey('dock-home')));
        }
        await tester.pumpAndSettle();
        expect(find.text('12 rides remaining'), findsNothing);
        await tester.scrollUntilVisible(
          find.text('Plan your commute'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Plan your commute'), findsOneWidget);
        await tester.scrollUntilVisible(
          find.text('Upcoming'),
          300,
          scrollable: find
              .descendant(
                of: find.byType(HomeTab),
                matching: find.byType(Scrollable),
              )
              .first,
        );
        await tester.pumpAndSettle();
        expect(
          find.text('Your next reservation will appear here.'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  test(
    'upcoming selects earliest active reservation, not cancelled/history',
    () async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      f.reply = (r) => jsonResponse(
        page([
          reservation(id: 'later', days: 4),
          reservation(id: 'cancelled', status: 'operator_cancelled'),
          reservation(id: 'old', days: -1),
          reservation(id: 'next', days: 1, status: 'pending'),
        ]),
      );
      final container = ProviderContainer();
      addTearDown(container.dispose);
      expect(
        (await container.read(
          homeJourneyWindowProvider(f.api).future,
        )).next?.id,
        'next',
      );
    },
  );

  const output = String.fromEnvironment('DESIGN_OUTPUT');
  if (output.isNotEmpty) {
    for (final dark in [false, true]) {
      testWidgets('render full Figma home ${dark ? 'dark' : 'light'}', (
        tester,
      ) async {
        final f = homeFixture();
        addTearDown(f.api.dispose);
        final previousShadows = debugDisableShadows;
        debugDisableShadows = false;
        try {
          await loadCommuterFonts();
          await mountHome(tester, f, dark: dark);
          await expectLater(
            find.byKey(const ValueKey('figma-home-render')),
            matchesGoldenFile(
              '$output/figma-home-${dark ? 'dark' : 'light'}.png',
            ),
          );
          await tester.pumpWidget(const SizedBox());
        } finally {
          debugDisableShadows = previousShadows;
        }
      });
    }
  }
}
