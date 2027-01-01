import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_map/trotxi_map.dart';

void main() {
  for (final brightness in Brightness.values) {
    testWidgets('map credit stays readable on a narrow map in $brightness', (
      tester,
    ) async {
      const credit = '© OpenStreetMap contributors';
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(brightness: brightness),
          home: const Center(
            child: MediaQuery(
              data: MediaQueryData(textScaler: TextScaler.linear(2)),
              child: SizedBox(width: 220, child: MapAttribution(text: credit)),
            ),
          ),
        ),
      );
      final text = tester.widget<Text>(find.text(credit));
      expect(text.style!.fontSize, greaterThanOrEqualTo(12));
      expect(
        text.style!.color,
        brightness == Brightness.light ? Colors.black : Colors.white,
      );
      expect(tester.getSize(find.text(credit)).height, greaterThan(32));
    });
  }
}
