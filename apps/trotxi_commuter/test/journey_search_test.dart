import 'dart:async';
import 'package:flutter/material.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/commute_selection.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Search/journey_search.dart';
import 'package:trotxi_commuter/Features/Search/journey_search_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/commute_picker.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_tab.dart';
import 'package:trotxi_commuter/core/cache/public_cache.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/standby_page.dart';
import 'replacement_fixture.dart';

final _serializers = wire.TrotxiApiClient().serializers;
final _day = DateTime.utc(2026, 10, 12);
Map<String, Object?> routeData(String id) => {
  'id': id,
  'name': 'Circle to Madina',
  'description': null,
  'patternIds': ['outbound', 'return'],
  'acceptsDriverRequests': false,
  'archived': false,
  'editToken': 'route:1',
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};
Map<String, Object?> patternData(String direction) => {
  'id': direction,
  'routeId': 'route',
  'direction': direction,
  'publishedVersionId': 'v-$direction',
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};
Map<String, Object?> versionData(String direction) => {
  'id': 'v-$direction',
  'patternId': direction,
  'revision': 1,
  'state': 'published',
  'effectiveFrom': timestamp,
  'effectiveTo': null,
  'geometryId': null,
  'editToken': 'version:1',
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
  'stops': [
    for (var i = 0; i < 3; i++)
      {
        'id': '$direction-$i',
        'stopId': 'stop-$i',
        'ordinal': i,
        'name': (direction == 'outbound'
            ? ['Circle', '37 Military Hospital', 'Madina']
            : ['Madina', '37 Military Hospital', 'Circle'])[i],
        'location': {'latitude': 5.6, 'longitude': -.1},
      },
  ],
};
Map<String, Object?> scheduleData(String direction) => {
  'id': 's-$direction',
  'departureId': 'd-$direction',
  'patternId': direction,
  'patternVersionId': 'v-$direction',
  'serviceWindow': direction == 'outbound' ? 'morning' : 'evening',
  'localDeparture': direction == 'outbound' ? '06:30' : '17:30',
  'timeZone': 'Africa/Accra',
  'weekdays': [1, 2, 3, 4, 5, 6, 7],
  'effectiveFrom': '2026-09-01',
  'effectiveTo': null,
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};
CommuteLegChoice choice([String direction = 'outbound']) => CommuteLegChoice(
  route: _serializers.deserializeWith(
    wire.Route.serializer,
    routeData('route'),
  )!,
  pattern: _serializers.deserializeWith(
    wire.Pattern.serializer,
    patternData(direction),
  )!,
  version: _serializers.deserializeWith(
    wire.PatternVersion.serializer,
    versionData(direction),
  )!,
  schedule: _serializers.deserializeWith(
    wire.Schedule.serializer,
    scheduleData(direction),
  )!,
);
CommuteLegChoice changed(
  CommuteLegChoice c, {
  wire.Schedule? schedule,
  wire.PatternVersion? version,
}) => CommuteLegChoice(
  route: c.route,
  pattern: c.pattern,
  version: version ?? c.version,
  schedule: schedule ?? c.schedule,
);

/// [failSchedule] leaves the return departure without its stops, as an
/// inconsistent route would look. The app must report it, not hide it.
Map<String, Object?> catalogEntry({
  String id = 'route',
  bool failSchedule = false,
  List<Map<String, Object?>>? schedules,
}) => {
  'route': routeData(id),
  'patterns': [
    for (final direction in ['outbound', 'return'])
      {...patternData(direction), 'routeId': id},
  ],
  'versions': [
    versionData('outbound'),
    if (!failSchedule) versionData('return'),
  ],
  'schedules': schedules ?? [scheduleData('outbound'), scheduleData('return')],
};

void catalogReplies(Fixture fixture, {bool failSchedule = false}) {
  fixture.reply = (request) => request.path == '/v1/route-catalog'
      ? jsonResponse(page([catalogEntry(failSchedule: failSchedule)]))
      : unavailable();
}

/// A copy old enough that every screen must check for a newer one.
Future<MemoryCache> savedYesterday([
  List<Map<String, Object?>>? entries,
]) async {
  final cache = MemoryCache();
  await cache.write(JourneyCatalogStore.cacheKey, entries ?? [catalogEntry()]);
  cache.values[JourneyCatalogStore.cacheKey] = CachedValue(
    cache.values[JourneyCatalogStore.cacheKey]!.value,
    DateTime.now().subtract(const Duration(days: 1)),
  );
  return cache;
}

ResponseBody unavailable() => jsonResponse({
  'error': {'code': 'unavailable', 'message': 'Unavailable'},
}, 503);

Future<void> settleRequests(WidgetTester tester) async {
  await tester.runAsync(
    () => Future<void>.delayed(const Duration(milliseconds: 100)),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('signed-in route cards have directional titles', (t) async {
    final f = Fixture();
    addTearDown(f.api.dispose);
    await f.signedIn();
    catalogReplies(f);
    await t.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: JourneySearchPage(client: f.api),
      ),
    );
    await settleRequests(t);
    final titles = t
        .widgetList<ListTile>(find.byType(ListTile))
        .map((e) => e.title)
        .whereType<Text>()
        .map((e) => e.data);
    expect(
      titles,
      containsAll(['From Circle to Madina', 'From Madina to Circle']),
    );
    await t.ensureVisible(find.text('From Madina to Circle'));
    await t.pumpAndSettle();
    await t.tap(find.text('From Madina to Circle'));
    await t.pumpAndSettle();
    expect(
      t
          .widget<TextField>(find.widgetWithText(TextField, 'From'))
          .controller!
          .text,
      'Madina',
    );
    expect(
      t
          .widget<TextField>(find.widgetWithText(TextField, 'To'))
          .controller!
          .text,
      'Circle',
    );
  });

  test('ranks exact and prefix stop names above one-character typos', () {
    expect(searchScore('Madina', 'MADINA'), 100);
    expect(
      searchScore('Madina Station', 'madina'),
      greaterThan(searchScore('Madina', 'madna')),
    );
    expect(searchScore('37 Military Hospital', 'hospital 37'), greaterThan(0));
    expect(searchScore('Circle-Station', 'circle station'), 100);
    expect(searchScore('Madina', 'med'), -1);
  });
  test('matches downstream stops, not route names or reversed travel', () {
    final c = choice();
    expect(
      findJourneys(
        [c],
        from: 'circle',
        to: 'military',
        day: _day,
      ).single.dropoff.name,
      '37 Military Hospital',
    );
    expect(findJourneys([c], from: 'madina', to: 'circle', day: _day), isEmpty);
    expect(
      findJourneys(
        [c, choice('return')],
        from: 'madina',
        to: 'circle',
        day: _day,
      ).single.choice.pattern.direction,
      wire.PatternDirectionEnum.return_,
    );
    expect(findJourneys([c], from: '', to: 'madina', day: _day), isEmpty);
    expect(findJourneys([c], from: 'circle', to: 'circle', day: _day), isEmpty);
  });
  test(
    'respects weekdays, inclusive schedule dates and exclusive version end',
    () {
      final c = choice();
      final bounded = changed(
        c,
        schedule: c.schedule.rebuild(
          (b) => b
            ..effectiveFrom = wire.Date(2026, 10, 12)
            ..effectiveTo = wire.Date(2026, 10, 12),
        ),
      );
      expect(operatesOn(bounded, _day), isTrue);
      expect(
        operatesOn(bounded, _day.subtract(const Duration(days: 1))),
        isFalse,
      );
      expect(operatesOn(bounded, _day.add(const Duration(days: 1))), isFalse);
      expect(
        operatesOn(
          changed(
            c,
            schedule: c.schedule.rebuild((b) => b.weekdays.replace([2])),
          ),
          _day,
        ),
        isFalse,
      );
      expect(
        operatesOn(
          changed(
            c,
            version: c.version.rebuild(
              (b) => b.effectiveTo = _day.add(
                const Duration(hours: 6, minutes: 30),
              ),
            ),
          ),
          _day,
        ),
        isFalse,
      );
      expect(
        operatesOn(
          changed(
            c,
            version: c.version.rebuild(
              (b) => b.effectiveFrom = _day.add(const Duration(hours: 7)),
            ),
          ),
          _day,
        ),
        isFalse,
      );
    },
  );
  test('loop visits retain occurrence identity', () {
    final c = choice();
    final loop = changed(
      c,
      version: c.version.rebuild(
        (b) => b.stops[2] = c.version.stops[2].rebuild(
          (s) => s
            ..name = 'Circle'
            ..stopId = 'stop-0',
        ),
      ),
    );
    final result = findJourneys(
      [loop],
      from: 'circle',
      to: 'circle',
      day: _day,
    ).single;
    expect(result.pickup.id, isNot(result.dropoff.id));
  });
  test('catalogue caches public data and retries partial failures', () async {
    final fixture = Fixture();
    await fixture.signedIn();
    catalogReplies(fixture, failSchedule: true);
    final store = JourneyCatalogStore.forClient(fixture.api);
    expect((await store.load(fixture.api)).failedRoutes, 1);
    catalogReplies(fixture);
    expect((await store.load(fixture.api)).choices, hasLength(2));
    final count = fixture.requests.length;
    await store.load(fixture.api);
    expect(fixture.requests.length, count);
    await store.load(fixture.api, refresh: true);
    expect(fixture.requests.length, greaterThan(count));
    expect(fixture.requests.any((r) => r.path.contains('/me/')), isFalse);
    fixture.api.dispose();
  });
  test('one request loads every route, however many there are', () async {
    final fixture = Fixture();
    await fixture.signedIn();
    fixture.reply = (_) => jsonResponse(
      page([for (var i = 0; i < 12; i++) catalogEntry(id: 'route-$i')]),
    );
    final catalog = await JourneyCatalogStore.forClient(
      fixture.api,
    ).load(fixture.api);
    expect(catalog.routes, hasLength(12));
    expect(catalog.choices, hasLength(24));
    expect(fixture.requests.map((r) => r.path), ['/v1/route-catalog']);
    fixture.api.dispose();
  });
  test('a saved catalogue survives a restart and matches the server', () async {
    final cache = MemoryCache();
    final first = Fixture(publicCache: cache);
    await first.signedIn();
    catalogReplies(first);
    final live = await JourneyCatalogStore.forClient(first.api).load(first.api);
    first.api.dispose();

    final second = Fixture(publicCache: cache);
    await second.signedIn();
    final saved = await JourneyCatalogStore.forClient(
      second.api,
    ).saved(second.api);
    expect(second.requests, isEmpty);
    expect(saved!.routes, live.routes);
    expect(
      saved.choices.map((c) => (c.schedule, c.version, c.pattern)),
      live.choices.map((c) => (c.schedule, c.version, c.pattern)),
    );
    second.api.dispose();
  });
  test('an incomplete or unknown catalogue is never saved or shown', () async {
    final cache = MemoryCache();
    final fixture = Fixture(publicCache: cache);
    await fixture.signedIn();
    catalogReplies(fixture, failSchedule: true);
    final store = JourneyCatalogStore.forClient(fixture.api);
    await store.load(fixture.api);
    expect(cache.values, isEmpty);
    cache.values[JourneyCatalogStore.cacheKey] = CachedValue([
      {'shape': 'from another app version'},
    ], DateTime.now());
    expect(await store.saved(fixture.api), isNull);
    fixture.api.dispose();
  });
  testWidgets('saved routes show at once, then the current ones replace them', (
    tester,
  ) async {
    final cache = await savedYesterday();
    final fixture = Fixture(publicCache: cache);
    await fixture.signedIn();
    final response = Completer<ResponseBody>();
    fixture.reply = (_) => response.future;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: JourneySearchPage(client: fixture.api),
      ),
    );
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pump();
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.text('From Circle to Madina'), findsWidgets);
    final renamed = catalogEntry();
    renamed['route'] = {...routeData('route'), 'name': 'Circle to Adenta'};
    response.complete(jsonResponse(page([renamed])));
    await settleRequests(tester);
    expect(find.text('Circle to Adenta'), findsWidgets);
    expect(find.text('Circle to Madina'), findsNothing);
    fixture.api.dispose();
  });
  testWidgets('saved routes never claim that a journey does not exist', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(430, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final fixture = Fixture(publicCache: await savedYesterday());
    await fixture.signedIn();
    final response = Completer<ResponseBody>();
    fixture.reply = (_) => response.future;
    await tester.pumpWidget(
      MaterialApp(
        home: JourneySearchPage(
          client: fixture.api,
          from: 'Madina',
          to: 'Adenta',
        ),
      ),
    );
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pump();
    expect(find.text('Checking for current routes'), findsOneWidget);
    expect(find.text('No direct route found'), findsNothing);
    expect(find.text('Request a new route'), findsNothing);
    response.complete(jsonResponse(page([catalogEntry()])));
    await settleRequests(tester);
    expect(find.text('No direct route found'), findsOneWidget);
    expect(find.text('Request a new route'), findsOneWidget);
    fixture.api.dispose();
  });
  testWidgets('a partial catalogue whose retry fails shows one message', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(430, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final fixture = Fixture();
    await fixture.signedIn();
    catalogReplies(fixture, failSchedule: true);
    await tester.pumpWidget(
      MaterialApp(home: JourneySearchPage(client: fixture.api)),
    );
    await settleRequests(tester);
    fixture.reply = (_) => unavailable();
    await tester.tap(find.text('Try again'));
    await settleRequests(tester);
    expect(find.text('Couldn’t check for changes'), findsOneWidget);
    expect(find.textContaining('Some may be missing.'), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);
    fixture.api.dispose();
  });
  group('commute picker list', () {
    late Fixture fixture;
    Future<void> open(WidgetTester tester, PublicCache cache) async {
      await tester.binding.setSurfaceSize(const Size(430, 2400));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final reply = fixture.reply;
      fixture = Fixture(publicCache: cache)..reply = reply;
      await fixture.signedIn();
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: TextButton(
                child: const Text('Open picker'),
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => CommutePickerPage(client: fixture.api),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open picker'));
      await tester.pump();
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 50)),
      );
      await tester.pump(const Duration(milliseconds: 400));
    }

    setUp(() => fixture = Fixture());
    tearDown(() => fixture.api.dispose());

    testWidgets('a route chosen mid-refresh leaves the current list behind', (
      tester,
    ) async {
      final response = Completer<ResponseBody>();
      fixture.reply = (_) => response.future;
      await open(tester, await savedYesterday());
      await tester.tap(find.text('Circle to Madina'));
      await tester.pump();
      final renamed = catalogEntry();
      renamed['route'] = {...routeData('route'), 'name': 'Circle to Adenta'};
      final added = catalogEntry(id: 'added');
      added['route'] = {...routeData('added'), 'name': 'Tema to Accra'};
      response.complete(jsonResponse(page([renamed, added])));
      await settleRequests(tester);
      expect(find.text('6:30 AM'), findsOneWidget);
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Circle to Madina'), findsNothing);
      expect(find.text('Circle to Adenta'), findsOneWidget);
      expect(find.text('Tema to Accra'), findsOneWidget);
      expect(fixture.requests, hasLength(1));
    });
    testWidgets('a withdrawn route returns to the routes still running', (
      tester,
    ) async {
      final response = Completer<ResponseBody>();
      fixture.reply = (_) => response.future;
      await open(tester, await savedYesterday());
      await tester.tap(find.text('Circle to Madina'));
      await tester.pump();
      final other = catalogEntry(id: 'other');
      other['route'] = {...routeData('other'), 'name': 'Tema to Accra'};
      response.complete(jsonResponse(page([other])));
      await settleRequests(tester);
      expect(
        find.text(
          'Circle to Madina is no longer running. Choose another route.',
        ),
        findsOneWidget,
      );
      expect(find.text('Circle to Madina'), findsNothing);
      expect(find.text('Tema to Accra'), findsOneWidget);
    });
    testWidgets('offline, saved routes say so and Back returns to them', (
      tester,
    ) async {
      fixture.reply = (_) => unavailable();
      await open(tester, await savedYesterday());
      await settleRequests(tester);
      expect(find.text('Couldn’t check for changes'), findsOneWidget);
      await tester.tap(find.text('Circle to Madina'));
      await settleRequests(tester);
      expect(find.text('Could not load choices'), findsOneWidget);
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Circle to Madina'), findsOneWidget);
      expect(find.text('Couldn’t check for changes'), findsOneWidget);
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Open picker'), findsOneWidget);
    });
    testWidgets('departures show the route name the server just sent', (
      tester,
    ) async {
      final response = Completer<ResponseBody>();
      fixture.reply = (_) => response.future;
      await open(tester, await savedYesterday());
      await tester.tap(find.text('Circle to Madina'));
      await tester.pump();
      final renamed = catalogEntry();
      renamed['route'] = {...routeData('route'), 'name': 'Circle to Adenta'};
      response.complete(jsonResponse(page([renamed])));
      await settleRequests(tester);
      expect(find.text('6:30 AM'), findsOneWidget);
      expect(find.text('Circle to Adenta'), findsOneWidget);
      expect(find.text('Circle to Madina'), findsNothing);
    });
    testWidgets('a withdrawn route clears the search that found it', (
      tester,
    ) async {
      fixture.reply = (_) => jsonResponse(page([catalogEntry()]));
      await open(tester, await savedYesterday());
      await settleRequests(tester);
      final search = find.widgetWithText(TextField, 'Search routes');
      await tester.enterText(search, 'madina');
      await tester.pumpAndSettle();
      final other = catalogEntry(id: 'other');
      other['route'] = {...routeData('other'), 'name': 'Tema to Accra'};
      fixture.reply = (_) => jsonResponse(page([other]));
      await tester.tap(find.text('Circle to Madina'));
      await settleRequests(tester);
      expect(find.textContaining('is no longer running'), findsOneWidget);
      expect(find.text('Tema to Accra'), findsOneWidget);
      expect(find.text('No matching routes'), findsNothing);
      expect(tester.widget<TextField>(search).controller?.text, isEmpty);
    });
    testWidgets('Back keeps the route search visible while it still filters', (
      tester,
    ) async {
      final other = catalogEntry(id: 'other');
      other['route'] = {...routeData('other'), 'name': 'Tema to Accra'};
      fixture.reply = (_) => jsonResponse(page([catalogEntry(), other]));
      await open(tester, await savedYesterday());
      await settleRequests(tester);
      final search = find.widgetWithText(TextField, 'Search routes');
      await tester.enterText(search, 'Madina');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Circle to Madina'));
      await settleRequests(tester);
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Tema to Accra'), findsNothing);
      expect(
        find.descendant(of: search, matching: find.text('Madina')),
        findsOneWidget,
      );
    });
    testWidgets('Try again asks the server even when the copy is recent', (
      tester,
    ) async {
      fixture.reply = (_) => jsonResponse(page([catalogEntry()]));
      await open(tester, await savedYesterday());
      await settleRequests(tester);
      // The list is now seconds old. Opening a route fails and Back says so.
      fixture.reply = (_) => unavailable();
      await tester.tap(find.text('Circle to Madina'));
      await settleRequests(tester);
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Couldn’t check for changes'), findsOneWidget);
      final before = fixture.requests.length;
      await tester.tap(find.text('Try again'));
      await settleRequests(tester);
      expect(fixture.requests.length, greaterThan(before));
      expect(find.text('Couldn’t check for changes'), findsOneWidget);
      expect(find.text('Circle to Madina'), findsOneWidget);
      final other = catalogEntry(id: 'other');
      other['route'] = {...routeData('other'), 'name': 'Tema to Accra'};
      fixture.reply = (_) => jsonResponse(page([other]));
      await tester.tap(find.text('Try again'));
      await settleRequests(tester);
      expect(find.text('Couldn’t check for changes'), findsNothing);
      expect(find.text('Tema to Accra'), findsOneWidget);
    });
    testWidgets('an empty saved copy never hides a failed load', (
      tester,
    ) async {
      fixture.reply = (_) => unavailable();
      await open(tester, await savedYesterday([]));
      await settleRequests(tester);
      expect(find.text('Could not load choices'), findsOneWidget);
      expect(find.text('No routes yet'), findsNothing);
    });
  });
  testWidgets('a failed refresh keeps the saved routes and says so', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(430, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final cache = await savedYesterday();
    final fixture = Fixture(publicCache: cache);
    await fixture.signedIn();
    fixture.reply = (_) => unavailable();
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: JourneySearchPage(client: fixture.api),
      ),
    );
    await settleRequests(tester);
    expect(find.text('Couldn’t check for changes'), findsOneWidget);
    expect(find.text('Routes unavailable'), findsNothing);
    expect(find.text('From Circle to Madina'), findsWidgets);
    await tester.enterText(find.widgetWithText(TextField, 'From'), 'Tema');
    await tester.enterText(find.widgetWithText(TextField, 'To'), 'Kasoa');
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();
    expect(find.text('No matches in loaded routes'), findsOneWidget);
    expect(find.text('Request a new route'), findsOneWidget);
    fixture.api.dispose();
  });
  for (final (name, reply, message) in [
    ('offline', unavailable, null),
    (
      'a withdrawn route',
      () => jsonResponse(page([])),
      'Circle to Madina is no longer running. Choose another route.',
    ),
    (
      'a changed departure',
      () => jsonResponse(
        page([
          catalogEntry(
            schedules: [
              {...scheduleData('outbound'), 'id': 'replacement'},
            ],
          ),
        ]),
      ),
      'That journey has changed. Please choose your departure and stops again.',
    ),
  ]) {
    testWidgets('a saved journey cannot be planned with $name', (tester) async {
      final cache = MemoryCache();
      await cache.write(JourneyCatalogStore.cacheKey, [catalogEntry()]);
      final fixture = Fixture(publicCache: cache);
      await fixture.signedIn();
      // Even a copy saved seconds ago must be checked with the server.
      final saved = await JourneyCatalogStore.forClient(
        fixture.api,
      ).saved(fixture.api);
      fixture.reply = (_) => reply();
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: CommutePickerPage(
            client: fixture.api,
            initialJourney: findJourneys(
              saved!.choices,
              from: 'circle',
              to: 'madina',
              day: _day,
            ).single,
          ),
        ),
      );
      await settleRequests(tester);
      expect(
        fixture.requests.where((r) => r.path == '/v1/route-catalog'),
        isNotEmpty,
      );
      expect(find.textContaining('Going: Circle → Madina'), findsNothing);
      if (message != null) expect(find.text(message), findsOneWidget);
      expect(tester.takeException(), isNull);
      fixture.api.dispose();
    });
  }
  testWidgets(
    'stop search, swapping and selected-journey navigation work on a small screen',
    (tester) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final fixture = Fixture();
      await fixture.signedIn();
      catalogReplies(fixture);
      JourneyMatch? selected;
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Builder(
            builder: (context) => Scaffold(
              body: TextButton(
                onPressed: () async {
                  selected = await Navigator.of(context).push<JourneyMatch>(
                    MaterialPageRoute(
                      builder: (_) => JourneySearchPage(
                        client: fixture.api,
                        selectOnly: true,
                      ),
                    ),
                  );
                },
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open'));
      await settleRequests(tester);
      await tester.enterText(find.widgetWithText(TextField, 'From'), 'Circl');
      await tester.enterText(find.widgetWithText(TextField, 'To'), 'Madina');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pumpAndSettle();
      expect(find.text('Circle → Madina'), findsOneWidget);
      await tester.tap(find.byTooltip('Swap pickup and destination'));
      await tester.pumpAndSettle();
      expect(find.text('Madina → Circle'), findsOneWidget);
      await tester.ensureVisible(find.text('Choose this journey'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose this journey'));
      await tester.pumpAndSettle();
      expect(selected?.pickup.name, 'Madina');
      expect(tester.takeException(), isNull);
      fixture.api.dispose();
    },
  );
  testWidgets('partial failure is not presented as complete route coverage', (
    tester,
  ) async {
    final fixture = Fixture();
    await fixture.signedIn();
    catalogReplies(fixture, failSchedule: true);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: JourneySearchPage(client: fixture.api),
      ),
    );
    await settleRequests(tester);
    expect(find.text('Some routes couldn’t load'), findsOneWidget);
    await tester.ensureVisible(find.text('Try again'));
    catalogReplies(fixture);
    await tester.tap(find.text('Try again'));
    await settleRequests(tester);
    expect(find.text('Some routes couldn’t load'), findsNothing);
    expect(tester.takeException(), isNull);
    fixture.api.dispose();
  });
  for (final (searched, date, picked, expected) in [
    (
      'weekday',
      DateTime.utc(2026, 10, 15),
      true,
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    ),
    ('Saturday', DateTime.utc(2026, 10, 17), true, ['Sat']),
    (
      'Saturday that search opened on by itself',
      DateTime.utc(2026, 10, 17),
      false,
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    ),
  ]) {
    testWidgets('Plan this commute preselects days for a searched $searched', (
      tester,
    ) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      f.transport.dio.interceptors.removeWhere(
        (i) => i is wire.AuthInterceptor,
      );
      f.reply = (o) => o.path == '/v1/me/verification'
          ? jsonResponse({
              'data': {
                'phone': {
                  'status': 'verified',
                  'maskedNumber': null,
                  'verifiedAt': timestamp,
                },
                'standbyEligible': true,
                'missing': <String>[],
              },
            })
          : jsonResponse(page([]));
      final selected = findJourneys(
        [choice()],
        from: 'circle',
        to: 'madina',
        day: date,
        dayChosen: picked,
      ).single;
      await tester.binding.setSurfaceSize(const Size(430, 1100));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: StandbyPage(client: f.api, initialJourney: selected),
        ),
      );
      await tester.pumpAndSettle();
      final chips = tester.widgetList<FilterChip>(find.byType(FilterChip));
      expect(
        chips.where((c) => c.selected).map((c) => (c.label as Text).data),
        expected,
      );
    });
  }
  testWidgets('changing the requested day releases the original search date', (
    tester,
  ) async {
    final f = Fixture();
    addTearDown(f.api.dispose);
    await f.signedIn();
    f.reply = (request) => request.path == '/v1/route-catalog'
        ? jsonResponse(
            page([
              catalogEntry(
                schedules: [
                  scheduleData('outbound'),
                  {
                    ...scheduleData('return'),
                    'weekdays': [1],
                  },
                ],
              ),
            ]),
          )
        : unavailable();
    final selected = findJourneys(
      [choice()],
      from: 'circle',
      to: 'madina',
      day: DateTime.utc(2026, 10, 17),
    ).single;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: CommutePickerPage(
          client: f.api,
          initialJourney: selected,
          travelDays: const {1},
        ),
      ),
    );
    await settleRequests(tester);
    expect(find.textContaining('Going: Circle → Madina'), findsOneWidget);
    expect(find.text('5:30 PM'), findsOneWidget);
  });
  testWidgets('selected outbound is preserved and return choices are shown', (
    tester,
  ) async {
    final fixture = Fixture();
    await fixture.signedIn();
    catalogReplies(fixture);
    final selected = findJourneys(
      [choice()],
      from: 'circle',
      to: 'madina',
      day: _day,
    ).single;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: CommutePickerPage(client: fixture.api, initialJourney: selected),
      ),
    );
    await settleRequests(tester);
    expect(find.textContaining('Going: Circle → Madina'), findsOneWidget);
    expect(find.text('5:30 PM'), findsOneWidget);
    fixture.api.dispose();
  });
  testWidgets('profile includes saved email without overflow', (tester) async {
    final fixture = Fixture();
    await fixture.signedIn();
    fixture.reply = (_) => jsonResponse({
      'data': {
        ...account('Mino Kwame Kuda'),
        'email': 'mino.long.address@example.com',
        'phone': '+233543843855',
      },
    });
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: Scaffold(body: ProfileTab(client: fixture.api)),
      ),
    );
    await settleRequests(tester);
    expect(find.text('mino.long.address@example.com'), findsOneWidget);
    expect(tester.takeException(), isNull);
    fixture.api.dispose();
  });
  testWidgets('retry preserves the selected journey', (tester) async {
    final fixture = Fixture();
    await fixture.signedIn();
    catalogReplies(fixture, failSchedule: true);
    final selected = findJourneys(
      [choice()],
      from: 'circle',
      to: 'madina',
      day: _day,
    ).single;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: CommutePickerPage(client: fixture.api, initialJourney: selected),
      ),
    );
    await settleRequests(tester);
    catalogReplies(fixture);
    await tester.tap(find.text('Try again'));
    await settleRequests(tester);
    expect(find.textContaining('Going: Circle → Madina'), findsOneWidget);
    expect(find.text('5:30 PM'), findsOneWidget);
    fixture.api.dispose();
  });
  testWidgets('return seed excludes same-window outbound choices', (
    tester,
  ) async {
    final fixture = Fixture();
    await fixture.signedIn();
    catalogReplies(fixture);
    fixture.reply = (_) => jsonResponse(
      page([
        catalogEntry(
          schedules: [
            scheduleData('return'),
            scheduleData('outbound'),
            {
              ...scheduleData('outbound'),
              'id': 'incompatible',
              'serviceWindow': 'evening',
              'localDeparture': '18:45',
            },
          ],
        ),
      ]),
    );
    final selected = findJourneys(
      [choice('return')],
      from: 'madina',
      to: 'circle',
      day: _day,
    ).single;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: CommutePickerPage(client: fixture.api, initialJourney: selected),
      ),
    );
    await settleRequests(tester);
    expect(find.text('6:30 AM'), findsOneWidget);
    expect(find.text('6:45 PM'), findsNothing);
    fixture.api.dispose();
  });
  testWidgets('Back during a seeded load leaves the picker', (tester) async {
    final fixture = Fixture();
    await fixture.signedIn();
    final response = Completer<ResponseBody>();
    fixture.reply = (_) => response.future;
    final c = choice();
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              child: const Text('Open picker'),
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => CommutePickerPage(
                    client: fixture.api,
                    initialJourney: JourneyMatch(
                      c,
                      c.version.stops.first,
                      c.version.stops.last,
                      100,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open picker'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.byTooltip('Back'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Open picker'), findsOneWidget);
    response.complete(jsonResponse(page([])));
    await settleRequests(tester);
    expect(tester.takeException(), isNull);
    fixture.api.dispose();
  });
  for (final dark in [false, true]) {
    testWidgets('search fits narrow screens with large text, dark=$dark', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(320, 640));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final fixture = Fixture();
      await fixture.signedIn();
      catalogReplies(fixture);
      await tester.pumpWidget(
        MaterialApp(
          theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2)),
            child: child!,
          ),
          home: JourneySearchPage(client: fixture.api),
        ),
      );
      await settleRequests(tester);
      final fromField = find.byKey(const ValueKey('journey-from'));
      final toField = find.byKey(const ValueKey('journey-to'));
      await tester.scrollUntilVisible(
        fromField,
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.enterText(fromField, 'Circle');
      await tester.scrollUntilVisible(
        toField,
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.enterText(toField, 'Madina');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pumpAndSettle();
      await tester.drag(find.byType(ListView).first, const Offset(0, -600));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      fixture.api.dispose();
    });
  }
}
