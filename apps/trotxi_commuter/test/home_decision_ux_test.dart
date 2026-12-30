import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/pages/home_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/home_overview.dart';
import 'figma_home_test.dart' show homeFixture, mountHome, membership;
import 'replacement_fixture.dart';

void dumpTree(WidgetTester tester) {
  var node = tester.getSemantics(find.byKey(const ValueKey('dock-home')));
  while (node.parent != null) {
    node = node.parent!;
  }
  debugPrint(node.toStringDeep());
}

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
              : jsonResponse({'data': membership()}))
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
        ? jsonResponse({'data': membership()})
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
    expect(
      bodyOf(write)['travelDate'],
      DateTime.now().toUtc().toIso8601String().substring(0, 10),
    );
    await t.pumpWidget(const SizedBox());
  });
}
