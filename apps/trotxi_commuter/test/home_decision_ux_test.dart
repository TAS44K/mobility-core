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

void main() {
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
          expect(find.text('Request seat'), findsNothing);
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
    for (final label in ['Request seat', 'Not travelling']) {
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
    expect(find.text('Request seat'), findsOneWidget);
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
    (0, 'return', 'Return today'),
    (1, 'outbound', 'Outbound tomorrow · 6:30 AM'),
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
                  'tripStatus': 'scheduled',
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
        await t.tap(find.text('Request seat'));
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
      await t.tap(find.text('Request seat'));
      await t.pumpAndSettle();
      expect(find.textContaining('funded'), findsNothing);
      expect(find.textContaining('Checking your next journey'), findsOneWidget);
      expect(find.text('No upcoming departures'), findsOneWidget);
      expect(find.text('Request seat'), findsNothing);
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
      expect(find.text('Request seat'), findsOneWidget);
      expect(
        find.textContaining('Your journey is confirmed for tomorrow'),
        findsNothing,
      );
      after = true;
      await t.pump(const Duration(minutes: 2, seconds: 1));
      await t.pumpAndSettle();
      expect(find.text('Request seat'), findsNothing);
      expect(find.byTooltip('Show boarding pass'), findsOneWidget);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await t.pumpWidget(const SizedBox());
    },
  );
}
