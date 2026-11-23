import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:maplibre_gl/maplibre_gl.dart' as native;
import 'package:trotxi_driver/data/bundled_basemap.dart';
import 'package:trotxi_map/trotxi_map.dart';

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  binding.reportData = {'platform': defaultTargetPlatform.name};
  for (final brightness in [Brightness.light, Brightness.dark]) {
    testWidgets('bundled ${brightness.name} roads and labels render locally', (
      tester,
    ) async {
      // The plugin exposes connectivity override on Android only. Both
      // platforms use exclusively local resources; Android also forces its
      // native network file source offline for the entire render test.
      if (defaultTargetPlatform == TargetPlatform.android) {
        await native.setOffline(true);
        addTearDown(() => native.setOffline(false));
      }
      final bundle = await BundledBasemap.prepare();
      final ready = Completer<MapLibreMapController>();
      final idle = Completer<void>();
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(brightness: brightness),
          themeAnimationDuration: Duration.zero,
          home: Scaffold(
            appBar: AppBar(title: const Text('Bundled Greater Accra map')),
            body: TrotxiMapView(
              key: ValueKey(brightness),
              style: bundle.style,
              initialCenter: const LatLng(5.67, -.165),
              initialZoom: 13,
              onMapReady: ready.complete,
              onMapIdle: () {
                if (!idle.isCompleted) idle.complete();
              },
            ),
          ),
        ),
      );
      await tester.pump();
      final controller = await tester.runAsync(
        () => ready.future.timeout(const Duration(seconds: 30)),
      );
      await tester.runAsync(
        () => idle.future.timeout(const Duration(seconds: 30)),
      );
      expect(
        tester
            .widget<native.MapLibreMap>(find.byType(native.MapLibreMap))
            .styleString,
        bundle.style.urlFor(brightness),
        reason:
            'The native view must use the requested theme, not an in-flight theme animation',
      );
      final size = tester.getSize(find.byType(TrotxiMapView));
      final rectangle = Rect.fromLTWH(0, 0, size.width, size.height);
      final roads = await tester.runAsync(
        () => controller!.queryRenderedFeaturesInRect(rectangle, [
          'road-minor',
          'road-secondary',
          'road-primary',
        ], null),
      );
      final labels = await tester.runAsync(
        () => controller!.queryRenderedFeaturesInRect(rectangle, [
          'road-label',
          'place-suburb',
          'place-town',
          'place-city',
        ], null),
      );
      expect(
        roads,
        isNotEmpty,
        reason: 'Actual vector roads must render, not only a background',
      );
      expect(
        labels,
        isNotEmpty,
        reason: 'Bundled glyphs must render readable map labels',
      );
      expect(find.text(bundle.style.attribution), findsOneWidget);
      // The plugin's separate snapshotter cannot replay an inline style.
      // Capture the displayed view after verifying actual rendered features.
      if (defaultTargetPlatform == TargetPlatform.android) {
        await tester.runAsync(binding.convertFlutterSurfaceToImage);
        await tester.pump();
      }
      final image = await tester.runAsync(
        () => binding
            .takeScreenshot(brightness.name)
            .timeout(const Duration(seconds: 10)),
      );
      expect(image, isNotEmpty);
      binding.reportData![brightness.name] = {
        'roads': roads!.length,
        'labels': labels!.length,
        'snapshot': base64Encode(image!),
      };
      binding.reportData!.remove('screenshots');
    });
  }
}
