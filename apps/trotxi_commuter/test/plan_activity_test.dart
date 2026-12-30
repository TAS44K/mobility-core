import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/plan_pause_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/credit_history_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_receipt_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'replacement_fixture.dart';
import 'ride_journey_design_test.dart' show journeyDetail;

Map<String, Object?> planActivityMembership({bool paused = false}) => {
  'membership': {'id': 'member', 'lifecycle': 'open'},
  'coverage': {
    'id': 'period',
    'startsAt': '2026-11-01T00:00:00Z',
    'endsAt': '2026-12-20T00:00:00Z',
    'state': 'open',
    'paused': paused,
    'renewalMode': 'manual',
  },
  'lastCoverageEndedAt': null,
  'commute': null,
  'access': {'canReserve': !paused, 'blocks': []},
  'entitlements': {
    'remainingRides': 2,
    'credit': {'amountMinor': 2400, 'currency': 'GHS'},
    'heldCredit': {'amountMinor': 100, 'currency': 'GHS'},
    'availableCredit': {'amountMinor': 2300, 'currency': 'GHS'},
  },
};

Map<String, Object?> planActivityPause({
  String resume = '2026-12-08',
  String status = 'scheduled',
}) => {
  'id': 'pause',
  'startDate': '2026-12-01',
  'resumeDate': resume,
  'status': status,
  'projectedEndsAt': '2026-12-27T00:00:00Z',
  'extensionApplied': false,
};

Future<void> _mount(WidgetTester tester, Widget page) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(390, 844);
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(theme: AppTheme.darkTheme, home: page));
  await tester.pumpAndSettle();
}

Future<void> _tap(WidgetTester tester, String label) async {
  final target = find.text(label);
  await tester.scrollUntilVisible(
    target,
    180,
    scrollable: find.byType(Scrollable).first,
  );
  await tester.ensureVisible(target);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

Future<void> _pick(WidgetTester tester, String label, String input) async {
  await _tap(tester, label);
  await tester.tap(find.byTooltip('Switch to input'));
  await tester.pumpAndSettle();
  await tester.enterText(find.byType(TextFormField), input);
  await tester.tap(find.text('OK'));
  await tester.pumpAndSettle();
}

void main() {
  late Fixture f;
  setUp(() {
    f = Fixture();
    f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
  });
  tearDown(() => f.api.dispose());

  testWidgets(
    'pause is previewed before explicit confirmation and refreshed after success',
    (tester) async {
      Map<String, Object?>? pause;
      f.reply = (r) {
        if (r.path == '/v1/me/membership') {
          return jsonResponse({'data': planActivityMembership()});
        }
        if (r.path == '/v1/me/membership/pause') {
          return jsonResponse({'data': pause});
        }
        if (r.path == '/v1/me/membership/pause-preview') {
          return jsonResponse({
            'data': {
              'startDate': '2026-12-01',
              'resumeDate': '2026-12-08',
              'projectedEndsAt': '2026-12-27T00:00:00Z',
              'cancelledReservationIds': ['one', 'two'],
            },
          });
        }
        if (r.path == '/v1/me/membership/pauses') {
          pause = planActivityPause();
          return jsonResponse({'data': pause}, 201);
        }
        throw StateError('Unexpected ${r.path}');
      };
      await _mount(
        tester,
        PlanPausePage(client: f.api, now: () => DateTime.utc(2026, 11, 28)),
      );
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await _pick(tester, 'Choose pause start', '12/01/2026');
      await _pick(tester, 'Choose return date', '12/08/2026');
      await _tap(tester, 'Review pause');
      expect(
        f.requests.where((r) => r.path == '/v1/me/membership/pauses'),
        isEmpty,
      );
      expect(find.text('2'), findsOneWidget);
      expect(find.text('27 Dec 2026'), findsOneWidget);
      await _tap(tester, 'Confirm pause');
      final command = f.requests.singleWhere(
        (r) => r.path == '/v1/me/membership/pauses',
      );
      expect(bodyOf(command), {
        'startDate': '2026-12-01',
        'resumeDate': '2026-12-08',
      });
      expect(command.headers['Idempotency-Key'], isNotEmpty);
      expect(f.api.membershipRevision.value, 1);
      expect(find.text('Scheduled'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('changing a reviewed pause invalidates confirmation', (
    tester,
  ) async {
    f.reply = (r) {
      if (r.path == '/v1/me/membership') {
        return jsonResponse({'data': planActivityMembership()});
      }
      if (r.path == '/v1/me/membership/pause') {
        return jsonResponse({'data': null});
      }
      if (r.path == '/v1/me/membership/pause-preview') {
        return jsonResponse({
          'data': {
            ...bodyOf(r),
            'projectedEndsAt': '2026-12-27T00:00:00Z',
            'cancelledReservationIds': [],
          },
        });
      }
      throw StateError('Unexpected commit ${r.path}');
    };
    await _mount(
      tester,
      PlanPausePage(client: f.api, now: () => DateTime.utc(2026, 11, 28)),
    );
    await _pick(tester, 'Choose pause start', '12/01/2026');
    await _pick(tester, 'Choose return date', '12/08/2026');
    await _tap(tester, 'Review pause');
    await tester.scrollUntilVisible(find.text('Confirm pause'), 180);
    expect(find.text('Confirm pause'), findsOneWidget);
    await _pick(tester, 'Return 8 Dec 2026', '12/09/2026');
    expect(find.text('Confirm pause'), findsNothing);
    await _tap(tester, 'Review pause');
    expect(
      f.requests.where((r) => r.path.endsWith('/pause-preview')),
      hasLength(2),
    );
    expect(f.requests.where((r) => r.path.endsWith('/pauses')), isEmpty);
  });

  testWidgets(
    'paused rider schedules an earlier future return without creating a second pause',
    (tester) async {
      var resume = '2026-12-08';
      f.reply = (r) {
        if (r.path == '/v1/me/membership') {
          return jsonResponse({'data': planActivityMembership(paused: true)});
        }
        if (r.path == '/v1/me/membership/pause') {
          return jsonResponse({
            'data': planActivityPause(resume: resume, status: 'paused'),
          });
        }
        if (r.path == '/v1/me/membership/pauses/pause/resume') {
          resume = bodyOf(r)['resumeDate'] as String;
          return jsonResponse({
            'data': planActivityPause(resume: resume, status: 'paused'),
          });
        }
        throw StateError('Unexpected ${r.path}');
      };
      await _mount(
        tester,
        PlanPausePage(client: f.api, now: () => DateTime.utc(2026, 12, 2)),
      );
      await _pick(tester, 'Choose earlier return', '12/04/2026');
      await _tap(tester, 'Confirm earlier return');
      expect(bodyOf(f.requests.singleWhere((r) => r.method == 'POST')), {
        'resumeDate': '2026-12-04',
      });
      expect(f.api.membershipRevision.value, 1);
      expect(find.text('4 Dec 2026'), findsOneWidget);
      expect(find.textContaining('Confirm each journey again'), findsOneWidget);
    },
  );

  test(
    'uncertain pause delivery retains its idempotency key on retry',
    () async {
      var fail = true;
      f.reply = (r) {
        if (fail) {
          throw DioException(
            requestOptions: r,
            type: DioExceptionType.receiveTimeout,
          );
        }
        return jsonResponse({'data': planActivityPause()}, 201);
      };
      final start = wire.Date(2026, 12, 1), resume = wire.Date(2026, 12, 8);
      await expectLater(
        f.api.createPause(start, resume),
        throwsA(isA<wire.TrotxiException>()),
      );
      fail = false;
      await f.api.createPause(start, resume);
      expect(
        f.requests[0].headers['Idempotency-Key'],
        f.requests[1].headers['Idempotency-Key'],
      );
      expect(f.api.membershipRevision.value, 1);
    },
  );

  testWidgets(
    'credit history loads on demand, deduplicates pages and shows entry details',
    (tester) async {
      Map<String, Object?> credit(String id, int amount, String reason) => {
        'id': id,
        'deltaMinor': amount,
        'currency': 'GHS',
        'reason': reason,
        'createdAt': timestamp,
      };
      f.reply = (r) {
        if (r.path == '/v1/me/membership') {
          return jsonResponse({'data': planActivityMembership()});
        }
        if (r.path == '/v1/me/credit-entries') {
          return jsonResponse(
            r.queryParameters['cursor'] == null
                ? page([credit('one', 2400, 'month_end_conversion')], 'next')
                : page([
                    credit('one', 2400, 'month_end_conversion'),
                    credit('two', -1250, 'purchase_applied'),
                  ]),
          );
        }
        throw StateError('Unexpected ${r.path}');
      };
      await _mount(tester, CreditHistoryPage(client: f.api));
      expect(
        f.requests.where((r) => r.path.endsWith('credit-entries')),
        hasLength(1),
      );
      expect(find.text('GHS 23.00'), findsOneWidget);
      await _tap(tester, 'Load earlier activity');
      expect(find.text('Unused rides converted'), findsOneWidget);
      expect(find.text('−GHS 12.50'), findsOneWidget);
      expect(f.requests.last.queryParameters['cursor'], 'next');
      expect(f.requests.last.queryParameters['limit'], 25);
      await _tap(tester, 'Unused rides converted');
      expect(find.text('one'), findsOneWidget);
      expect(find.textContaining('Use my ride credit'), findsOneWidget);
      expect(find.textContaining('No redemption action'), findsNothing);
      expect(f.requests.where((r) => r.method != 'GET'), isEmpty);
    },
  );

  testWidgets(
    'receipt uses its historical debit balance without fetching today’s balance',
    (tester) async {
      f.reply = (r) => jsonResponse({
        'data': {
          ...journeyDetail(status: 'boarded', tripStatus: 'completed'),
          'receipt': {
            'reference': 'ledger-reference',
            'plan': 'monthly',
            'rideDeductedAt': '2030-10-12T06:32:00Z',
            'tripCompletedAt': '2030-10-12T07:20:00Z',
            'ridesUsed': 1,
            'ridesRemainingAfter': 11,
          },
        },
      });
      await _mount(
        tester,
        TripReceiptPage(client: f.api, reservationId: 'seat'),
      );
      expect(
        tester.getTopLeft(find.text('Rides deducted')).dy,
        lessThan(tester.getTopLeft(find.text('Trip details')).dy),
      );
      await tester.scrollUntilVisible(find.text('11 rides'), 180);
      expect(find.text('11 rides'), findsOneWidget);
      await tester.scrollUntilVisible(find.byType(SelectableText), 180);
      expect(
        tester.widget<SelectableText>(find.byType(SelectableText)).data,
        'ledger-reference',
      );
      expect(find.text('Trip completed'), findsOneWidget);
      expect(f.requests.single.path, '/v1/me/reservations/seat');
      expect(f.requests.single.method, 'GET');
    },
  );

  testWidgets('old-server or unsettled trips do not fabricate a receipt', (
    tester,
  ) async {
    f.reply = (r) => jsonResponse({
      'data': journeyDetail(status: 'boarded', tripStatus: 'completed'),
    });
    await _mount(tester, TripReceiptPage(client: f.api, reservationId: 'seat'));
    expect(
      find.textContaining('A trip receipt is available after'),
      findsOneWidget,
    );
    expect(find.text('Rides deducted'), findsNothing);
    expect(find.text('11 rides'), findsNothing);
  });

  testWidgets(
    'pause refresh is disabled during a read and clears an old preview',
    (tester) async {
      final pending = Completer<ResponseBody>();
      var waiting = true;
      f.reply = (r) {
        if (r.path == '/v1/me/membership') {
          return jsonResponse({'data': planActivityMembership()});
        }
        if (r.path == '/v1/me/membership/pause') {
          return waiting ? pending.future : jsonResponse({'data': null});
        }
        if (r.path.endsWith('/pause-preview')) {
          return jsonResponse({
            'data': {
              ...bodyOf(r),
              'projectedEndsAt': '2026-12-27T00:00:00Z',
              'cancelledReservationIds': [],
            },
          });
        }
        throw StateError('Unexpected ${r.path}');
      };
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: PlanPausePage(
            client: f.api,
            now: () => DateTime.utc(2026, 11, 28),
          ),
        ),
      );
      await tester.pump();
      expect(
        tester
            .widget<TextButton>(find.widgetWithText(TextButton, 'Refresh plan'))
            .onPressed,
        isNull,
      );
      waiting = false;
      pending.complete(jsonResponse({'data': null}));
      await tester.pumpAndSettle();
      await _pick(tester, 'Choose pause start', '12/01/2026');
      await _pick(tester, 'Choose return date', '12/08/2026');
      await _tap(tester, 'Review pause');
      await tester.scrollUntilVisible(find.text('Confirm pause'), 180);
      expect(find.text('Confirm pause'), findsOneWidget);
      await _tap(tester, 'Refresh plan');
      expect(find.text('Confirm pause'), findsNothing);
      await tester.scrollUntilVisible(find.text('Review pause'), -180);
      expect(find.text('Review pause'), findsOneWidget);
    },
  );

  testWidgets('refund recovery entries remain readable in credit history', (
    tester,
  ) async {
    f.reply = (r) => r.path == '/v1/me/membership'
        ? jsonResponse({'data': planActivityMembership()})
        : jsonResponse(
            page([
              {
                'id': 'recovered',
                'deltaMinor': -2400,
                'currency': 'GHS',
                'reason': 'refund_conversion_recovered',
                'createdAt': timestamp,
              },
            ]),
          );
    await _mount(tester, CreditHistoryPage(client: f.api));
    expect(find.text('Recovered after refund'), findsOneWidget);
    expect(find.text('−GHS 24.00'), findsOneWidget);
    expect(find.textContaining('invalid response'), findsNothing);
  });

  test('credit response from a previous session is discarded', () async {
    final response = Completer<ResponseBody>();
    final started = Completer<void>();
    f.reply = (r) {
      started.complete();
      return response.future;
    };
    final read = f.api.creditHistory();
    final checked = expectLater(
      read,
      throwsA(isA<wire.UnauthorizedException>()),
    );
    await started.future;
    await f.store.clearTokens();
    response.complete(
      jsonResponse(
        page([
          {
            'id': 'private-old-entry',
            'deltaMinor': 9999,
            'currency': 'GHS',
            'reason': 'adjustment',
            'createdAt': timestamp,
          },
        ]),
      ),
    );
    await checked;
  });
}
