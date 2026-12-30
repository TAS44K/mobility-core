import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'figma_home_test.dart' show homeFixture, mountHome;

void main() {
  testWidgets('Home has single tab names and spoken phrases', (t) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    await mountHome(t, f, size: const Size(430, 1450));
    if (const bool.fromEnvironment('DUMP_UX')) {
      var root = t.getSemantics(find.byKey(const ValueKey('dock-home')));
      while (root.parent != null) {
        root = root.parent!;
      }
      debugPrint(root.toStringDeep());
    }
    for (final label in ['Home', 'Trips', 'Wallet', 'Profile']) {
      final node = t.getSemantics(find.bySemanticsLabel(label));
      expect(node.flagsCollection.isButton, isTrue);
      expect(node.getSemanticsData().tooltip, isEmpty);
    }
    expect(
      find.bySemanticsLabel(RegExp(r'Kofi\. Your journey')),
      findsOneWidget,
    );
    expect(
      find.bySemanticsLabel(
        'Commute plan active. 12 rides remaining. View plan',
      ),
      findsOneWidget,
    );
    await t.pumpWidget(const SizedBox());
  });
}
