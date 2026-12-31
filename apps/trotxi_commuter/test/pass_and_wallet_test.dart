import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/wallet_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'replacement_fixture.dart';

void main() {
  setUpAll(() async {
    const output = String.fromEnvironment('BOARDING_OUTPUT');
    if (output.isNotEmpty) {
      await (FontLoader(
        'Poppins',
      )..addFont(rootBundle.load('assets/fonts/Poppins-Regular.ttf'))).load();
      await (FontLoader(
        'MaterialIcons',
      )..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
    }
  });
  late Fixture f;
  late DateTime now;
  late bool offline;
  Map<String, Object?> seat(String id, String direction) => {
    'id': id,
    'tripId': 'trip-$id',
    'travelDate': '2026-09-16',
    'direction': direction,
    'status': 'reserved',
    'source': 'confirmation',
    'pickupOccurrenceId': 'pickup',
    'dropoffOccurrenceId': 'dropoff',
    'createdAt': timestamp,
    'updatedAt': timestamp,
    'version': 1,
  };
  ResponseBody proof(String id, {String code = 'A3BC', String? qrToken}) =>
      jsonResponse({
        'data': {
          'reservationId': id,
          'tripId': 'trip-$id',
          'qrToken':
              qrToken ??
              (const String.fromEnvironment('BOARDING_SAMPLE_QR').isNotEmpty
                  ? const String.fromEnvironment('BOARDING_SAMPLE_QR')
                  : 'proof-$id'),
          'expiresAt': now.add(const Duration(seconds: 10)).toIso8601String(),
          'boardingCode': code,
        },
      });
  setUp(() {
    f = Fixture();
    // Widget timing/selection tests use the real wire serializer, errors and
    // generation guard. Root/shared suites exercise the real auth/OS queue.
    f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
    now = DateTime.utc(2026, 9, 16, 6);
    offline = false;
    f.reply = (o) {
      if (offline) {
        throw DioException(
          requestOptions: o,
          type: DioExceptionType.connectionError,
        );
      }
      if (o.path == '/v1/me/reservations') {
        return jsonResponse(
          page([seat('outbound', 'outbound'), seat('return', 'return')]),
        );
      }
      if (o.path == '/v1/me/reservations/outbound/pass') {
        return proof('outbound');
      }
      if (o.path == '/v1/me/reservations/return/pass') {
        return proof('return', code: 'Z7YX');
      }
      return jsonResponse({
        'error': {'code': 'not_found', 'message': 'No fixture'},
      }, 404);
    };
  });
  Future<void> pump(WidgetTester tester, Widget child) async {
    await tester.binding.setSurfaceSize(const Size(430, 932));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(theme: AppTheme.lightTheme, home: child),
    );
    await tester.pumpAndSettle();
  }

  for (final changed in [false, true]) {
    testWidgets(
      'known journey skips picker, rechecks departure and protects trip identity changed=$changed',
      (tester) async {
        final original = f.reply;
        final row = seat('return', 'return');
        if (changed) row['tripId'] = 'another-trip';
        f.reply = (r) => r.path == '/v1/me/reservations/return'
            ? jsonResponse({
                'data': {
                  'reservation': row,
                  'route': null,
                  'pickupStop': null,
                  'dropoffStop': null,
                  'trip': {
                    'id': row['tripId'],
                    'status': 'scheduled',
                    'scheduledAt': '2026-09-16T17:00:00Z',
                  },
                },
              })
            : original(r);
        final initial = (await tester.runAsync(
          () => f.api.reservationDetail('return'),
        ))!;
        f.requests.clear();
        await pump(
          tester,
          PassTab(
            client: f.api,
            now: () => now,
            initialReservationId: 'return',
            initialDetail: initial,
          ),
        );
        expect(
          f.requests.map((r) => r.path),
          unorderedEquals([
            if (changed) '/v1/me/reservations',
            if (changed) '/v1/me/reservations/return',
            '/v1/me/reservations/return',
            '/v1/me/reservations/return/pass',
          ]),
        );
        expect(find.byType(BoardingQr), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  testWidgets(
    'one return pass identifies service day, direction and Ghana departure',
    (tester) async {
      final original = f.reply;
      final row = seat('return', 'return');
      f.reply = (r) => switch (r.path) {
        '/v1/me/reservations' => jsonResponse(page([row])),
        '/v1/me/reservations/return' => jsonResponse({
          'data': {
            'reservation': row,
            'route': null,
            'pickupStop': null,
            'dropoffStop': null,
            'trip': {
              'id': 'trip-return',
              'status': 'scheduled',
              'scheduledAt': '2026-09-16T17:00:00Z',
            },
          },
        }),
        _ => original(r),
      };
      await pump(tester, PassTab(client: f.api, now: () => now));
      expect(find.text('Wed, 16 Sep 2026 · Return'), findsOneWidget);
      expect(find.text('5:00 PM GMT'), findsOneWidget);
      expect(find.byType(QrImageView), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('refreshing reservations picks up an operator reschedule', (
    tester,
  ) async {
    // rescheduleTrip updates app.trips.scheduled_at and leaves the
    // reservation's id, version and trip id untouched, so the cache guard
    // still matched and the pass kept showing the old departure. The pass
    // exists to identify the right service; a departure it can show wrongly
    // is worse than one it does not show at all.
    final original = f.reply;
    final row = seat('return', 'return');
    var departure = '2026-09-16T17:00:00Z';
    f.reply = (r) => switch (r.path) {
      '/v1/me/reservations' => jsonResponse(page([row])),
      '/v1/me/reservations/return' => jsonResponse({
        'data': {
          'reservation': row,
          'route': null,
          'pickupStop': null,
          'dropoffStop': null,
          'trip': {
            'id': 'trip-return',
            'status': 'scheduled',
            'scheduledAt': departure,
          },
        },
      }),
      _ => original(r),
    };
    await pump(tester, PassTab(client: f.api, now: () => now));
    expect(find.text('5:00 PM GMT'), findsOneWidget);

    // Operations moves the departure. The reservation row is unchanged.
    departure = '2026-09-16T18:30:00Z';
    await tester.tap(find.text('Refresh reservations'));
    await tester.pumpAndSettle();

    expect(
      find.text('6:30 PM GMT'),
      findsOneWidget,
      reason: 'an explicit refresh must revalidate cached trip context',
    );
    expect(find.text('5:00 PM GMT'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  Future<void> select(
    WidgetTester tester,
    String direction, {
    bool settle = true,
  }) async {
    await tester.tap(find.byType(DropdownButton<String>));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('Wed, 16 Sep · $direction').last);
    if (settle) {
      await tester.pumpAndSettle();
    } else {
      await tester.pump(const Duration(milliseconds: 400));
    }
  }

  testWidgets('switching legs changes the pass time and credential together', (
    tester,
  ) async {
    final original = f.reply;
    f.reply = (r) {
      final leg = r.path.split('/').last;
      if (leg != 'outbound' && leg != 'return') return original(r);
      return jsonResponse({
        'data': {
          'reservation': seat(leg, leg),
          'route': {'id': 'route', 'name': 'Circle'},
          'pickupStop': null,
          'dropoffStop': null,
          'trip': {
            'id': 'trip-$leg',
            'status': 'scheduled',
            'scheduledAt': leg == 'outbound'
                ? '2026-09-16T06:30:00Z'
                : '2026-09-16T17:00:00Z',
          },
        },
      });
    };
    await pump(tester, PassTab(client: f.api, now: () => now));
    await select(tester, 'Outbound');
    expect(find.text('Wed, 16 Sep 2026 · Outbound'), findsOneWidget);
    expect(find.text('6:30 AM GMT'), findsOneWidget);
    expect(
      tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
      'proof-outbound',
    );
    await select(tester, 'Return');
    expect(find.text('Wed, 16 Sep 2026 · Return'), findsOneWidget);
    expect(find.text('5:00 PM GMT'), findsOneWidget);
    expect(find.text('6:30 AM GMT'), findsNothing);
    expect(
      tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
      'proof-return',
    );
    await tester.pumpWidget(const SizedBox());
    f.api.dispose();
  });

  Future<void> finish(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    f.api.dispose();
  }

  for (final status in [401, 403, 404, 429, 500, 503, 0]) {
    testWidgets(
      'linked detail failure $status only falls back for recoverable errors',
      (tester) async {
        final original = f.reply;
        f.reply = (r) {
          if (r.path != '/v1/me/reservations/return') return original(r);
          if (status == 0) {
            throw DioException(
              requestOptions: r,
              type: DioExceptionType.receiveTimeout,
            );
          }
          return jsonResponse({
            'error': {'code': 'failure', 'message': 'Unavailable'},
          }, status);
        };
        await pump(
          tester,
          PassTab(
            client: f.api,
            now: () => now,
            initialReservationId: 'return',
          ),
        );
        // A 429 blocks all requests locally, including a list fallback.
        final recoverable = ![401, 403, 429].contains(status);
        if (status == 429) {
          expect(find.textContaining('Too many requests'), findsOneWidget);
        }
        expect(
          f.requests.where((r) => r.path == '/v1/me/reservations'),
          hasLength(recoverable ? 1 : 0),
        );
        expect(
          find.byType(BoardingQr),
          recoverable ? findsOneWidget : findsNothing,
        );
        expect(
          f.requests.where((r) => r.method == 'POST'),
          hasLength(recoverable ? 1 : 0),
        );
        if (recoverable) {
          expect(find.byType(DropdownButton<String>), findsOneWidget);
        }
        await finish(tester);
      },
    );
  }

  for (final missingTrip in [true, false]) {
    testWidgets(
      'unusable preload recovers from list, missing trip=$missingTrip',
      (tester) async {
        final original = f.reply;
        f.reply = (r) => jsonResponse({
          'data': {
            'reservation': {
              ...seat('return', 'return'),
              if (missingTrip) 'tripId': null,
              if (!missingTrip) 'status': 'declined',
            },
            'route': null,
            'pickupStop': null,
            'dropoffStop': null,
            'trip': missingTrip
                ? null
                : {
                    'id': 'trip-return',
                    'status': 'scheduled',
                    'scheduledAt': '2026-09-16T17:00:00Z',
                  },
          },
        });
        final initial = (await tester.runAsync(
          () => f.api.reservationDetail('return'),
        ))!;
        f.requests.clear();
        f.reply = original;
        await pump(
          tester,
          PassTab(
            client: f.api,
            now: () => now,
            initialReservationId: 'return',
            initialDetail: initial,
          ),
        );
        expect(f.requests.first.path, '/v1/me/reservations');
        expect(find.byType(BoardingQr), findsOneWidget);
        await select(tester, 'Outbound');
        expect(
          tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
          'proof-outbound',
        );
        await finish(tester);
      },
    );
  }

  testWidgets(
    'Try Again recovers only when the fresh list agrees with the issued trip',
    (tester) async {
      final original = f.reply;
      var reassigned = false;
      final stale = {...seat('return', 'return'), 'tripId': 'previous'};
      f.reply = (r) {
        if (r.path == '/v1/me/reservations/return') {
          return jsonResponse({
            'data': {
              'reservation': stale,
              'route': null,
              'pickupStop': null,
              'dropoffStop': null,
              'trip': null,
            },
          });
        }
        if (!reassigned && r.path == '/v1/me/reservations') {
          return jsonResponse(page([stale]));
        }
        return original(r);
      };
      await pump(
        tester,
        PassTab(client: f.api, now: () => now, initialReservationId: 'return'),
      );
      expect(find.byType(BoardingQr), findsNothing);
      reassigned = true;
      await tester.tap(find.text('Try Again'));
      await tester.pumpAndSettle();
      expect(find.byType(BoardingQr), findsOneWidget);
      expect(f.requests.where((r) => r.method == 'POST'), hasLength(2));
      await finish(tester);
    },
  );

  testWidgets('a linked pass keeps the leg picker available on demand', (
    tester,
  ) async {
    final original = f.reply;
    f.reply = (r) => r.path == '/v1/me/reservations/return'
        ? jsonResponse({
            'data': {
              'reservation': seat('return', 'return'),
              'route': null,
              'pickupStop': null,
              'dropoffStop': null,
              'trip': null,
            },
          })
        : original(r);
    await pump(
      tester,
      PassTab(client: f.api, now: () => now, initialReservationId: 'return'),
    );
    expect(find.byType(BoardingQr), findsOneWidget);
    expect(f.requests, hasLength(2));
    await tester.tap(find.text('Choose another journey'));
    await tester.pumpAndSettle();
    await select(tester, 'Outbound');
    expect(
      tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
      'proof-outbound',
    );
    expect(f.requests.where((r) => r.method == 'POST'), hasLength(2));
    await finish(tester);
  });

  testWidgets(
    'pass waits for an explicit seat and shows its real QR and code',
    (tester) async {
      await pump(tester, PassTab(client: f.api, now: () => now));
      expect(find.byType(QrImageView), findsNothing);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      expect(f.requests.single.queryParameters['fromDate'], '2026-09-15');
      expect(f.requests.single.queryParameters['toDate'], '2026-09-23');
      await select(tester, 'Return');
      expect(f.requests.last.path, '/v1/me/reservations/return/pass');
      expect(
        tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
        'proof-return',
      );
      await tester.ensureVisible(find.byTooltip('Show code'));
      await tester.tap(find.byTooltip('Show code'));
      await tester.pump();
      expect(find.text('Z 7 Y X'), findsOneWidget);
      expect(find.textContaining('4821'), findsNothing);
      await finish(tester);
    },
  );

  testWidgets(
    'confirmed journeys show a QR and code before bus allocation, including tomorrow',
    (tester) async {
      final original = f.reply;
      f.reply = (request) => request.path == '/v1/me/reservations'
          ? jsonResponse(
              page([
                {
                  ...seat('outbound', 'outbound'),
                  'travelDate': '2026-09-17',
                  'status': 'pending',
                  'journeyConfirmed': true,
                },
              ]),
            )
          : original(request);
      await pump(
        tester,
        PassTab(
          client: f.api,
          now: () => now,
          initialReservationId: 'outbound',
        ),
      );
      expect(find.byType(QrImageView), findsOneWidget);
      expect(
        find.text('Journey confirmed. Bus details will follow.'),
        findsOneWidget,
      );
      expect(find.byTooltip('Show code').hitTestable(), findsOneWidget);
      expect(f.requests.last.path, '/v1/me/reservations/outbound/pass');
      const output = String.fromEnvironment('BOARDING_OUTPUT');
      if (output.isNotEmpty) {
        await expectLater(
          find.byType(PassTab),
          matchesGoldenFile('$output/pass-waiting.png'),
        );
      }
      await finish(tester);
    },
  );

  testWidgets(
    'unanswered or declined journeys never request a boarding credential',
    (tester) async {
      f.reply = (request) => jsonResponse(
        page([
          {
            ...seat('outbound', 'outbound'),
            'status': 'pending',
            'journeyConfirmed': false,
          },
          {
            ...seat('return', 'return'),
            'status': 'declined',
            'journeyConfirmed': false,
          },
        ]),
      );
      await pump(tester, PassTab(client: f.api, now: () => now));
      expect(find.byType(QrImageView), findsNothing);
      expect(f.requests.where((request) => request.method == 'POST'), isEmpty);
      await finish(tester);
    },
  );

  testWidgets(
    'a confirmed journey link beyond the picker window still loads its own pass',
    (tester) async {
      final original = f.reply;
      final future = {
        ...seat('return', 'return'),
        'travelDate': '2026-10-16',
        'status': 'pending',
        'journeyConfirmed': true,
      };
      f.reply = (request) => request.path == '/v1/me/reservations'
          ? jsonResponse(page([]))
          : request.path == '/v1/me/reservations/return'
          ? jsonResponse({
              'data': {
                'reservation': future,
                'route': null,
                'trip': null,
                'pickupStop': null,
                'dropoffStop': null,
              },
            })
          : original(request);
      await pump(
        tester,
        PassTab(client: f.api, now: () => now, initialReservationId: 'return'),
      );
      expect(find.byType(QrImageView), findsOneWidget);
      expect(
        tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
        'proof-return',
      );
      expect(f.requests, hasLength(2));
      await finish(tester);
    },
  );

  for (final dark in [false, true]) {
    testWidgets(
      'trip link shows QR and code control together without scrolling dark=$dark',
      (tester) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          MaterialApp(
            theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
            home: PassTab(
              client: f.api,
              now: () => now,
              initialReservationId: 'return',
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(f.requests.last.path, '/v1/me/reservations/return/pass');
        expect(find.byType(BoardingQr).hitTestable(), findsOneWidget);
        expect(find.byTooltip('Show code').hitTestable(), findsOneWidget);
        expect(find.text('Z 7 Y X'), findsNothing);
        await tester.tap(find.byTooltip('Show code'));
        await tester.pump();
        expect(find.text('Z 7 Y X').hitTestable(), findsOneWidget);
        const output = String.fromEnvironment('BOARDING_OUTPUT');
        if (output.isNotEmpty) {
          await tester.pumpAndSettle();
          await expectLater(
            find.byType(PassTab),
            matchesGoldenFile('$output/pass-${dark ? 'dark' : 'light'}.png'),
          );
        }

        expect(tester.takeException(), isNull);
        await finish(tester);
      },
    );
  }

  testWidgets(
    'a single eligible departure opens directly but a different requested trip never does',
    (tester) async {
      final original = f.reply;
      f.reply = (o) => o.path == '/v1/me/reservations'
          ? jsonResponse(page([seat('outbound', 'outbound')]))
          : original(o);
      await pump(tester, PassTab(client: f.api, now: () => now));
      expect(find.byType(BoardingQr), findsOneWidget);
      expect(f.requests.last.path, '/v1/me/reservations/outbound/pass');
      await tester.pumpWidget(const SizedBox());
      f.requests.clear();
      await pump(
        tester,
        PassTab(client: f.api, now: () => now, initialReservationId: 'return'),
      );
      expect(find.byType(BoardingQr), findsNothing);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await finish(tester);
    },
  );

  testWidgets(
    'a pass renewal 401 keeps the valid QR visible through token rotation',
    (tester) async {
      // Use the complete interceptor chain for this renewal.
      final fallback = f.reply;
      f.api.dispose();
      f = Fixture();
      await f.signedIn();
      const path = '/v1/me/reservations/outbound/pass';
      const refresh = '/v1/auth/refresh';
      final rotation = Completer<ResponseBody>();
      final passes = <RequestOptions>[];
      f.reply = (request) {
        if (request.path == refresh) return rotation.future;
        if (request.path != path) return fallback(request);
        passes.add(request);
        if (passes.length == 1) return proof('outbound', qrToken: 'first');
        if (request.headers['Authorization'] != 'Bearer access-Rotated') {
          return jsonResponse({
            'error': {'code': 'unauthorized', 'message': 'expired'},
          }, 401);
        }
        return proof('outbound', qrToken: 'renewed');
      };

      await pump(
        tester,
        PassTab(
          client: f.api,
          now: () => now,
          initialReservationId: 'outbound',
        ),
      );
      String shownQr() =>
          tester.widget<BoardingQr>(find.byType(BoardingQr)).data;
      expect(shownQr(), 'first');
      // The pass has ten seconds of life and renews three seconds before expiry.
      now = now.add(const Duration(seconds: 7));
      await tester.pump(const Duration(seconds: 7));
      await tester.pump();
      expect(f.requests.where((o) => o.path == refresh), hasLength(1));
      expect(shownQr(), 'first');
      rotation.complete(jsonResponse(tokens('Rotated')));
      await tester.pumpAndSettle();
      expect(find.byType(QrImageView), findsOneWidget);
      expect(shownQr(), 'renewed');
      expect(find.text('Try Again'), findsNothing);
      expect(f.requests.where((o) => o.path == refresh), hasLength(1));
      expect(passes, hasLength(3));
      expect(passes[1].headers['Idempotency-Key'], isNotEmpty);
      expect(
        passes[2].headers['Idempotency-Key'],
        passes[1].headers['Idempotency-Key'],
      );
      await finish(tester);
    },
  );

  testWidgets('an offline refresh cannot leave an expired QR or code visible', (
    tester,
  ) async {
    await pump(tester, PassTab(client: f.api, now: () => now));
    await select(tester, 'Outbound');
    expect(find.byType(QrImageView), findsOneWidget);
    offline = true;
    now = now.add(const Duration(seconds: 11));
    await tester.pump(const Duration(seconds: 11));
    await tester.pump();
    expect(find.byType(QrImageView), findsNothing);
    expect(find.text('BOARDING CODE'), findsNothing);
    await finish(tester);
  });

  testWidgets('backgrounding clears the proof and stops refreshes', (
    tester,
  ) async {
    await pump(tester, PassTab(client: f.api, now: () => now));
    await select(tester, 'Outbound');
    final count = f.requests.length;
    // Inactive is delivered before paused; paused disables rendering frames.
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    await tester.pump();
    expect(find.byType(QrImageView), findsNothing);
    expect(find.text('BOARDING CODE'), findsNothing);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump(const Duration(minutes: 1));
    expect(f.requests, hasLength(count));
    await finish(tester);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  });

  testWidgets(
    'a delayed pass for the previous selection cannot replace the new one',
    (tester) async {
      final delayed = Completer<ResponseBody>();
      final original = f.reply;
      f.reply = (o) => o.path == '/v1/me/reservations/outbound/pass'
          ? delayed.future
          : original(o);
      await pump(tester, PassTab(client: f.api, now: () => now));
      await select(tester, 'Outbound', settle: false);
      await select(tester, 'Return');
      delayed.complete(proof('outbound'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
        'proof-return',
      );
      await finish(tester);
    },
  );

  testWidgets(
    'commute plan displays balances and all reservation blocks without sample data',
    (tester) async {
      f.reply = (o) => o.path == '/v1/me/membership'
          ? jsonResponse({
              'data': {
                'membership': {'id': 'member', 'lifecycle': 'open'},
                'coverage': {
                  'id': 'period',
                  'startsAt': timestamp,
                  'endsAt': null,
                  'state': 'open',
                  'paused': true,
                  'renewalMode': 'manual',
                },
                'lastCoverageEndedAt': null,
                'commute': null,
                'access': {
                  'canReserve': false,
                  'blocks': [
                    {'kind': 'paused', 'scope': 'period', 'periodId': 'period'},
                    {
                      'kind': 'dispute',
                      'scope': 'period',
                      'periodId': 'period',
                    },
                  ],
                },
                'entitlements': {
                  'remainingRides': 12,
                  'credit': {'amountMinor': 1980, 'currency': 'GHS'},
                  'heldCredit': {'amountMinor': 100, 'currency': 'GHS'},
                  'availableCredit': {'amountMinor': 1880, 'currency': 'GHS'},
                },
              },
            })
          : jsonResponse(page([]));
      await pump(tester, WalletTab(client: f.api));
      expect(find.text('12 rides remaining'), findsOneWidget);
      expect(find.text('GHS 18.80'), findsOneWidget);
      expect(
        tester.getTopLeft(find.text('12 rides remaining')).dy,
        lessThan(tester.getTopLeft(find.text('Ride credits')).dy),
      );
      expect(
        tester.getSize(find.text('12 rides remaining')).height,
        greaterThan(tester.getSize(find.text('GHS 18.80')).height),
      );
      expect(find.text('Your plan is paused.'), findsOneWidget);
      expect(find.text('A payment dispute needs attention.'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('View plan ›'), 150);
      await tester.tap(find.text('View plan ›'));
      await tester.pumpAndSettle();
      expect(find.text('GHS 18.80'), findsOneWidget);
      expect(find.text('GHS 19.80'), findsOneWidget);
      expect(find.text('GHS 1.00'), findsOneWidget);
      expect(find.textContaining('4281'), findsNothing);
      expect(find.byType(Switch), findsNothing);
      expect(f.requests.map((r) => r.path), contains('/v1/me/membership'));
      expect(
        f.requests.map((r) => r.path),
        isNot(contains('/v1/me/ride-entries')),
      );
      expect(f.requests.map((r) => r.path), contains('/v1/me/purchases'));
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Ride credits'), 150);
      await tester.tap(find.text('Ride credits'));
      await tester.pumpAndSettle();
      expect(find.text('Ride Credits'), findsOneWidget);
      expect(find.text('GHS 18.80'), findsOneWidget);
      await finish(tester);
    },
  );

  for (final hasCurrent in [false, true]) {
    testWidgets(
      'wallet separates paid upcoming coverage from current rides ($hasCurrent)',
      (tester) async {
        final upcoming = {
          'id': 'next-period',
          'startsAt': '2030-11-01T00:00:00Z',
          'endsAt': '2030-12-01T00:00:00Z',
          'state': 'open',
          'paused': false,
          'renewalMode': 'manual',
        };
        f.reply = (o) => o.path == '/v1/me/membership'
            ? jsonResponse({
                'data': {
                  'membership': {'id': 'member', 'lifecycle': 'open'},
                  'coverage': hasCurrent
                      ? {
                          ...upcoming,
                          'id': 'current-period',
                          'startsAt': timestamp,
                          'endsAt': '2030-11-01T00:00:00Z',
                        }
                      : null,
                  'upcomingCoverage': upcoming,
                  'lastCoverageEndedAt': null,
                  'commute': null,
                  'access': {'canReserve': hasCurrent, 'blocks': []},
                  'entitlements': {
                    'remainingRides': hasCurrent ? 12 : 0,
                    'credit': {'amountMinor': 0, 'currency': 'GHS'},
                    'heldCredit': {'amountMinor': 0, 'currency': 'GHS'},
                    'availableCredit': {'amountMinor': 0, 'currency': 'GHS'},
                  },
                },
              })
            : jsonResponse(page([]));
        await pump(tester, WalletTab(client: f.api));
        expect(
          find.text('12 rides remaining'),
          hasCurrent ? findsOneWidget : findsNothing,
        );
        expect(find.text('NO ACTIVE PLAN'), findsNothing);
        expect(find.text('Start your commute plan'), findsNothing);
        expect(find.text('Join the waitlist'), findsNothing);
        if (!hasCurrent) {
          expect(find.text('0 rides remaining'), findsNothing);
        }
        if (hasCurrent) {
          expect(
            find.textContaining('Coverage ends 31 Oct 2030'),
            findsOneWidget,
          );
        }
        await tester.scrollUntilVisible(
          find.text('Upcoming coverage paid'),
          150,
        );
        expect(find.text('Upcoming coverage paid'), findsOneWidget);
        expect(
          find.textContaining('Starts 1 Nov 2030 · Through 30 Nov 2030'),
          findsOneWidget,
        );
        expect(
          find.textContaining(
            'rides become available when this coverage starts',
          ),
          findsOneWidget,
        );
        await finish(tester);
      },
    );
  }
}
