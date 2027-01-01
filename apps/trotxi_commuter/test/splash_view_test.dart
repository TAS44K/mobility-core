import 'dart:ui' as ui;
import 'package:flutter/services.dart';
import 'package:trotxi_commuter/core/config/theme/app_vectors.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Onboarding/widgets/splash_view.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/onboard_page.dart';
import 'replacement_fixture.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';

void main() {
  testWidgets('seven launch images decode at full size within 5 MB', (
    tester,
  ) async {
    const sizes = {
      Appvectors.splashImage: (863, 1822),
      Appvectors.splashImagedarktheme: (869, 1810),
      Appvectors.splashTabletPortraitLight: (1047, 1501),
      Appvectors.splashTabletPortraitDark: (1048, 1501),
      Appvectors.splashTabletLandscapeLight: (1448, 1086),
      Appvectors.splashTabletLandscapeDark: (1448, 1086),
      Appvectors.lightvan: (1774, 887),
    };
    final total = await tester.runAsync(() async {
      var bytes = 0;
      for (final entry in sizes.entries) {
        final data = await rootBundle.load(entry.key);
        bytes += data.lengthInBytes;
        final codec = await ui.instantiateImageCodec(
          Uint8List.sublistView(data),
        );
        try {
          final frame = await codec.getNextFrame();
          final actual = (frame.image.width, frame.image.height);
          frame.image.dispose();
          expect(actual, entry.value, reason: entry.key);
        } finally {
          codec.dispose();
        }
      }
      return bytes;
    });
    expect(total, lessThan(5000000));
  });

  Widget app({required ThemeMode themeMode}) => MaterialApp(
    theme: AppTheme.lightTheme,
    darkTheme: AppTheme.darkTheme,
    themeMode: themeMode,
    home: const SplashView(),
  );

  testWidgets('phone landscape keeps loading status in the first viewport', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(844, 390);
    addTearDown(tester.view.reset);

    await tester.pumpWidget(app(themeMode: ThemeMode.light));
    await tester.pump();

    expect(
      find.byKey(const ValueKey('splash-layout-phone-landscape')),
      findsOneWidget,
    );
    final subtitle = tester.widget<Text>(
      find.text('Your smart commuter platform.'),
    );
    expect(subtitle.style!.fontSize, greaterThanOrEqualTo(12));
    final progress = find.byType(LinearProgressIndicator);
    expect(progress, findsOneWidget);
    expect(tester.getBottomRight(progress).dy, lessThanOrEqualTo(390));
    expect(tester.takeException(), isNull);
  });

  testWidgets('theme logos use fits that normalize their visible artwork', (
    tester,
  ) async {
    await tester.pumpWidget(app(themeMode: ThemeMode.light));
    final lightLogo = tester.widget<Image>(
      find.byKey(const ValueKey('splash-logo-light')),
    );
    expect(lightLogo.fit, BoxFit.cover);

    await tester.pumpWidget(app(themeMode: ThemeMode.dark));
    await tester.pump(const Duration(seconds: 1));
    final darkLogo = tester.widget<Image>(
      find.byKey(const ValueKey('splash-logo-dark')),
    );
    expect(darkLogo.fit, BoxFit.contain);
  });
  for (final reducedMotion in [false, true]) {
    testWidgets(
      'welcome van drives in and parks, reduced motion=$reducedMotion',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.lightTheme,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(disableAnimations: reducedMotion),
              child: child!,
            ),
            home: const SplashView(welcome: true),
          ),
        );
        final van = find.byKey(const ValueKey('splash-vehicle-light'));
        final initial = tester.getTopLeft(van);
        expect(find.byType(LinearProgressIndicator), findsNothing);
        await tester.pump(const Duration(milliseconds: 1200));
        final middle = tester.getTopLeft(van);
        await tester.pump(const Duration(milliseconds: 2400));
        final end = tester.getTopLeft(van);
        if (reducedMotion) {
          expect(middle, initial);
          expect(end, initial);
        } else {
          expect(middle.dx, greaterThan(initial.dx));
          expect(end.dx, greaterThan(middle.dx));
          expect(end.dx - initial.dx, greaterThan(100));
        }
        await tester.pump(const Duration(seconds: 3));
        expect(tester.getTopLeft(van), end);
        expect(tester.binding.transientCallbackCount, 0);
        expect(tester.takeException(), isNull);
      },
    );
  }
  for (final landscape in [false, true]) {
    testWidgets(
      'welcome keeps tablet artwork with pinned actions, landscape=$landscape',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = landscape
            ? const Size(1024, 768)
            : const Size(768, 1024);
        addTearDown(tester.view.reset);
        final f = Fixture();
        addTearDown(f.api.dispose);
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.lightTheme,
            home: OnBoardPage(client: f.api),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(
            ValueKey(
              landscape
                  ? 'splash-layout-tabletLandscape-landscape'
                  : 'splash-layout-tabletPortrait-portrait',
            ),
          ),
          findsOneWidget,
        );
        final screenHeight = landscape ? 768 : 1024;
        expect(
          tester
              .getBottomRight(
                find.widgetWithText(FilledButton, 'Create account'),
              )
              .dy,
          lessThan(screenHeight),
        );
        expect(
          tester
              .getBottomRight(find.widgetWithText(OutlinedButton, 'Sign in'))
              .dy,
          lessThan(screenHeight),
        );
        expect(tester.takeException(), isNull);
        expect(f.requests, isEmpty);
      },
    );
  }
}
