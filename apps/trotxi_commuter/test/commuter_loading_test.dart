import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/commuter_skeleton.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/home_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/reservation_trips_tab.dart';

import 'commuter_fonts.dart';
import 'figma_home_test.dart' show homeFixture, membership, mountHome;
import 'home_decision_ux_test.dart' show journey, withReservations;
import 'replacement_fixture.dart';

void main() {
  setUpAll(loadCommuterFonts);

  void checkLoading(WidgetTester t, String label) {
    final loader = find.bySemanticsLabel(label);
    expect(loader, findsOneWidget);
    expect(find.byType(CommuterSkeleton), findsWidgets);
    final flags = t.getSemantics(loader).flagsCollection;
    expect(flags.isLiveRegion, isTrue);
    expect(flags.isButton, isFalse);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.byType(LinearProgressIndicator), findsNothing);
    expect(t.takeException(), isNull);
  }

  testWidgets(
    'Home keeps the greeting as the account and journey arrive separately',
    (t) async {
      final f = withReservations([], offer: journey(days: 1));
      final original = f.reply;
      final account = Completer<void>(), ride = Completer<void>();
      f.reply = (r) async {
        if (r.path == '/v1/me') await account.future;
        if (r.path == '/v1/me/reservations') await ride.future;
        return original(r);
      };
      await mountHome(t, f, settle: false, dark: true);
      checkLoading(t, 'Loading Home');
      account.complete();
      await t.pumpAndSettle();
      checkLoading(t, 'Loading your journey');
      checkLoading(t, 'Loading upcoming trips');
      expect(find.textContaining('Kofi'), findsOneWidget);
      expect(find.text('No trip to show yet'), findsNothing);
      expect(find.text('Confirm ride'), findsNothing);
      ride.complete();
      await t.pumpAndSettle();
      expect(find.bySemanticsLabel('Loading your journey'), findsNothing);
      expect(find.text('Confirm ride'), findsOneWidget);
    },
  );

  testWidgets(
    'Home waits for the plan and requests before offering a new commute',
    (t) async {
      final f = homeFixture(empty: true);
      addTearDown(f.api.dispose);
      final original = f.reply;
      final plan = Completer<void>(), requests = Completer<void>();
      f.reply = (r) async {
        if (r.path == '/v1/me/membership') await plan.future;
        if (r.path == '/v1/me/standby') {
          await requests.future;
          return jsonResponse(page([]));
        }
        return original(r);
      };
      await mountHome(t, f);
      checkLoading(t, 'Loading your plan');
      plan.complete();
      await t.pumpAndSettle();
      checkLoading(t, 'Loading your requests');
      expect(find.text('Find my commute'), findsNothing);
      requests.complete();
      await t.pumpAndSettle();
      expect(find.text('Find my commute'), findsOneWidget);
    },
  );

  testWidgets(
    'Go to Home refreshes a reservation that vanished after Home loaded',
    (t) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      await mountHome(t, f);
      final original = f.reply;
      f.reply = (r) => switch (r.path) {
        '/v1/me/reservations/seat' ||
        '/v1/me/reservations/seat/pass' => jsonResponse({
          'error': {'code': 'not_found', 'message': 'No journey'},
        }, 404),
        '/v1/me/reservations' => jsonResponse(page([])),
        '/v1/me/membership' => jsonResponse({
          'data': {...membership(), 'nextJourney': journey(days: 1)},
        }),
        _ => original(r),
      };
      final pass = find.byTooltip('Show boarding pass');
      await t.ensureVisible(pass);
      await t.tap(pass);
      await t.pumpAndSettle();
      await t.ensureVisible(find.text('Refresh reservations'));
      await t.tap(find.text('Refresh reservations'));
      await t.pumpAndSettle();
      await t.tap(find.text('Go to Home'));
      await t.pumpAndSettle();
      expect(pass, findsNothing);
      expect(find.text('Confirm ride'), findsOneWidget);
    },
  );

  for (final tab in ['trips', 'wallet']) {
    testWidgets(
      '$tab announces loading, shows retry and recovers at double text size',
      (t) async {
        final f = homeFixture(empty: true);
        addTearDown(f.api.dispose);
        final trips = tab == 'trips';
        await mountHome(
          t,
          f,
          dark: !trips,
          size: const Size(320, 780),
          scale: 2,
        );
        final gate = Completer<void>();
        var fail = true;
        final original = f.reply;
        f.reply = (r) async {
          if (r.path == (trips ? '/v1/me/reservations' : '/v1/me/purchases')) {
            await gate.future;
            if (fail) {
              return jsonResponse({
                'error': {
                  'code': 'unavailable',
                  'message': 'Temporarily unavailable',
                },
              }, 503);
            }
            return jsonResponse(page([]));
          }
          return original(r);
        };
        await t.tap(find.byKey(ValueKey('dock-$tab')));
        await t.pumpAndSettle();
        final label = trips ? 'Loading trips' : 'Loading Wallet';
        final result = trips ? 'No upcoming trips' : 'Commute plan';
        checkLoading(t, label);
        expect(find.text(result), findsNothing);
        gate.complete();
        await t.pumpAndSettle();
        expect(find.bySemanticsLabel(label), findsNothing);
        expect(find.text(result), findsNothing);
        fail = false;
        await t.ensureVisible(find.text('Try again'));
        await t.tap(find.text('Try again'));
        await t.pumpAndSettle();
        expect(find.text(result), findsOneWidget);
      },
    );
  }

  testWidgets(
    'the empty pass takes riders from Trips to confirmation on Home without booking',
    (t) async {
      final f = withReservations([], offer: journey(days: 1));
      await mountHome(t, f, size: const Size(320, 780), scale: 2);
      await t.tap(find.byKey(const ValueKey('dock-trips')));
      await t.pumpAndSettle();
      Navigator.of(
        t.element(find.byType(ReservationTripsTab)),
      ).push(MaterialPageRoute<void>(builder: (_) => PassTab(client: f.api)));
      await t.pumpAndSettle();
      expect(
        find.text('Show this pass to your driver when you board.'),
        findsNothing,
      );
      expect(find.text('No pass yet'), findsOneWidget);
      expect(find.bySemanticsLabel('No boarding pass yet'), findsOneWidget);
      expect(find.text('Refresh reservations'), findsOneWidget);
      final button = find.widgetWithText(FilledButton, 'Go to Home');
      final dock = find.byKey(const ValueKey('home-navigation-phone'));
      expect(t.getBottomRight(button).dy, lessThan(t.getTopLeft(dock).dy));
      expect(find.text('Pass'), findsOneWidget);
      expect(find.bySemanticsLabel('Boarding pass'), findsOneWidget);
      await t.tap(find.text('Go to Home'));
      await t.pumpAndSettle();
      expect(find.byType(PassTab), findsNothing);
      expect(find.byType(HomeTab), findsOneWidget);
      expect(find.text('Confirm ride'), findsOneWidget);
      expect(f.requests.where((r) => r.method != 'GET'), isEmpty);
    },
  );

  testWidgets('pass load and failure never suggest there are no journeys', (
    t,
  ) async {
    final f = homeFixture(empty: true);
    addTearDown(f.api.dispose);
    await mountHome(t, f);
    final gate = Completer<void>();
    final original = f.reply;
    f.reply = (r) async {
      if (r.path != '/v1/me/reservations') return original(r);
      await gate.future;
      return jsonResponse({
        'error': {'code': 'unavailable', 'message': 'Try again'},
      }, 503);
    };
    Navigator.of(
      t.element(find.byType(HomeTab)),
    ).push(MaterialPageRoute<void>(builder: (_) => PassTab(client: f.api)));
    await t.pump();
    await t.pump(const Duration(milliseconds: 500));
    expect(find.text('Go to Home'), findsNothing);
    gate.complete();
    await t.pumpAndSettle();
    expect(find.text('Go to Home'), findsNothing);
    expect(find.text('No boarding pass yet'), findsNothing);
    f.reply = original;
    await t.tap(find.text('Refresh reservations'));
    await t.pumpAndSettle();
    expect(find.text('No boarding pass yet'), findsOneWidget);
    expect(find.text('Go to Home'), findsOneWidget);
    expect(
      t.getSemantics(find.text('Go to Home')).flagsCollection.isButton,
      isTrue,
    );
  });
}
