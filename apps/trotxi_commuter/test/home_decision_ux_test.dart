import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/pages/home_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/home_overview.dart';
import 'figma_home_test.dart'
    show homeFixture, mountHome, membership, reservation;
import 'replacement_fixture.dart';

void dumpTree(WidgetTester tester) {
  var node = tester.getSemantics(find.byKey(const ValueKey('dock-home')));
  while (node.parent != null) {
    node = node.parent!;
  }
  debugPrint(node.toStringDeep());
}

Map<String, Object?> journey({int days = 0, String direction = 'outbound'}) {
  final day = reservation(days: days)['travelDate'];
  return {
    'tripId': 'run-$direction',
    'travelDate': day,
    'direction': direction,
    'scheduledAt': days == 0 ? '${day}T23:59:59.999Z' : '${day}T06:30:00Z',
  };
}

Map<String, Object?> plan() => {...membership(), 'nextJourney': journey()};

Fixture withReservations(
  List<Map<String, Object?>> rows, {
  Map<String, Object?>? offer,
}) {
  final f = homeFixture();
  addTearDown(f.api.dispose);
  final original = f.reply;
  f.reply = (r) {
    if (r.path == '/v1/me/membership') {
      return jsonResponse({
        'data': {...membership(), 'nextJourney': offer},
      });
    }
    if (r.path == '/v1/me/reservations') {
      return jsonResponse(page(rows));
    }
    for (final row in rows) {
      if (r.path == '/v1/me/reservations/${row['id']}') {
        return jsonResponse({
          'data': {
            'reservation': row,
            'trip': {
              'id': row['tripId'],
              'scheduledAt': row['tripScheduledAt'],
              'status': row['tripStatus'],
              'vehicleLabel': 'Vehicle ${row['id']}',
            },
            'route': null,
            'pickupStop': null,
            'dropoffStop': null,
          },
        });
      }
    }
    return original(r);
  };
  return f;
}

void main() {
  testWidgets('unconfirmed shortcuts explain availability without a dead tap', (
    tester,
  ) async {
    final f = withReservations([], offer: journey(days: 1));
    await mountHome(tester, f, size: const Size(440, 956));
    for (final label in [
      'Pickup info',
      'Call driver',
      'Share trip',
      'Support',
    ]) {
      final data = tester
          .getSemantics(find.bySemanticsLabel(label))
          .getSemanticsData();
      expect(
        data.hasAction(SemanticsAction.tap),
        label == 'Support',
        reason: label,
      );
    }
    expect(find.textContaining('Confirm your ride to'), findsOneWidget);
    expect(find.text('Confirm ride'), findsOneWidget);
    expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
  });
  Map<String, Object?> booked(String id, int days, {String? status}) => {
    ...reservation(id: id, days: days, status: status ?? 'reserved'),
    'tripId': 'run-$id',
    'tripScheduledAt': journey(days: days)['scheduledAt'],
    'tripStatus': 'scheduled',
    'journeyConfirmed': true,
  };

  for (final days in [0, 1]) {
    testWidgets('a trip $days days away is not repeated under Upcoming', (
      t,
    ) async {
      final f = withReservations([booked('only', days, status: 'pending')]);
      await mountHome(t, f, size: const Size(440, 1450));
      expect(find.text('RIDE CONFIRMED'), findsOneWidget);
      expect(find.byType(HomeUpcoming), findsNothing);
      expect(find.byType(HomePlanSummary), findsOneWidget);
      expect(
        f.requests.where((r) => r.path == '/v1/me/reservations/only'),
        hasLength(1),
      );
      await t.pumpWidget(const SizedBox());
    });

    testWidgets('Upcoming opens the trip after the one $days days away', (
      t,
    ) async {
      final f = withReservations([
        booked('later', days + 3),
        booked('second', days + 2),
        booked('first', days),
      ]);
      await mountHome(t, f, size: const Size(440, 1450));
      expect(find.text('Vehicle first'), findsOneWidget);
      final upcoming = find.byType(HomeUpcoming);
      expect(
        find.descendant(
          of: upcoming,
          matching: find.text(
            '${DateTime.parse('${booked('second', days + 2)['travelDate']}').day}',
          ),
        ),
        findsOneWidget,
      );
      expect(
        f.requests.where((r) => r.path == '/v1/me/reservations/second'),
        hasLength(1),
      );
      expect(
        f.requests.where((r) => r.path == '/v1/me/reservations/later'),
        isEmpty,
      );
      await t.pumpWidget(const SizedBox());
    });
  }

  testWidgets('an offer on top leaves the next booked trip under Upcoming', (
    t,
  ) async {
    final f = withReservations([booked('kept', 2)], offer: journey(days: 1));
    await mountHome(t, f, size: const Size(440, 1450));
    expect(find.text('Confirm ride'), findsOneWidget);
    expect(find.byType(HomeUpcoming), findsOneWidget);
    expect(
      f.requests.where((r) => r.path == '/v1/me/reservations/kept'),
      hasLength(1),
    );
    await t.pumpWidget(const SizedBox());
  });

  final confirmNext = find.byKey(const ValueKey('home-confirm-next'));
  Map<String, Object?> commutePlan() => {
    'id': 'commute',
    'routeId': 'route',
    'routeName': 'Current corridor',
    'effectiveFrom': '2020-01-01',
    'effectiveTo': null,
    'legs': [
      for (final (dir, from, to) in [
        ('outbound', 'Legon Barrier', 'Achimota New Station'),
        ('return', 'Achimota New Station', 'Legon Barrier'),
      ])
        {
          'direction': dir,
          'scheduleId': 'schedule-$dir',
          'patternVersionId': 'version-$dir',
          'pickupOccurrenceId': '$dir-from',
          'dropoffOccurrenceId': '$dir-to',
          'localDeparture': '06:30',
          'timeZone': 'Africa/Accra',
          'pickupName': from,
          'dropoffName': to,
        },
    ],
  };

  testWidgets('the next trip can be confirmed while the pass stays on top', (
    t,
  ) async {
    final rows = [booked('today', 0)];
    final offered = journey(days: 3, direction: 'return');
    final f = withReservations(rows);
    final original = f.reply;
    f.reply = (r) {
      if (r.method == 'POST') {
        rows.add({
          ...booked('next', 3),
          'direction': 'return',
          'tripId': offered['tripId'],
        });
        return jsonResponse({
          'data': {'reservation': rows.last, 'pass': null},
        });
      }
      if (r.path == '/v1/me/membership') {
        return jsonResponse({
          'data': {
            ...membership(),
            'commute': commutePlan(),
            'nextJourney': rows.length == 1 ? offered : journey(days: 4),
          },
        });
      }
      return original(r);
    };
    await mountHome(t, f, size: const Size(440, 1450));
    expect(confirmNext, findsOneWidget);
    expect(find.byType(HomeUpcoming), findsNothing);
    Finder inCard(String text) =>
        find.descendant(of: confirmNext, matching: find.text(text));
    expect(inCard('Achimota New Station → Legon Barrier'), findsOneWidget);
    expect(inCard('Coming back · Departs 6:30 AM'), findsOneWidget);
    // Skipping would swap the boarding pass for an Undo message.
    expect(find.text('Not travelling'), findsNothing);
    final pass = find.byTooltip('Show boarding pass');
    expect(t.getTopLeft(pass).dy, lessThan(t.getTopLeft(confirmNext).dy));
    // The plan already names the stops, so nothing else is fetched.
    expect(
      f.requests.where((r) => r.path.startsWith('/v1/me/reservations/')),
      hasLength(1),
    );

    await t.tap(inCard('Confirm ride'));
    await t.pumpAndSettle();
    final posts = f.requests.where((r) => r.method == 'POST');
    expect(bodyOf(posts.single), {
      'decision': 'confirm',
      'tripId': offered['tripId'],
      'travelDate': offered['travelDate'],
      'direction': 'return',
    });
    // The confirmed trip moves to Upcoming, and the one after it waits.
    expect(pass, findsOneWidget);
    expect(find.byType(HomeUpcoming), findsOneWidget);
    expect(confirmNext, findsNothing);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('a trip to confirm comes before a later booked one', (t) async {
    final f = withReservations([
      booked('today', 0),
      booked('later', 4),
    ], offer: journey(days: 2));
    await mountHome(t, f, size: const Size(440, 1450));
    expect(confirmNext, findsOneWidget);
    expect(
      t.getBottomLeft(confirmNext).dy,
      lessThan(t.getTopLeft(find.byType(HomeUpcoming)).dy),
    );
    // Without plan stops the card still says which way and when.
    for (final text in ['Going', 'Departs 6:30 AM']) {
      expect(
        find.descendant(of: confirmNext, matching: find.text(text)),
        findsOneWidget,
      );
    }
    await t.pumpWidget(const SizedBox());
  });

  for (final (label, row) in [
    (
      'an unanswered trip',
      {...booked('today', 0, status: 'pending'), 'journeyConfirmed': false},
    ),
    ('a boarded trip', booked('today', 0, status: 'boarded')),
    ('an active trip', {...booked('today', 0), 'tripStatus': 'active'}),
  ]) {
    testWidgets('$label on top keeps the next decision off Home', (t) async {
      final f = withReservations([row], offer: journey(days: 2));
      await mountHome(t, f, size: const Size(440, 1450));
      expect(confirmNext, findsNothing);
      await t.pumpWidget(const SizedBox());
    });
  }

  for (final scale in [1.0, 2.0]) {
    testWidgets('the trip to confirm fits a small phone at ${scale}x text', (
      t,
    ) async {
      final f = withReservations([booked('today', 0)]);
      final original = f.reply;
      f.reply = (r) => r.path == '/v1/me/membership'
          ? jsonResponse({
              'data': {
                ...membership(),
                'commute': commutePlan(),
                'nextJourney': journey(days: 3),
              },
            })
          : original(r);
      await mountHome(t, f, size: const Size(320, 640), scale: scale);
      final button = find.descendant(
        of: confirmNext,
        matching: find.text('Confirm ride'),
      );
      await t.scrollUntilVisible(
        button,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(t.takeException(), isNull);
      await t.pumpWidget(const SizedBox());
    });
  }

  testWidgets('adjacent trip and plan cards share corners and stay apart', (
    t,
  ) async {
    final f = withReservations([
      {
        ...reservation(days: 1),
        'tripScheduledAt': journey(days: 1)['scheduledAt'],
        'tripStatus': 'scheduled',
        'journeyConfirmed': true,
      },
      {
        ...reservation(id: 'later', days: 2),
        'tripScheduledAt': journey(days: 2)['scheduledAt'],
        'tripStatus': 'scheduled',
      },
    ]);
    await mountHome(t, f, size: const Size(440, 1250));
    final upcoming = find.byType(HomeUpcoming);
    final plan = find.byType(HomePlanSummary);
    // The one small link below lines up with the cards.
    final routes = find.byIcon(Icons.route_outlined);
    expect(t.getTopLeft(routes).dx, t.getTopLeft(plan).dx);
    final link = find.ancestor(
      of: routes,
      matching: find.byWidgetPredicate((w) => w is TextButton),
    );
    expect(t.getSize(link).height, greaterThanOrEqualTo(44));
    expect(find.text('Updates'), findsNothing);
    expect(find.byTooltip('Open notifications'), findsOneWidget);
    expect(t.getTopLeft(plan).dy - t.getBottomLeft(upcoming).dy, 12);
    for (final surface in [upcoming, plan]) {
      final panel = t
          .widgetList<Material>(
            find.descendant(of: surface, matching: find.byType(Material)),
          )
          .firstWhere(
            (m) =>
                m.shape is RoundedRectangleBorder &&
                m.type != MaterialType.button,
          );
      expect(
        (panel.shape! as RoundedRectangleBorder).borderRadius,
        BorderRadius.circular(20),
      );
    }
  });
  for (final status in ['reserved', 'pending']) {
    testWidgets(
      'late scheduled $status keeps the pass above a usable offer for two hours',
      (t) async {
        // An allocated trip can run across midnight. Unallocated intent
        // settles at the service-day boundary, so exercise it during the day.
        final at = status == 'reserved'
            ? DateTime.utc(2026, 11, 28, 23, 15)
            : DateTime.utc(2026, 11, 29, 8);
        var now = at.add(const Duration(minutes: 119));
        final row = {
          ...reservation(status: status),
          'journeyConfirmed': true,
          'tripStatus': 'scheduled',
          'tripScheduledAt': at.toIso8601String(),
          'travelDate': at.toIso8601String().substring(0, 10),
        };
        final offer = {
          ...journey(direction: 'return'),
          'travelDate': '2026-11-29',
          'scheduledAt': '2026-11-29T17:00:00Z',
        };
        final f = withReservations([row], offer: offer);
        await mountHome(t, f, size: const Size(430, 1550), now: () => now);
        final pass = find.byTooltip('Show boarding pass');
        expect(pass, findsOneWidget);
        expect(
          find.text(
            status == 'reserved' ? 'Awaiting departure' : 'Awaiting a bus',
          ),
          findsOneWidget,
        );
        expect(find.textContaining('10 minutes early'), findsNothing);
        expect(find.text('Confirm ride'), findsOneWidget);
        expect(
          t.getTopLeft(pass).dy,
          lessThan(t.getTopLeft(find.text('Confirm ride')).dy),
        );
        await t.tap(find.text('Not travelling'));
        await t.pumpAndSettle();
        expect(find.text('Undo'), findsOneWidget);
        expect(pass, findsOneWidget);
        await t.tap(find.text('Undo'));
        await t.pumpAndSettle();
        expect(find.text('Confirm ride'), findsOneWidget);
        // The cutoff refresh must run even with no new assignment or notification.
        final reads = f.requests.where((r) => r.path == '/v1/me/membership');
        final before = reads.length;
        now = at.add(const Duration(hours: 2));
        await t.pump(const Duration(minutes: 1, seconds: 1));
        await t.pumpAndSettle();
        expect(reads.length, greaterThan(before));
        expect(pass, findsNothing);
        expect(find.text('Confirm ride'), findsOneWidget);
        await t.pumpWidget(const SizedBox());
      },
    );
  }

  for (final status in ['pending', 'declined']) {
    testWidgets('$status expires exactly at departure, with no write', (
      t,
    ) async {
      final at = DateTime.utc(2026, 11, 29, 7);
      var now = at.subtract(const Duration(seconds: 20));
      final f = withReservations(
        [
          {
            ...reservation(status: status),
            'travelDate': '2026-11-29',
            'tripScheduledAt': at.toIso8601String(),
            'tripStatus': 'scheduled',
            'journeyConfirmed': false,
          },
        ],
        offer: {
          ...journey(direction: 'return'),
          'travelDate': '2026-11-29',
          'scheduledAt': '2026-11-29T17:00:00Z',
        },
      );
      await mountHome(t, f, size: const Size(430, 1450), now: () => now);
      final action = find.text(
        status == 'declined' ? "I'm travelling after all" : 'Review ride',
      );
      expect(action, findsOneWidget);
      now = at;
      await t.pump(const Duration(seconds: 21));
      await t.pumpAndSettle();
      expect(action, findsNothing);
      expect(find.text('Confirm ride'), findsOneWidget);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await t.pumpWidget(const SizedBox());
    });
  }

  Fixture overnightBoarding() => withReservations([
    {
      ...reservation(id: 'yesterday', status: 'boarded'),
      'tripId': 'last-night',
      'direction': 'return',
      'travelDate': '2026-11-28',
      'tripScheduledAt': '2026-11-28T23:15:00Z',
      'tripStatus': 'scheduled',
    },
    {
      ...reservation(id: 'today'),
      'tripId': 'this-morning',
      'travelDate': '2026-11-29',
      'tripScheduledAt': '2026-11-29T08:00:00Z',
      'tripStatus': 'scheduled',
    },
  ]);

  testWidgets("yesterday's unstarted boarding cannot hide today's pass", (
    t,
  ) async {
    await mountHome(
      t,
      overnightBoarding(),
      now: () => DateTime.utc(2026, 11, 29, 7),
    );
    expect(find.byTooltip('Show boarding pass'), findsOneWidget);
    expect(find.text('Vehicle today'), findsOneWidget);
    expect(find.text('ON BOARD'), findsNothing);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('overnight boarding hands Home back at the two-hour cutoff', (
    t,
  ) async {
    var now = DateTime.utc(2026, 11, 29, 1, 14, 55);
    await mountHome(t, overnightBoarding(), now: () => now);
    expect(find.text('ON BOARD'), findsOneWidget);
    expect(find.byTooltip('Show boarding pass'), findsNothing);

    now = DateTime.utc(2026, 11, 29, 1, 15);
    await t.pump(const Duration(seconds: 5, milliseconds: 1));
    await t.pumpAndSettle();
    expect(find.byTooltip('Show boarding pass'), findsOneWidget);
    expect(find.text('Vehicle today'), findsOneWidget);
    expect(find.text('ON BOARD'), findsNothing);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets(
    'a boarded scheduled outbound takes priority over a booked return',
    (t) async {
      final f = withReservations([
        {
          ...reservation(id: 'later'),
          'tripId': 'back',
          'direction': 'return',
          'tripScheduledAt': journey()['scheduledAt'],
          'tripStatus': 'scheduled',
        },
        {
          ...reservation(status: 'boarded'),
          'tripScheduledAt': DateTime.now().toUtc().toIso8601String(),
          'tripStatus': 'scheduled',
        },
      ]);
      await mountHome(t, f);
      expect(find.text('ON BOARD'), findsOneWidget);
      expect(find.byTooltip('Show boarding pass'), findsNothing);
      await t.pumpWidget(const SizedBox());
    },
  );

  testWidgets('a cancelled bus keeps confirmed intent while Ops reallocates', (
    t,
  ) async {
    final f = withReservations([
      {
        ...reservation(status: 'pending'),
        'journeyConfirmed': true,
        'tripScheduledAt': journey()['scheduledAt'],
        'tripStatus': 'cancelled',
      },
    ], offer: journey(days: 1));
    await mountHome(t, f);
    expect(find.text('RIDE CONFIRMED'), findsOneWidget);
    expect(find.text('Awaiting a bus'), findsOneWidget);
    expect(find.textContaining('Route departure'), findsNothing);
    expect(find.textContaining('Departs '), findsNothing);
    expect(find.text('Confirm ride'), findsOneWidget);
    expect(find.textContaining('10 minutes early'), findsNothing);
    expect(find.textContaining('Bus details will follow'), findsOneWidget);
    expect(find.textContaining('Vehicle seat'), findsNothing);
    expect(find.text('Trip cancelled'), findsNothing);
    await t.pumpWidget(const SizedBox());
  });

  for (final (days, direction) in [
    (0, 'return'),
    (1, 'outbound'),
    (1, 'return'),
  ]) {
    testWidgets(
      'saved day +$days $direction decline can be reversed alongside another offer',
      (t) async {
        final skipped = journey(days: days, direction: direction);
        final f = homeFixture(empty: true);
        addTearDown(f.api.dispose);
        final original = f.reply;
        var declined = false;
        final row = {
          ...reservation(days: days, status: 'declined'),
          'direction': direction,
          'tripId': skipped['tripId'],
          'tripScheduledAt': skipped['scheduledAt'],
          'tripStatus': 'scheduled',
        };
        f.reply = (r) {
          if (r.method == 'POST') {
            declined = true;
            return jsonResponse({
              'data': {'reservation': row, 'pass': null},
            });
          }
          if (r.path == '/v1/me/membership') {
            return jsonResponse({
              'data': {
                ...membership(),
                'nextJourney': declined ? journey(days: 2) : skipped,
              },
            });
          }
          if (r.path == '/v1/me/reservations') {
            return jsonResponse(page(declined ? [row] : []));
          }
          return original(r);
        };
        await mountHome(t, f, size: const Size(430, 1450));
        await t.tap(find.text('Not travelling'));
        await t.pump(const Duration(seconds: 7));
        await t.pumpAndSettle();
        expect(declined, isTrue);
        expect(find.text('Confirm ride'), findsOneWidget);
        final reverse = find.text("I'm travelling after all");
        expect(reverse, findsOneWidget);
        await t.tap(reverse);
        await t.pumpAndSettle();
        final posts = f.requests.where((r) => r.method == 'POST');
        expect(posts, hasLength(2));
        expect(bodyOf(posts.last), {
          'decision': 'confirm',
          'tripId': skipped['tripId'],
          'travelDate': skipped['travelDate'],
          'direction': direction,
        });
        await t.pumpWidget(const SizedBox());
      },
    );
  }

  for (final active in [true, false]) {
    testWidgets(
      'Home actions have one tappable button per label, plan=$active',
      (t) async {
        final f = homeFixture(empty: !active);
        addTearDown(f.api.dispose);
        await mountHome(t, f, size: const Size(430, 1450));
        if (const bool.fromEnvironment('DUMP_UX')) dumpTree(t);
        for (final label
            in active
                ? ['Pickup info', 'Call driver', 'Share trip', 'Support']
                : ['Find my commute']) {
          final node = t.getSemantics(find.bySemanticsLabel(label));
          expect(node.flagsCollection.isButton, isTrue, reason: label);
          expect(
            node.getSemanticsData().hasAction(SemanticsAction.tap),
            isTrue,
          );
        }
        if (!active) {
          expect(find.text('Not travelling'), findsNothing);
          expect(find.text('Confirm ride'), findsNothing);
          expect(find.text('Call driver'), findsNothing);
        }
        await t.pumpWidget(const SizedBox());
      },
    );
  }
  testWidgets('Undo survives a membership refetch inside the undo window', (
    t,
  ) async {
    // The decline timer keeps running whatever else refetches. While the plan
    // gate sat above the pending-decline card, a membership response in flight
    // rebuilt Home into a different card and took Undo with it, leaving the
    // rider no way to stop a decline that still committed.
    final f = homeFixture(empty: true);
    addTearDown(f.api.dispose);
    final reply = f.reply;
    var membershipFails = false;
    f.reply = (r) => r.path == '/v1/me/membership'
        ? (membershipFails
              ? jsonResponse({'error': 'upstream'}, 500)
              : jsonResponse({'data': plan()}))
        : reply(r);
    await mountHome(t, f);

    await t.tap(find.text('Not travelling'));
    await t.pumpAndSettle();
    expect(find.text('Undo'), findsOneWidget);

    // A refetch that FAILS mid-window. Riverpod keeps the previous value while
    // merely refreshing, so only an error empties asData and trips the plan
    // gate. A pull-to-refresh on a flaky connection does exactly this.
    membershipFails = true;
    ProviderScope.containerOf(
      t.element(find.byType(HomePage)),
    ).invalidate(homeMembershipProvider(f.api));
    await t.pumpAndSettle();

    expect(
      find.text('Undo'),
      findsOneWidget,
      reason: 'Undo must outlive a membership refetch inside the window',
    );
    await t.tap(find.text('Undo'));
    await t.pump(const Duration(seconds: 8));
    await t.pumpAndSettle();
    expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
  });

  testWidgets('Undo returns to undecided without writing a confirmation', (
    t,
  ) async {
    final f = homeFixture(empty: true);
    addTearDown(f.api.dispose);
    final reply = f.reply;
    f.reply = (r) => r.path == '/v1/me/membership'
        ? jsonResponse({'data': plan()})
        : reply(r);
    await mountHome(t, f);
    if (const bool.fromEnvironment('DUMP_UX')) dumpTree(t);
    for (final label in ['Confirm ride', 'Not travelling']) {
      expect(
        t.getSemantics(find.bySemanticsLabel(label)).flagsCollection.isButton,
        isTrue,
      );
    }
    await t.tap(find.text('Not travelling'));
    await t.pumpAndSettle();
    await t.tap(find.text('Undo'));
    await t.pump(const Duration(seconds: 8));
    expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
    expect(find.text('Confirm ride'), findsOneWidget);
    await t.tap(find.text('Not travelling'));
    await t.pumpAndSettle();
    await t.pump(const Duration(seconds: 8));
    await t.pumpAndSettle();
    final write = f.requests.singleWhere((r) => r.method == 'POST');
    expect(bodyOf(write)['decision'], 'decline');
    expect(bodyOf(write)['tripId'], 'run-outbound');
    expect(
      bodyOf(write)['travelDate'],
      DateTime.now().toUtc().toIso8601String().substring(0, 10),
    );
    await t.pumpWidget(const SizedBox());
  });

  for (final (days, direction, label) in [
    (0, 'return', 'Coming back today'),
    (1, 'outbound', 'Going tomorrow · 6:30 AM'),
  ]) {
    testWidgets(
      'Home confirms the displayed $label without needing a vehicle',
      (t) async {
        final f = homeFixture(empty: true);
        addTearDown(f.api.dispose);
        final original = f.reply;
        final target = journey(days: days, direction: direction);
        var booked = false;
        var allocated = false;
        Map<String, Object?> row() => {
          ...reservation(
            days: days,
            status: allocated ? 'reserved' : 'pending',
          ),
          'direction': direction,
          'tripScheduledAt': target['scheduledAt'],
          'tripStatus': 'scheduled',
          'journeyConfirmed': true,
          'tripId': allocated ? 'ops-bus' : target['tripId'],
        };
        f.reply = (r) {
          if (r.method == 'POST') {
            booked = true;
            return jsonResponse({
              'data': {'reservation': row(), 'pass': null},
            });
          }
          if (r.path == '/v1/me/membership') {
            return jsonResponse({
              'data': {
                ...membership(),
                'nextJourney': booked ? null : target,
                'commute': {
                  'id': 'commute',
                  'routeId': 'route',
                  'routeName': 'Corridor',
                  'effectiveFrom': reservation()['travelDate'],
                  'effectiveTo': reservation(days: 1)['travelDate'],
                  'legs': [
                    {
                      'direction': direction,
                      'scheduleId': 'schedule',
                      'patternVersionId': 'version',
                      'pickupOccurrenceId': 'a',
                      'dropoffOccurrenceId': 'b',
                      'localDeparture': '17:00',
                      'timeZone': 'Africa/Accra',
                      'pickupName': 'Circle',
                      'dropoffName': 'Okponglo',
                    },
                  ],
                },
              },
            });
          }
          if (r.path == '/v1/me/reservations') {
            return jsonResponse(
              page([
                {
                  ...reservation(id: 'old'),
                  'tripStatus': 'completed',
                  'tripScheduledAt': "${reservation()['travelDate']}T00:00:00Z",
                },
                if (booked) row(),
              ]),
            );
          }
          if (r.path == '/v1/me/reservations/seat') {
            return jsonResponse({
              'data': {
                'reservation': row(),
                'route': null,
                'pickupStop': null,
                'dropoffStop': null,
                'trip': {
                  'id': row()['tripId'],
                  'scheduledAt': target['scheduledAt'],
                  'status': 'scheduled',
                  'vehicleLabel': 'Hiace',
                  'vehiclePlate': allocated ? 'GT 1111' : 'WRONG BUS',
                },
              },
            });
          }
          return original(r);
        };
        await mountHome(t, f);
        expect(find.textContaining(label), findsOneWidget);
        expect(find.text('No trip to show yet'), findsNothing);
        expect(
          find.text('Circle to Okponglo'),
          days == 0 ? findsOneWidget : findsNothing,
        );
        await t.tap(find.text('Confirm ride'));
        await t.pumpAndSettle();
        expect(bodyOf(f.requests.singleWhere((r) => r.method == 'POST')), {
          'decision': 'confirm',
          'tripId': target['tripId'],
          'travelDate': target['travelDate'],
          'direction': direction,
        });
        expect(find.textContaining('Bus details will follow'), findsOneWidget);
        expect(find.textContaining('WRONG BUS'), findsNothing);
        expect(find.byTooltip('Show boarding pass'), findsOneWidget);
        allocated = true;
        if (days == 0) {
          // A foreground ride notice prompts a new server read.
          f.api.membershipRevision.value++;
        } else {
          t.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
          t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
        }
        await t.pumpAndSettle();
        expect(find.textContaining('GT 1111'), findsOneWidget);
        expect(find.textContaining('Bus details will follow'), findsNothing);
        await t.pumpWidget(const SizedBox());
      },
    );
  }

  testWidgets(
    'Home refreshes after a stale request without booking a replacement',
    (t) async {
      final f = homeFixture(empty: true);
      addTearDown(f.api.dispose);
      final original = f.reply;
      var expired = false;
      f.reply = (r) {
        if (r.method == 'POST') {
          expired = true;
          return jsonResponse({
            'error': {
              'code': 'departure_unavailable',
              'message': 'A funded upcoming departure is required.',
            },
          }, 409);
        }
        if (r.path == '/v1/me/membership') {
          return jsonResponse({
            'data': {
              ...membership(),
              'nextJourney': expired ? null : journey(),
            },
          });
        }
        return original(r);
      };
      await mountHome(t, f);
      await t.tap(find.text('Confirm ride'));
      await t.pumpAndSettle();
      expect(find.textContaining('funded'), findsNothing);
      expect(find.textContaining('Checking your next journey'), findsOneWidget);
      expect(find.text('No upcoming departures'), findsOneWidget);
      expect(find.text('Confirm ride'), findsNothing);
      expect(f.requests.where((r) => r.method == 'POST'), hasLength(1));
      await t.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'an earlier return takes priority over a later reservation, then advances at departure',
    (t) async {
      final f = homeFixture(empty: true);
      addTearDown(f.api.dispose);
      final original = f.reply;
      final deadline = DateTime.now().toUtc().add(const Duration(minutes: 2));
      var after = false;
      f.reply = (r) {
        if (r.path == '/v1/me/membership') {
          return jsonResponse({
            'data': {
              ...membership(),
              'nextJourney': after
                  ? null
                  : {
                      ...journey(direction: 'return'),
                      'travelDate': deadline.toIso8601String().substring(0, 10),
                      'scheduledAt': deadline.toIso8601String(),
                    },
            },
          });
        }
        if (r.path == '/v1/me/reservations') {
          return jsonResponse(
            page([
              {
                ...reservation(days: 1),
                'tripScheduledAt': journey(days: 1)['scheduledAt'],
                'tripStatus': 'scheduled',
              },
            ]),
          );
        }
        if (r.path == '/v1/me/reservations/seat') {
          return jsonResponse({
            'data': {
              'reservation': reservation(days: 1),
              'trip': {
                'id': 'trip',
                'scheduledAt': journey(days: 1)['scheduledAt'],
                'status': 'scheduled',
              },
              'route': null,
              'pickupStop': null,
              'dropoffStop': null,
            },
          });
        }
        return original(r);
      };
      await mountHome(t, f);
      expect(find.text('Confirm ride'), findsOneWidget);
      expect(
        find.textContaining('Your journey is confirmed for tomorrow'),
        findsNothing,
      );
      after = true;
      await t.pump(const Duration(minutes: 2, seconds: 1));
      await t.pumpAndSettle();
      expect(find.text('Confirm ride'), findsNothing);
      expect(find.byTooltip('Show boarding pass'), findsOneWidget);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await t.pumpWidget(const SizedBox());
    },
  );
}
