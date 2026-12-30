import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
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
