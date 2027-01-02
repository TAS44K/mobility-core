import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/onboard_page.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:trotxi_commuter/Features/Search/journey_search.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/main.dart';
import 'commuter_fonts.dart';
import 'journey_search_test.dart'
    show catalogEntry, choice, scheduleData, settleRequests, versionData;
import 'replacement_fixture.dart';

Future<Fixture> welcome(
  WidgetTester tester, {
  double scale = 1,
  Size size = const Size(430, 1100),
}) async {
  final f = Fixture();
  addTearDown(f.api.dispose);
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
  f.reply = (request) => jsonResponse(
    page([
      catalogEntry(
        schedules: [
          {
            ...scheduleData('outbound'),
            'localDeparture': '07:45',
            'id': 'later',
          },
          scheduleData('outbound'),
          scheduleData('return'),
          {
            ...scheduleData('outbound'),
            'id': 'expired',
            'localDeparture': '09:45',
            'effectiveTo': '2020-01-01',
            'effectiveFrom': '2019-01-01',
          },
        ],
      ),
    ]),
  );
  await tester.pumpWidget(
    MaterialApp(
      theme: AppTheme.lightTheme,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(
          context,
        ).copyWith(textScaler: TextScaler.linear(scale)),
        child: child!,
      ),
      home: OnBoardPage(client: f.api),
    ),
  );
  await tester.pumpAndSettle();
  expect(f.requests, isEmpty);
  return f;
}

Future<void> follow(WidgetTester tester, String label) async {
  expect(find.text(label), findsWidgets);
  final target = find.text(label).first;
  await tester.ensureVisible(target);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await settleRequests(tester);
}

void readOnly() {
  for (final label in [
    'Request a new route',
    'My requests',
    'Plan this commute',
    'Choose this journey',
    'Search the app',
    'GHS',
    'GH₵',
  ]) {
    expect(find.textContaining(label), findsNothing, reason: label);
  }
}

void main() {
  setUpAll(loadCommuterFonts);

  testWidgets(
    'signed-out startup waits for a tap and a route retry stays public',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await tester.pumpWidget(TrotxiCommuterApp(client: f.api));
      await settleRequests(tester);
      expect(f.api.stage.value, CommuterStage.signedOut);
      expect(f.requests.map((r) => r.path), ['/bootstrap']);

      f.reply = (_) => jsonResponse({
        'error': {'code': 'not_found', 'message': 'Unavailable'},
      }, 404);
      await follow(tester, 'Browse routes');
      expect(find.textContaining('Couldn’t load routes'), findsOneWidget);
      readOnly();
      f.reply = (_) => jsonResponse(page([]));
      await follow(tester, 'Try again');
      expect(find.text('No routes published yet'), findsOneWidget);
      readOnly();
      expect(f.requests.map((r) => r.path), [
        '/bootstrap',
        '/v1/route-catalog',
        '/v1/route-catalog',
      ]);
      expect(f.api.stage.value, CommuterStage.signedOut);
      await tester.pumpWidget(const SizedBox());
    },
  );
  testWidgets(
    'welcome opens public departures and ordered stops without a session',
    (tester) async {
      final f = await welcome(tester);
      await follow(tester, 'Browse routes');
      expect(find.text('Circle to Madina'), findsOneWidget);
      expect(find.text('Available trips'), findsNothing);
      readOnly();
      await follow(tester, 'View departures by date');
      expect(find.text('Find departures'), findsOneWidget);
      expect(find.text('Departures for this date'), findsOneWidget);
      expect(find.text('From Circle to Madina'), findsOneWidget);
      expect(find.text('From Madina to Circle'), findsOneWidget);
      expect(find.textContaining('6:30 AM · 7:45 AM'), findsOneWidget);
      expect(find.textContaining('5:30 PM'), findsOneWidget);
      expect(find.textContaining('9:45 AM'), findsNothing);
      readOnly();
      await follow(tester, 'From Circle to Madina');
      expect(find.text('Preview stops'), findsOneWidget);
      expect(find.text('Map unavailable'), findsNothing);
      final positions = [
        'Circle',
        '37 Military Hospital',
        'Madina',
      ].map((stop) => tester.getTopLeft(find.text(stop)).dy).toList();
      expect(positions[0], lessThan(positions[1]));
      expect(positions[1], lessThan(positions[2]));
      readOnly();
      expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
      expect(f.requests.single.method, 'GET');
      expect(
        f.requests.single.headers.keys.map((k) => k.toLowerCase()),
        isNot(contains('authorization')),
      );
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Search routes'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await follow(tester, 'Sign in');
      expect(find.text('Forgot password?'), findsOneWidget);
    },
  );

  testWidgets(
    'route matches and empty searches never lead guests into account actions',
    (tester) async {
      final f = await welcome(tester);
      await follow(tester, 'Browse routes');
      await follow(tester, 'View departures by date');
      await tester.enterText(
        find.byKey(const ValueKey('journey-from')),
        '37 Military Hospital',
      );
      final to = find.byKey(const ValueKey('journey-to'));
      await tester.enterText(to, 'Circle');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
      expect(find.text('37 Military Hospital to Circle'), findsOneWidget);
      expect(find.textContaining('5:30 PM'), findsOneWidget);
      readOnly();
      await follow(tester, 'Preview route & stops');
      expect(
        tester.getTopLeft(find.text('Madina')).dy,
        lessThan(tester.getTopLeft(find.text('Circle')).dy),
      );
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.enterText(to, 'Missing town');
      await tester.pumpAndSettle();
      expect(find.text('No direct route found'), findsOneWidget);
      readOnly();
      expect(f.requests, hasLength(1));
    },
  );

  testWidgets(
    'a later departure shows its own stops when the route changes during the day',
    (tester) async {
      final f = await welcome(tester);
      final first = versionData('outbound');
      final later = {
        ...first,
        'id': 'revised',
        'revision': 2,
        'stops': [
          for (final stop in first['stops']! as List<Map<String, Object?>>)
            {...stop, if (stop['ordinal'] == 1) 'name': 'New market'},
        ],
      };
      f.reply = (_) => jsonResponse(
        page([
          {
            ...catalogEntry(
              schedules: [
                scheduleData('outbound'),
                {
                  ...scheduleData('outbound'),
                  'id': 'revised-service',
                  'localDeparture': '08:15',
                  'patternVersionId': 'revised',
                },
              ],
            ),
            'versions': [first, later],
          },
        ]),
      );
      await follow(tester, 'Browse routes');
      await follow(tester, 'View departures by date');
      expect(find.text('From Circle to Madina'), findsNWidgets(2));
      await follow(tester, '8:15 AM');
      expect(find.text('New market'), findsOneWidget);
      expect(find.text('37 Military Hospital'), findsNothing);
      expect(find.textContaining('6:30 AM'), findsNothing);
      readOnly();
    },
  );

  testWidgets('Browse routes includes routes with no published schedule', (
    t,
  ) async {
    final f = await welcome(t);
    f.reply = (_) => jsonResponse(page([catalogEntry(schedules: [])]));
    await follow(t, 'Browse routes');
    expect(find.text('Circle to Madina'), findsOneWidget);
    expect(find.text('No schedule published yet'), findsOneWidget);
    expect(find.text('No departures on this date'), findsNothing);
    expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
    readOnly();
  });

  testWidgets('guests can see routes with no service on the search date', (
    t,
  ) async {
    final f = await welcome(t);
    f.reply = (_) => jsonResponse(
      page([
        catalogEntry(
          schedules: [
            for (final direction in ['outbound', 'return'])
              {...scheduleData(direction), 'effectiveFrom': '2035-01-01'},
          ],
        ),
      ]),
    );
    await follow(t, 'Browse routes');
    expect(find.text('Circle to Madina'), findsOneWidget);
    expect(find.text('Available trips'), findsNothing);
    expect(find.text('No departures on this date'), findsNothing);
    expect(find.byKey(const ValueKey('journey-from')), findsNothing);
    readOnly();
    await follow(t, 'Circle to Madina');
    readOnly();
    expect(find.text('37 Military Hospital'), findsOneWidget);
    expect(find.text('Create account'), findsOneWidget);
    expect(f.requests.map((r) => r.path), ['/v1/route-catalog']);
  });

  testWidgets('guests can create an account from every browsing screen', (
    tester,
  ) async {
    final f = await welcome(tester);
    Future<void> signUp() async {
      final button = find.widgetWithText(FilledButton, 'Create account');
      expect(button.hitTestable(), findsOneWidget);
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(find.byType(PhonePasswordPage), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    await follow(tester, 'Browse routes');
    await signUp();
    await follow(tester, 'View departures by date');
    await signUp();
    await follow(tester, 'From Circle to Madina');
    expect(find.text('Preview stops'), findsOneWidget);
    await signUp();
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('journey-from')),
      'Circle',
    );
    await tester.enterText(
      find.byKey(const ValueKey('journey-to')),
      'Missing town',
    );
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(find.text('No direct route found'), findsOneWidget);
    expect(
      find.textContaining('request a new route once you have an account'),
      findsOneWidget,
    );
    await signUp();
    expect(f.requests, hasLength(1));
  });

  testWidgets(
    'browsing opens on the next day with a bus and keeps a chosen day',
    (tester) async {
      final f = await welcome(tester);
      final now = DateTime.now().toUtc();
      final next = DateTime.utc(now.year, now.month, now.day + 3);
      f.reply = (_) => jsonResponse(
        page([
          catalogEntry(
            schedules: [
              {
                ...scheduleData('outbound'),
                'weekdays': [next.weekday],
              },
            ],
          ),
        ]),
      );
      await follow(tester, 'Browse routes');
      await follow(tester, 'View departures by date');
      expect(find.text('No departures on this date'), findsNothing);
      expect(find.text('From Circle to Madina'), findsOneWidget);
      await follow(tester, DateFormat('EEE, d MMM').format(next));
      await tester.tap(find.text('${next.day}').last);
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      expect(find.text(DateFormat('EEE, d MMM').format(next)), findsOneWidget);
    },
  );

  test('today counts only while a bus is still to come', () {
    final choices = [choice()];
    DateTime? at(int hour) =>
        nextDepartureDay(choices, DateTime.utc(2026, 10, 12, hour));
    expect(at(6), DateTime(2026, 10, 12));
    expect(at(7), DateTime(2026, 10, 13));
    expect(nextDepartureDay(const [], DateTime.utc(2026, 10, 12)), isNull);
  });

  testWidgets('landscape keeps discovery and account actions in reach', (
    tester,
  ) async {
    await welcome(tester, size: const Size(844, 390));
    for (final label in [
      'Browse routes',
      'How it works',
      'Sign in',
      'Create account',
    ]) {
      expect(find.text(label).hitTestable(), findsOneWidget);
    }
  });

  testWidgets('the guide works offline and opens routes at large text sizes', (
    tester,
  ) async {
    final f = await welcome(tester, scale: 2, size: const Size(320, 640));
    expect(find.text('How it works').hitTestable(), findsOneWidget);
    expect(find.text('Browse routes').hitTestable(), findsOneWidget);
    await follow(tester, 'How it works');
    expect(find.text('How Trotxi works'), findsOneWidget);
    expect(find.text('Find your route'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Browse routes'),
      180,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Board with your pass'), findsOneWidget);
    expect(f.requests, isEmpty);
    readOnly();
    await follow(tester, 'Browse routes');
    expect(find.byKey(const ValueKey('journey-from')), findsNothing);
    expect(find.text('Search routes'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Circle to Madina'),
      180,
      scrollable: find
          .descendant(
            of: find.byType(ListView),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await follow(tester, 'Circle to Madina');
    await tester.scrollUntilVisible(
      find.text('37 Military Hospital'),
      180,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    final stop = tester.getRect(find.text('37 Military Hospital'));
    expect(stop.top, greaterThanOrEqualTo(kToolbarHeight));
    expect(stop.bottom, lessThanOrEqualTo(640));
    expect(tester.takeException(), isNull);
    expect(f.requests.single.path, '/v1/route-catalog');
  });
}
