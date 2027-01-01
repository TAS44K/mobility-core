import 'dart:async';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/cache/offline_boarding.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/main.dart';
import 'commuter_fonts.dart';
import 'replacement_fixture.dart';

Map<String, Object?> sampleRow(
  DateTime departure, {
  String id = 'ride',
  String status = 'reserved',
  String tripStatus = 'scheduled',
}) => {
  'id': id,
  'tripId': 'trip-$id',
  'direction': id == 'ride' ? 'outbound' : 'return',
  'travelDate': departure.toIso8601String().substring(0, 10),
  'status': status,
  'source': 'confirmation',
  'journeyConfirmed': true,
  'tripStatus': tripStatus,
  'tripScheduledAt': departure.toIso8601String(),
  'pickupOccurrenceId': 'pickup',
  'dropoffOccurrenceId': 'dropoff',
  'version': 1,
  'createdAt': timestamp,
  'updatedAt': timestamp,
};

Map<String, Object?> sampleDetail(Map<String, Object?> row) => {
  'reservation': row,
  'route': {'id': 'route', 'name': 'Test corridor'},
  'trip': {
    'id': row['tripId'],
    'scheduledAt': row['tripScheduledAt'],
    'status': row['tripStatus'],
  },
  for (final pickup in [true, false])
    (pickup ? 'pickupStop' : 'dropoffStop'): {
      'occurrenceId': pickup ? 'pickup' : 'dropoff',
      'name': pickup ? 'Okponglo' : 'Circle',
      'location': {'latitude': 5.6, 'longitude': -.1},
      'ordinal': pickup ? 1 : 2,
    },
};

ResponseBody tripResponse(String id, DateTime departure, String status) =>
    jsonResponse({
      'data': {
        'id': id,
        'status': status,
        'serviceDate': departure.toDate().toString(),
        'scheduledAt': departure.toIso8601String(),
        'departureId': 'run',
        'runNumber': 1,
        'routeId': 'route',
        'patternId': 'pattern',
        'patternVersionId': 'version',
        'direction': 'outbound',
      },
    });

ResponseBody offline(RequestOptions r) => throw DioException(
  requestOptions: r,
  type: DioExceptionType.connectionError,
);

Future<Fixture> makeFixture() async {
  final f = Fixture();
  await f.signedIn();
  await f.api.load();
  return f;
}

Future<Fixture> signedInFixture(WidgetTester t) async {
  final pending = makeFixture();
  await t.pump(const Duration(milliseconds: 500));
  final f = await pending;
  expect(f.api.currentAccount?.id, 'rider-Ama');
  return f;
}

void serve(
  Fixture f,
  DateTime now, {
  DateTime? departure,
  String id = 'ride',
  String status = 'reserved',
}) {
  final row = sampleRow(
    departure ?? now.add(const Duration(minutes: 20)),
    id: id,
    status: status,
  );
  f.reply = (r) => switch (r.path) {
    '/v1/me/reservations' => jsonResponse(page([row])),
    _ when r.path == '/v1/me/reservations/$id' => jsonResponse({
      'data': sampleDetail(row),
    }),
    _ when r.path == '/v1/me/reservations/$id/pass' => jsonResponse({
      'data': {
        'reservationId': id,
        'tripId': 'trip-$id',
        'boardingCode': id == 'ride' ? 'A3BC' : 'W7XY',
        'qrToken': 'rotating-proof',
        'expiresAt': now.add(const Duration(seconds: 60)).toIso8601String(),
      },
    }),
    _ => throw StateError('Unexpected request'),
  };
}

Future<void> showPass(
  WidgetTester t,
  Fixture f,
  DateTime Function() now, {
  String? id = 'ride',
}) async {
  await t.pumpWidget(const SizedBox());
  await t.pumpWidget(
    MaterialApp(
      theme: AppTheme.lightTheme,
      home: PassTab(client: f.api, initialReservationId: id, now: now),
    ),
  );
  await t.pumpAndSettle();
}

void main() {
  setUpAll(loadCommuterFonts);
  testWidgets(
    'a failed renewal replaces the QR with this journey’s masked offline code',
    (t) async {
      final f = await signedInFixture(t);
      var now = DateTime.now().toUtc();
      serve(f, now);
      await showPass(t, f, () => now);
      expect(find.byType(BoardingQr), findsOneWidget);
      f.reply = offline;
      now = now.add(const Duration(minutes: 1));
      await t.pump(const Duration(minutes: 1));
      await t.pumpAndSettle();
      expect(find.byType(BoardingQr), findsNothing);
      expect(find.text('Offline boarding code'), findsOneWidget);
      expect(find.textContaining('Last updated'), findsOneWidget);
      expect(find.textContaining('Okponglo'), findsOneWidget);
      expect(find.textContaining('Circle'), findsOneWidget);
      expect(find.text('A 3 B C'), findsNothing);
      await t.tap(find.byTooltip('Show code'));
      await t.pump();
      expect(find.text('A 3 B C'), findsOneWidget);
      expect(f.storage.values.values.join(), isNot(contains('rotating-proof')));
      expect(f.storage.values.values.join(), isNot(contains('latitude')));
      await t.pumpWidget(const SizedBox());
      f.api.dispose();
    },
  );

  testWidgets(
    'an offline restart offers the saved journey without opening Home',
    (t) async {
      final f = await signedInFixture(t);
      final now = DateTime.now().toUtc();
      serve(f, now);
      await showPass(t, f, () => now);
      await t.pumpWidget(const SizedBox());
      final restored = Fixture()..reply = offline;
      f.api.dispose();
      restored.storage.values.addAll(f.storage.values);
      await t.pumpWidget(TrotxiCommuterApp(client: restored.api));
      await t.pumpAndSettle();
      expect(find.text('Offline boarding code'), findsOneWidget);
      expect(find.byType(BoardingQr), findsNothing);
      expect(restored.api.currentAccount, isNull);
      expect(restored.requests.map((r) => r.path), ['/bootstrap']);
      expect(find.text('Try again'), findsOneWidget);
      await t.pumpWidget(const SizedBox());
      restored.api.dispose();
    },
  );
  testWidgets(
    'a restart respects biometric lock before showing even journey details',
    (t) async {
      final f = await signedInFixture(t);
      final now = DateTime.now().toUtc();
      serve(f, now);
      await showPass(t, f, () => now);
      await t.pumpWidget(const SizedBox());
      f.api.dispose();
      final restored = Fixture()..reply = offline;
      restored.storage.values.addAll(f.storage.values);
      restored
              .storage
              .values['${restored.store.scope.storageKey}.biometric-unlock'] =
          'enabled';
      await t.pumpWidget(TrotxiCommuterApp(client: restored.api));
      await t.pumpAndSettle();
      expect(restored.api.offlineStartup, isTrue);
      expect(find.text('Unlock Trotxi'), findsOneWidget);
      expect(find.textContaining('Okponglo'), findsNothing);
      expect(find.byTooltip('Show code'), findsNothing);
      await t.pumpWidget(const SizedBox());
      restored.api.dispose();
    },
  );

  testWidgets(
    'return and going stay separate and the requested leg cannot borrow another pass',
    (t) async {
      final f = await signedInFixture(t);
      final now = DateTime.now().toUtc();
      serve(f, now, status: 'pending');
      await showPass(t, f, () => now);
      serve(f, now, id: 'back', departure: now.add(const Duration(hours: 6)));
      await showPass(t, f, () => now, id: 'back');
      f.reply = offline;
      await showPass(t, f, () => now, id: 'other');
      expect(find.byTooltip('Show code'), findsNothing);
      await showPass(t, f, () => now, id: 'back');
      await t.tap(find.byTooltip('Show code'));
      await t.pump();
      expect(find.text('W 7 X Y'), findsOneWidget);
      expect(find.text('A 3 B C'), findsNothing);
      await showPass(t, f, () => now, id: null);
      expect(find.textContaining('Coming back'), findsOneWidget);
      expect(find.textContaining('Going'), findsOneWidget);
      expect(find.byTooltip('Show code'), findsNWidgets(2));
      expect(find.byType(BoardingQr), findsNothing);
      serve(f, now);
      await t.ensureVisible(find.text('Try again'));
      await t.tap(find.text('Try again'));
      await t.pumpAndSettle();
      expect(find.byType(BoardingQr), findsOneWidget);
      expect(find.text('Offline boarding code'), findsNothing);
      await t.pumpWidget(const SizedBox());
      f.api.dispose();
    },
  );

  testWidgets(
    'a fresh Home code can be used at 2x text and is hidden after backgrounding',
    (t) async {
      final f = await signedInFixture(t);
      final now = DateTime.now().toUtc();
      serve(f, now);
      final pending = f.api.reservationDetail('ride');
      await t.pump(const Duration(milliseconds: 500));
      await pending;
      await t.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: HomeBoardingCode(
              client: f.api,
              reservationId: 'ride',
              tripId: 'trip-ride',
            ),
          ),
        ),
      );
      await t.tap(find.text('Show code'));
      await t.pumpAndSettle();
      expect(f.api.offlineBoarding.journeys().single.code, 'A3BC');
      await t.tap(find.text('Hide code'));
      await t.pumpAndSettle();
      final count = f.requests.length;
      f.reply = offline;
      await t.tap(find.text('Show code'));
      await t.pumpAndSettle();
      expect(find.text('Offline boarding code'), findsOneWidget);
      expect(f.requests.length, count + 1);
      expect(f.requests.last.path, endsWith('/pass'));
      await t.pumpWidget(const SizedBox());
      await t.binding.setSurfaceSize(const Size(320, 640));
      addTearDown(() => t.binding.setSurfaceSize(null));
      t.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
      f.reply = offline;
      await t.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(body: SavedBoardingButton(client: f.api)),
        ),
      );
      await t.tap(find.text('Show saved code'));
      await t.pumpAndSettle();
      await t.ensureVisible(find.byTooltip('Show code'));
      await t.pumpAndSettle();
      await t.tap(find.byTooltip('Show code'));
      await t.pumpAndSettle();
      expect(find.text('A 3 B C'), findsOneWidget);
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await t.pump();
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await t.pumpAndSettle();
      expect(find.text('A 3 B C'), findsNothing);
      expect(find.byTooltip('Show code'), findsOneWidget);
      await t.pumpWidget(const SizedBox());
      f.api.dispose();
    },
  );

  for (final status in [403, 404, 409, 500]) {
    testWidgets(
      'HTTP $status is not offline and never substitutes a saved code',
      (t) async {
        final f = await signedInFixture(t);
        final now = DateTime.now().toUtc();
        serve(f, now);
        await showPass(t, f, () => now);
        expect(f.api.offlineBoarding.journeys(), hasLength(1));
        f.reply = (r) => jsonResponse({
          'error': {'code': 'error', 'message': 'Unavailable'},
        }, status);
        await showPass(t, f, () => now);
        expect(find.byType(BoardingQr), findsNothing);
        expect(find.byTooltip('Show code'), findsNothing);
        expect(
          f.api.offlineBoarding.journeys(),
          hasLength(status == 500 ? 1 : 0),
        );
        await t.pumpWidget(const SizedBox());
        f.api.dispose();
      },
    );
  }

  Future<Fixture> withJourney() async {
    final f = await makeFixture();
    addTearDown(f.api.dispose);
    final now = DateTime.now().toUtc();
    serve(f, now);
    await f.api.reservationDetail('ride');
    await f.api.issuePass('ride');
    await f.api.offlineBoarding.settled;
    expect(f.storage.values.values.join(), contains('A3BC'));
    return f;
  }

  test(
    'sign-out clears secure storage and blocks late network replies',
    () async {
      final f = await withJourney();
      final store = f.api.offlineBoarding;
      f.reply = (r) => jsonResponse({}, 204);
      await f.api.signOut();
      store.remember('ride', 'A3BC');
      await store.settled;
      expect(store.journeys(), isEmpty);
      expect(f.storage.values.values.join(), isNot(contains('A3BC')));
    },
  );

  for (final situation in [
    'different login',
    'different owner',
    'missing session',
    'bad data',
  ]) {
    test('offline restart rejects a record with $situation', () async {
      final f = await withJourney();
      final next = Fixture()..reply = offline;
      addTearDown(next.api.dispose);
      next.storage.values.addAll(f.storage.values);
      switch (situation) {
        case 'different login':
          await next.store.saveTokens(
            accessToken: 'second',
            refreshToken: 'replacement',
          );
        case 'different owner':
          await next.api.offlineBoarding.restore(account: 'someone-else');
        case 'missing session':
          next.storage.values.remove(next.store.scope.storageKey);
        default:
          next.storage.values.updateAll(
            (k, v) => v.contains('A3BC') ? 'bad' : v,
          );
      }
      await next.api.load();
      expect(next.api.offlineStartup, isFalse);
      expect(next.api.offlineBoarding.journeys(), isEmpty);
      expect(next.storage.values.values.join(), isNot(contains('A3BC')));
    });
  }

  for (final state in [
    'cancelled',
    'completed',
    'declined',
    'boarded',
    'missing',
  ]) {
    test(
      'an authoritative $state reservation removes only a covered journey',
      () async {
        final f = await withJourney();
        final store = f.api.offlineBoarding;
        final old = store.journeys().single;
        final row = sampleRow(
          old.departure!,
          tripStatus: ['completed', 'cancelled'].contains(state)
              ? state
              : 'scheduled',
          status: ['declined', 'boarded'].contains(state) ? state : 'reserved',
        );
        f.reply = (r) => jsonResponse(page([]));
        final other = old.day.subtract(const Duration(days: 1)).toDate();
        await f.api.reservations(from: other, to: other);
        expect(store.journeys(), hasLength(1));
        f.reply = (r) => jsonResponse(page([if (state != 'missing') row]));
        await f.api.reservations(from: old.day.toDate(), to: old.day.toDate());
        await store.settled;
        expect(store.journeys(), isEmpty);
        expect(f.storage.values.values.join(), isNot(contains('A3BC')));
      },
    );
  }

  for (final change in ['bus assigned', 'another bus', 'new time', 'trip']) {
    test('a saved code survives a booking change: $change', () async {
      final f = await withJourney();
      final store = f.api.offlineBoarding;
      final old = store.journeys().single;
      final later = old.departure!.add(const Duration(hours: 1));
      final row = {...sampleRow(old.departure!), 'version': 2};
      if (change == 'another bus') row['tripId'] = 'other-bus';
      if (change == 'new time') {
        row['tripScheduledAt'] = later.toIso8601String();
      }
      if (change == 'trip') {
        f.reply = (_) => tripResponse(old.trip, later, 'scheduled');
        await f.api.trip(old.trip);
      } else {
        f.reply = (_) => jsonResponse(page([row]));
        await f.api.reservations(from: old.day.toDate(), to: old.day.toDate());
      }
      await store.settled;
      final now = store.journeys().single;
      expect(now.code, 'A3BC');
      expect(now.stops, 'Okponglo to Circle');
      expect(now.trip, change == 'another bus' ? 'other-bus' : old.trip);
      expect(
        now.departure,
        change == 'new time' || change == 'trip' ? later : old.departure,
      );
      // The same facts must still be there after the app restarts offline.
      final next = Fixture()..reply = offline;
      addTearDown(next.api.dispose);
      next.storage.values.addAll(f.storage.values);
      await next.api.load();
      expect(next.api.offlineStartup, isTrue);
      expect(next.api.offlineBoarding.journeys().single.code, 'A3BC');
      expect(next.api.offlineBoarding.journeys().single.trip, now.trip);

      // A slow reply from before the change cannot undo it.
      if (change == 'another bus') {
        f.reply = (_) => jsonResponse(page([sampleRow(old.departure!)]));
        await f.api.reservations(from: old.day.toDate(), to: old.day.toDate());
        expect(store.journeys().single.trip, 'other-bus');
      }
    });
  }

  test(
    'Home saves codes for the next day once, without opening a pass',
    () async {
      final f = await makeFixture();
      addTearDown(f.api.dispose);
      final now = DateTime.now().toUtc();
      final rows = [
        sampleRow(now.add(const Duration(hours: 1))),
        sampleRow(now.add(const Duration(hours: 9)), id: 'back'),
        sampleRow(now.add(const Duration(hours: 30)), id: 'later'),
        {
          ...sampleRow(now.add(const Duration(hours: 2)), id: 'unconfirmed'),
          'status': 'pending',
          'journeyConfirmed': false,
        },
      ];
      var online = false, serverUp = false;
      f.reply = (r) {
        if (r.path == '/v1/me/reservations') return jsonResponse(page(rows));
        if (!online) return offline(r);
        final id = r.path.split('/')[4];
        if (id == 'back' && !serverUp) {
          return jsonResponse({
            'error': {'code': 'error', 'message': 'Unavailable'},
          }, 500);
        }
        return jsonResponse({
          'data': {
            'reservationId': id,
            'tripId': 'trip-$id',
            'boardingCode': 'A3BC',
            'qrToken': 'rotating-proof',
            'expiresAt': now.add(const Duration(seconds: 60)).toIso8601String(),
          },
        });
      };
      final read = await f.api.reservations(
        from: now.toDate(),
        to: now.add(const Duration(days: 2)).toDate(),
      );
      int passes() => f.requests.where((r) => r.path.endsWith('/pass')).length;
      await f.api.saveBoardingCodes(read, now);
      expect(passes(), 1);
      expect(f.api.offlineBoarding.journeys(), isEmpty);
      online = true;
      await f.api.saveBoardingCodes(read, now);
      expect(passes(), 3);
      expect(f.api.offlineBoarding.journeys().single.id, 'ride');
      serverUp = true;
      await f.api.saveBoardingCodes(read, now);
      expect(passes(), 4);
      expect(f.api.offlineBoarding.journeys().map((j) => j.id), [
        'ride',
        'back',
      ]);
      await f.api.saveBoardingCodes(read, now);
      expect(passes(), 4);
      await f.api.offlineBoarding.settled;
      expect(f.storage.values.values.join(), isNot(contains('rotating-proof')));
    },
  );

  test('a slow list cannot bring back a declined ride, and confirming it '
      'again saves its code again', () async {
    final f = await withJourney();
    final store = f.api.offlineBoarding;
    final day = store.journeys().single.day.toDate();
    final departure = store.journeys().single.departure!;
    final now = DateTime.now().toUtc();
    Future<List<wire.Reservation>> read(String status, int version) {
      serve(f, now, departure: departure);
      final pass = f.reply;
      f.reply = (r) => r.path == '/v1/me/reservations'
          ? jsonResponse(
              page([
                {...sampleRow(departure, status: status), 'version': version},
              ]),
            )
          : pass(r);
      return f.api.reservations(from: day, to: day);
    }

    await read('declined', 2);
    expect(store.journeys(), isEmpty);
    final stale = await read('reserved', 1);
    expect(store.knows('ride'), isFalse);
    await f.api.saveBoardingCodes(stale, now);
    expect(store.journeys(), isEmpty);
    await f.api.saveBoardingCodes(await read('reserved', 3), now);
    expect(store.journeys().single.code, 'A3BC');
    await read('declined', 4);
    await f.api.saveBoardingCodes(await read('reserved', 5), now);
    expect(store.journeys().single.code, 'A3BC');
  });

  for (final source in ['list', 'detail', 'trip']) {
    test(
      'a confirmed rider keeps the code when their bus is cancelled: $source',
      () async {
        final f = await withJourney();
        final store = f.api.offlineBoarding;
        final old = store.journeys().single;
        final day = old.day.toDate();
        final row = sampleRow(old.departure!, status: 'pending');
        f.reply = (_) => jsonResponse(page([row]));
        await f.api.reservations(from: day, to: day);
        final cancelled = {...row, 'version': 2, 'tripStatus': 'cancelled'};
        f.reply = (_) => switch (source) {
          'list' => jsonResponse(page([cancelled])),
          'detail' => jsonResponse({'data': sampleDetail(cancelled)}),
          _ => tripResponse(old.trip, old.departure!, 'cancelled'),
        };
        switch (source) {
          case 'list':
            await f.api.reservations(from: day, to: day);
          case 'detail':
            await f.api.reservationDetail('ride');
          default:
            await f.api.trip(old.trip);
        }
        final waiting = store.journeys().single;
        expect(waiting.code, 'A3BC');
        expect(waiting.stops, 'Okponglo to Circle');
        expect(waiting.departure, isNull);
        f.reply = (_) => jsonResponse(
          page([
            {...sampleRow(old.departure!), 'tripId': 'new-bus', 'version': 3},
          ]),
        );
        await f.api.reservations(from: day, to: day);
        expect(store.journeys().single.trip, 'new-bus');
        expect(store.journeys().single.departure, old.departure);
      },
    );
  }

  test(
    'decline clears a code immediately, without a second list request',
    () async {
      final f = await withJourney();
      final store = f.api.offlineBoarding;
      final old = store.journeys().single;
      f.reply = (_) => jsonResponse({
        'data': {
          'reservation': sampleRow(old.departure!, status: 'declined'),
          'pass': null,
        },
      });
      await f.api.decideReservation(
        wire.ReservationDecision(
          (b) => b
            ..decision = wire.ReservationDecisionDecisionEnum.decline
            ..direction = wire.ReservationDecisionDirectionEnum.outbound
            ..travelDate = old.day.toDate(),
        ),
      );
      await store.settled;
      expect(store.journeys(), isEmpty);
      expect(f.storage.values.values.join(), isNot(contains('A3BC')));
    },
  );

  testWidgets(
    'an overnight journey expires in memory and on disk at its cutoff',
    (t) async {
      final f = await signedInFixture(t);
      final departure = DateTime.utc(2027, 1, 1, 23, 45);
      var clock = departure.add(const Duration(hours: 1, minutes: 59));
      final store = OfflineBoarding(f.store, clock: () => clock)
        ..attach('rider-Ama');
      serve(f, clock, departure: departure);
      final pending = f.api.reservationDetail('ride');
      await t.pump(const Duration(milliseconds: 500));
      final detail = await pending;
      store
        ..observe(detail.reservation, detail: detail)
        ..remember('ride', 'A3BC');
      await t.pump();
      expect(store.journeys(), hasLength(1));
      expect(f.storage.values.values.join(), contains('A3BC'));
      clock = clock.add(const Duration(minutes: 1));
      await t.pump(const Duration(minutes: 1));
      expect(store.journeys(), isEmpty);
      expect(f.storage.values.values.join(), isNot(contains('A3BC')));
      store.dispose();
      f.api.dispose();
    },
  );

  for (final change in [
    'cancelled',
    'reassigned',
    'rescheduled',
    'new version',
    'bus assigned',
    'detail rescheduled',
    'trip rescheduled',
    'decision reassigned',
    'unchanged',
    'outside range',
  ]) {
    testWidgets('first pass in flight during a reservation refresh: $change', (
      t,
    ) async {
      final f = await signedInFixture(t);
      final now = DateTime.now().toUtc();
      final departure = now.add(const Duration(minutes: 30));
      serve(f, now, departure: departure);
      final gate = Completer<void>();
      final later = departure.add(const Duration(hours: 1)).toIso8601String();
      if (change == 'bus assigned') {
        serve(f, now, departure: departure, status: 'pending');
      }
      final original = f.reply;
      final refreshed = sampleRow(departure);
      switch (change) {
        case 'cancelled':
          refreshed['tripStatus'] = 'cancelled';
        case 'decision reassigned':
        case 'reassigned':
          refreshed['tripId'] = 'another-run';
        case 'rescheduled':
          refreshed['tripScheduledAt'] = later;
        case 'new version':
        case 'bus assigned':
          refreshed['version'] = 2;
      }
      f.reply = (r) async {
        if (r.path.endsWith('/pass')) await gate.future;
        if (r.path == '/v1/me/reservations') {
          return jsonResponse(page([if (change != 'outside range') refreshed]));
        }
        return original(r);
      };
      await t.pumpWidget(
        MaterialApp(
          home: PassTab(
            client: f.api,
            initialReservationId: 'ride',
            now: () => now,
          ),
        ),
      );
      await t.pump(const Duration(milliseconds: 500));
      expect(f.requests.last.path, endsWith('/pass'));
      final day = change == 'outside range'
          ? departure.add(const Duration(days: 1)).toDate()
          : departure.toDate();
      final Future<Object> reading;
      if (change == 'detail rescheduled') {
        final detail = sampleDetail(refreshed);
        (detail['trip'] as Map<String, Object?>)['scheduledAt'] = later;
        f.reply = (_) => jsonResponse({'data': detail});
        reading = f.api.reservationDetail('ride');
      } else if (change == 'trip rescheduled') {
        f.reply = (_) => tripResponse(
          'trip-ride',
          departure.add(const Duration(hours: 1)),
          'scheduled',
        );
        reading = f.api.trip('trip-ride');
      } else if (change == 'decision reassigned') {
        f.reply = (_) => jsonResponse({
          'data': {'reservation': refreshed, 'pass': null},
        });
        reading = f.api.decideReservation(
          wire.ReservationDecision(
            (b) => b
              ..travelDate = day
              ..direction = wire.ReservationDecisionDirectionEnum.outbound
              ..decision = wire.ReservationDecisionDecisionEnum.confirm,
          ),
        );
      } else {
        reading = f.api.reservations(from: day, to: day);
      }
      await t.pump(const Duration(milliseconds: 500));
      await reading;
      gate.complete();
      await t.pumpAndSettle();
      // The server derives the pass from the reservation, not the bus or time.
      final valid = change != 'cancelled';
      expect(find.byType(BoardingQr), valid ? findsOneWidget : findsNothing);
      expect(f.api.offlineBoarding.journeys(), valid ? hasLength(1) : isEmpty);
      expect(
        f.storage.values.values.join(),
        valid ? contains('A3BC') : isNot(contains('A3BC')),
      );
      expect(f.requests.where((r) => r.path.endsWith('/pass')), hasLength(1));
      if (valid) {
        final saved = f.api.offlineBoarding.journeys().single;
        expect(
          saved.departure,
          change.contains('rescheduled') ? DateTime.parse(later) : departure,
        );
        expect(
          saved.trip,
          change.contains('reassigned') ? 'another-run' : 'trip-ride',
        );
      }
      await t.pumpWidget(const SizedBox());
      f.api.dispose();
    });
  }

  test('a pause removes codes for the skipped dates', () async {
    final f = await withJourney();
    final store = f.api.offlineBoarding;
    final day = store.journeys().single.day;
    final resume = day.add(const Duration(days: 2)).toDate();
    f.reply = (_) => jsonResponse({
      'data': {
        'id': 'pause',
        'startDate': day.toDate().toString(),
        'resumeDate': resume.toString(),
        'status': 'scheduled',
        'extensionApplied': false,
      },
    });
    await f.api.createPause(day.toDate(), resume);
    await store.settled;
    expect(store.journeys(), isEmpty);
    expect(f.storage.values.values.join(), isNot(contains('A3BC')));
  });

  test(
    'a completed trip drops the code without another reservation read',
    () async {
      final f = await withJourney();
      final store = f.api.offlineBoarding;
      final j = store.journeys().single;
      f.reply = (_) => tripResponse(j.trip, j.departure!, 'completed');
      await f.api.trip(j.trip);
      await store.settled;
      expect(store.journeys(), isEmpty);
      expect(f.storage.values.values.join(), isNot(contains('A3BC')));
    },
  );
}
