import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/commuter_preference.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/standby_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/repositories/commute_repository.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'replacement_fixture.dart';

void main() {
  late Fixture f;
  late List<Map<String, Object?>> requests;
  late List<RequestOptions> writes;
  bool failed = false;
  late Map<String, List<int>> serviceDays;
  Map<String, Object?>? commute;
  Map<String, Object?> membership() => {
    'data': {
      'membership': {'id': 'member', 'lifecycle': 'open'},
      'coverage': null,
      'lastCoverageEndedAt': null,
      'commute': commute,
      'access': {'canReserve': true, 'blocks': <Object>[]},
      'entitlements': {
        'remainingRides': 12,
        'credit': {'amountMinor': 0, 'currency': 'GHS'},
        'heldCredit': {'amountMinor': 0, 'currency': 'GHS'},
        'availableCredit': {'amountMinor': 0, 'currency': 'GHS'},
      },
    },
  };
  Map<String, Object?> route() => {
    'id': 'route',
    'name': 'New corridor',
    'description': null,
    // These published schedule owners are not in today's route projection.
    'patternIds': <String>[],
    'acceptsDriverRequests': false,
    'archived': false,
    'editToken': 'route:1',
    'createdAt': timestamp,
    'updatedAt': timestamp,
    'version': 1,
  };
  Map<String, Object?> schedule(String dir) => {
    'id': 'schedule-$dir',
    'departureId': 'departure-$dir',
    'patternId': dir,
    'patternVersionId': 'version-$dir',
    'serviceWindow': dir == 'outbound' ? 'morning' : 'evening',
    'localDeparture': dir == 'outbound' ? '06:30' : '17:30',
    'timeZone': 'Africa/Accra',
    'weekdays': serviceDays[dir] ?? [1, 2, 3, 4, 5],
    'effectiveFrom': '2026-01-01',
    'effectiveTo': null,
    'createdAt': timestamp,
    'updatedAt': timestamp,
    'version': 1,
  };
  Map<String, Object?> version(String dir) => {
    'id': 'version-$dir',
    'patternId': dir,
    'revision': 1,
    'state': 'retired',
    'effectiveFrom': timestamp,
    'effectiveTo': null,
    'geometryId': null,
    'editToken': 'v:1',
    'createdAt': timestamp,
    'updatedAt': timestamp,
    'version': 1,
    'stops': [
      for (var i = 0; i < 3; i++)
        {
          'id': '$dir-visit-$i',
          'stopId': i == 1 ? 'office' : 'physical-home',
          'ordinal': i * 10,
          'name': i == 1 ? 'Office' : 'Home',
          'location': {'latitude': 5.6, 'longitude': -.1},
        },
    ],
  };
  Map<String, Object?> request({
    String status = 'submitted',
    bool paused = false,
    Map<String, dynamic>? input,
  }) => {
    'id': 'request',
    'status': status,
    'paused': paused,
    'effectiveDate': null,
    'requested':
        input ??
        {
          'routeId': 'route',
          'legs': [
            for (final dir in ['outbound', 'return'])
              {
                'direction': dir,
                'scheduleId': 'schedule-$dir',
                'patternVersionId': 'version-$dir',
                'pickupOccurrenceId': '$dir-visit-0',
                'dropoffOccurrenceId': '$dir-visit-1',
              },
          ],
          'requestedDate': '2026-09-21',
          'pauseIfWaitlisted': paused,
        },
    'decisionNote': 'Operations is reviewing availability',
    'createdAt': timestamp,
    'updatedAt': timestamp,
    'version': 1,
  };

  setUp(() {
    f = Fixture();
    // These widget cases exercise the real generated contract, not the OS
    // session queue across fake clocks. Root/session tests retain real auth.
    f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
    serviceDays = {};
    requests = [];
    writes = [];
    failed = false;
    commute = null;
    f.reply = (o) {
      if (failed) {
        throw DioException(
          requestOptions: o,
          type: DioExceptionType.connectionError,
        );
      }
      if (o.method == 'POST') {
        writes.add(o);
        requests = [
          request(
            status: o.path.endsWith('/withdraw') ? 'cancelled' : 'submitted',
            input: o.path.endsWith('/withdraw') ? null : bodyOf(o),
          ),
        ];
        return jsonResponse({
          'data': requests.single,
        }, o.path.endsWith('/withdraw') ? 200 : 201);
      }
      if (o.path == '/v1/me/commute-requests') {
        return jsonResponse(page(requests));
      }
      if (o.path == '/v1/me/membership') return jsonResponse(membership());
      if (o.path == '/v1/routes') return jsonResponse(page([route()]));
      if (o.path == '/v1/route-catalog') {
        return jsonResponse(
          page([
            {
              'route': route(),
              'patterns': [
                for (final dir in ['outbound', 'return'])
                  {
                    'id': dir,
                    'routeId': 'route',
                    'direction': dir,
                    'publishedVersionId': 'newer-$dir',
                    'createdAt': timestamp,
                    'updatedAt': timestamp,
                    'version': 1,
                  },
              ],
              'versions': [version('outbound'), version('return')],
              'schedules': [schedule('outbound'), schedule('return')],
            },
          ]),
        );
      }
      return jsonResponse({
        'error': {'code': 'not_found', 'message': 'No such version'},
      }, 404);
    };
  });
  Future<void> pumpPage(WidgetTester tester) async {
    await tester.binding.setSurfaceSize(const Size(430, 932));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: CommutePreferencesPage(client: f.api),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> choose(
    WidgetTester tester, {
    String button = 'Choose route',
    bool reveal = true,
  }) async {
    if (reveal) {
      await tester.tap(find.text('Request a commute change'));
      await tester.pumpAndSettle();
    } else {
      await tester.drag(find.byType(ListView), const Offset(0, -240));
      await tester.pumpAndSettle();
    }
    await tester.ensureVisible(find.text(button));
    await tester.tap(find.text(button));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New corridor'));
    await tester.pumpAndSettle();
    expect(find.text('When will you leave?'), findsOneWidget);
    await tester.tap(find.text('6:30 AM'));
    await tester.pumpAndSettle();
    expect(
      find.text('Home'),
      findsOneWidget,
    ); // Last loop visit cannot be pickup.
    await tester.tap(find.text('Home'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Office'));
    await tester.pumpAndSettle();
    expect(find.text('When will you head back?'), findsOneWidget);
    await tester.tap(find.text('5:30 PM'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Office'));
    await tester.pumpAndSettle();
    expect(find.text('Office'), findsNothing); // Only downstream occurrences.
    await tester.tap(find.text('Home'));
    await tester.pumpAndSettle();
  }

  Map<String, dynamic>? submitted;
  Future<void> waitlist(
    WidgetTester tester, {
    bool failFirst = false,
    bool saved = false,
    bool lostRefresh = false,
    Size size = const Size(430, 932),
  }) async {
    final transportReply = f.reply;
    submitted = null;
    var readFails = false;
    f.reply = (o) {
      if (o.path == '/v1/me/verification') {
        return jsonResponse({
          'data': {
            'phone': {
              'status': 'verified',
              'maskedNumber': null,
              'verifiedAt': timestamp,
            },
            'standbyEligible': true,
            'missing': <String>[],
          },
        });
      }
      if (o.path == '/v1/me/standby') {
        if (o.method == 'POST') {
          writes.add(o);
          if (failFirst && writes.length == 1) {
            if (saved) submitted = bodyOf(o);
            readFails = lostRefresh;
            return jsonResponse({
              'error': {
                'code': 'unavailable',
                'message': 'Service unavailable.',
              },
            }, 503);
          }
          if (submitted != null) {
            return jsonResponse({
              'error': {
                'code': 'standby_already_joined',
                'message': 'Withdraw your existing standby application first.',
              },
            }, 409);
          }
          submitted = bodyOf(o);
        } else if (readFails) {
          readFails = false;
          return jsonResponse({
            'error': {'code': 'unavailable', 'message': 'Service unavailable.'},
          }, 503);
        }
        final application = {
          'id': 'application',
          'riderId': 'rider',
          'riderName': 'Ama',
          'routeName': 'New corridor',
          'state': 'submitted',
          'createdAt': timestamp,
          'selection': submitted?['selection'],
          'travelDays': submitted?['travelDays'],
          'offer': null,
        };
        return o.method == 'POST'
            ? jsonResponse({'data': application}, 201)
            : jsonResponse(page(submitted == null ? [] : [application]));
      }
      return transportReply(o);
    };
    await tester.binding.setSurfaceSize(size);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: StandbyPage(client: f.api),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tap(WidgetTester tester, String label) async {
    final target = find.text(label);
    await tester.ensureVisible(target);
    await tester.pumpAndSettle();
    await tester.tap(target);
    await tester.pumpAndSettle();
  }

  for (final direction in ['outbound', 'return']) {
    testWidgets(
      'waitlist filters $direction departures with no matching days',
      (tester) async {
        serviceDays[direction] = [6];
        await waitlist(tester);
        addTearDown(f.api.dispose);
        await tap(tester, 'Choose a route');
        await tap(tester, 'New corridor');
        if (direction == 'return') {
          await tap(tester, '6:30 AM');
          await tap(tester, 'Home');
          await tap(tester, 'Office');
        }
        expect(
          find.text(direction == 'return' ? '5:30 PM' : '6:30 AM'),
          findsNothing,
        );
        expect(find.textContaining('on your travel days'), findsOneWidget);
        expect(writes, isEmpty);
      },
    );
  }

  for (final saved in [false, true]) {
    testWidgets(
      'failed send after scrolling reloads applications and preserves the draft (saved: $saved)',
      (tester) async {
        await waitlist(
          tester,
          failFirst: true,
          saved: saved,
          size: const Size(360, 640),
        );
        addTearDown(f.api.dispose);
        await choose(tester, button: 'Choose a route', reveal: false);
        await tap(tester, 'Send my request');
        expect(writes, hasLength(1));
        expect(
          f.requests.where(
            (r) => r.path == '/v1/me/standby' && r.method == 'GET',
          ),
          hasLength(2),
        );
        if (saved) {
          expect(find.text('On the waitlist'), findsOneWidget);
          expect(find.textContaining('Service unavailable'), findsNothing);
          expect(find.text('Review request'), findsNothing);
          return;
        }
        final error = find.textContaining('Service unavailable');
        final action = find.text('Review request');
        expect(error, findsOneWidget);
        expect(tester.getTopLeft(error).dy, greaterThan(0));
        expect(
          tester.getBottomRight(error).dy,
          lessThan(tester.getTopLeft(action).dy),
        );
        expect(tester.getBottomRight(action).dy, lessThanOrEqualTo(640));
        await tap(tester, 'Review request');
        expect(find.text('6:30 AM'), findsOneWidget);
        expect(find.text('5:30 PM'), findsOneWidget);
        await tap(tester, 'Send my request');
        expect(writes, hasLength(2));
        expect(bodyOf(writes.first), bodyOf(writes.last));
        expect(find.text('On the waitlist'), findsOneWidget);
      },
    );
  }

  testWidgets('changes made after a lost send are reported as not sent', (
    tester,
  ) async {
    await waitlist(tester, failFirst: true, saved: true, lostRefresh: true);
    addTearDown(f.api.dispose);
    await choose(tester, button: 'Choose a route', reveal: false);
    await tap(tester, 'Send my request');
    await tap(tester, 'Fri');
    await tap(tester, 'Review request');
    await tap(tester, 'Send my request');
    expect(writes, hasLength(2));
    expect(bodyOf(writes.last)['travelDays'], [1, 2, 3, 4]);
    expect(find.text('Mon, Tue, Wed, Thu, Fri'), findsOneWidget);
    expect(
      find.textContaining('your latest changes were not sent'),
      findsOneWidget,
    );
    expect(find.textContaining('route and days are saved'), findsNothing);
  });

  testWidgets('request review names the days each journey does not cover', (
    tester,
  ) async {
    serviceDays['return'] = [1, 2, 3, 4];
    await waitlist(tester);
    addTearDown(f.api.dispose);
    await tap(tester, 'Sat');
    await choose(tester, button: 'Choose a route', reveal: false);
    expect(find.text('Going: no service on Sat.'), findsOneWidget);
    expect(find.text('Coming back: no service on Fri, Sat.'), findsOneWidget);
    await tap(tester, 'Send my request');
    expect(bodyOf(writes.single)['travelDays'], [1, 2, 3, 4, 5, 6]);
  });

  testWidgets(
    'dismissed review keeps route choices but rechecks changed days',
    (tester) async {
      await waitlist(tester);
      addTearDown(f.api.dispose);
      serviceDays['return'] = [5];
      await choose(tester, button: 'Choose a route', reveal: false);
      await tap(tester, 'Not now');
      expect(find.text('Review request'), findsOneWidget);
      await tap(tester, 'Fri');
      await tap(tester, 'Review request');
      expect(find.text('Send my request'), findsNothing);
      expect(find.textContaining('bus coming back'), findsOneWidget);
      expect(writes, isEmpty);
      await tap(tester, 'Fri');
      await tap(tester, 'Review request');
      await tap(tester, 'Send my request');
      expect(writes, hasLength(1));
    },
  );

  for (final plan in ['weekly', 'biweekly', 'monthly']) {
    testWidgets('waitlist submits the selected $plan plan with travel days', (
      tester,
    ) async {
      await waitlist(tester);
      expect(find.text('Waitlist & offers'), findsOneWidget);
      expect(
        find.textContaining('Tell us when and where you travel'),
        findsOneWidget,
      );
      expect(find.text('Annual'), findsNothing);
      final label = {
        'weekly': 'Weekly',
        'biweekly': 'Biweekly',
        'monthly': 'Monthly',
      }[plan]!;
      if (plan != 'monthly') {
        await tester.tap(find.text(label));
        await tester.pumpAndSettle();
      }
      await choose(tester, button: 'Choose a route', reveal: false);
      expect(submitted, isNull);
      expect(find.text('Your commute, at a glance.'), findsOneWidget);
      await tester.ensureVisible(find.text('Send my request'));
      await tester.tap(find.text('Send my request'));
      await tester.pumpAndSettle();
      expect(submitted?['selection']['plan'], plan);
      expect(submitted?['travelDays'], [1, 2, 3, 4, 5]);
      expect(submitted?['selection']['legs'], hasLength(2));
      expect(find.text('$label plan'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      f.api.dispose();
    });
  }

  testWidgets(
    'sends two scheduled occurrence legs, not physical IDs or arbitrary times',
    (tester) async {
      await pumpPage(tester);
      await choose(tester);
      final send = find.text('Send request to our team');
      await tester.ensureVisible(send);
      await tester.tap(send);
      await tester.pumpAndSettle();
      expect(writes, hasLength(1));
      final body = bodyOf(writes.single);
      expect(writes.single.path, '/v1/me/commute-requests');
      expect(body['pauseIfWaitlisted'], isFalse);
      expect(body.containsKey('morningDeparture'), isFalse);
      expect(body['legs'], [
        {
          'direction': 'outbound',
          'scheduleId': 'schedule-outbound',
          'patternVersionId': 'version-outbound',
          'pickupOccurrenceId': 'outbound-visit-0',
          'dropoffOccurrenceId': 'outbound-visit-1',
        },
        {
          'direction': 'return',
          'scheduleId': 'schedule-return',
          'patternVersionId': 'version-return',
          'pickupOccurrenceId': 'return-visit-1',
          'dropoffOccurrenceId': 'return-visit-2',
        },
      ]);
      expect(find.text('Request received'), findsOneWidget);
      expect(find.text('Send request to our team'), findsNothing);
    },
  );

  testWidgets('paused waitlist shows preservation and no withdrawal', (
    tester,
  ) async {
    requests = [request(status: 'waitlisted', paused: true)];
    await pumpPage(tester);
    expect(find.text('Waiting for availability'), findsOneWidget);
    expect(
      find.textContaining('Rides and remaining paid time are preserved'),
      findsOneWidget,
    );
    expect(find.text('Withdraw request'), findsNothing);
    expect(writes, isEmpty);
  });

  testWidgets('withdrawal requires confirmation and reloads retained history', (
    tester,
  ) async {
    requests = [request()];
    await pumpPage(tester);
    await tester.tap(find.text('Withdraw request'));
    await tester.pumpAndSettle();
    expect(writes, isEmpty);
    await tester.tap(find.text('Withdraw'));
    await tester.pumpAndSettle();
    expect(writes.single.path, '/v1/me/commute-requests/request/withdraw');
    expect(find.text('Withdrawn'), findsOneWidget);
    expect(find.text('Request a commute change'), findsOneWidget);
  });

  testWidgets('shows the current purchase and keeps the form behind a button', (
    tester,
  ) async {
    commute = {
      'id': 'commute',
      'routeId': 'route',
      'routeName': 'Current corridor',
      'effectiveFrom': '2026-09-01',
      'effectiveTo': null,
      'legs': [
        for (final dir in ['outbound', 'return'])
          {
            'direction': dir,
            'scheduleId': 'schedule-$dir',
            'patternVersionId': 'version-$dir',
            'pickupOccurrenceId': '$dir-visit-0',
            'dropoffOccurrenceId': '$dir-visit-1',
            'localDeparture': dir == 'outbound' ? '06:30' : '17:30',
            'timeZone': 'Africa/Accra',
            'pickupName': 'Home',
            'dropoffName': 'Office',
          },
      ],
    };
    await pumpPage(tester);
    expect(find.text('My current commute'), findsOneWidget);
    expect(find.text('Current corridor'), findsOneWidget);
    expect(find.textContaining('Going · 6:30 AM'), findsOneWidget);
    expect(find.textContaining('Coming back · 5:30 PM'), findsOneWidget);
    expect(find.text('Since 1 Sep 2026'), findsOneWidget);
    expect(find.text('Send request to our team'), findsNothing);
    await tester.tap(find.text('Request a commute change'));
    await tester.pumpAndSettle();
    expect(find.text('Choose route'), findsOneWidget);
    await tester.ensureVisible(find.text('Cancel'));
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(find.text('Request a commute change'), findsOneWidget);
    expect(writes, isEmpty);
  });

  testWidgets('offline load shows refresh and never claims local success', (
    tester,
  ) async {
    failed = true;
    await pumpPage(tester);
    expect(find.textContaining('Connection unavailable'), findsOneWidget);
    expect(writes, isEmpty);
    failed = false;
    await tester.tap(find.text('Refresh requests'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Connection unavailable'), findsNothing);
  });

  test('replacement decision conflicts keep the server message', () {
    expect(
      commuteError(const ApiException(409, 'Resume before withdrawing')),
      'Resume before withdrawing',
    );
  });
}
