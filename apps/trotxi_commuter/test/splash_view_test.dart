import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Onboarding/widgets/splash_view.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/onboard_page.dart';
import 'replacement_fixture.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';

void main() {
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
    testWidgets('welcome van enters once, reduced motion=$reducedMotion', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: MediaQuery(
            data: MediaQueryData(disableAnimations: reducedMotion),
            child: const SplashView(welcome: true),
          ),
        ),
      );
      final van = find.byKey(const ValueKey('splash-vehicle-light'));
      final initial = tester.getTopLeft(van);
      expect(find.byType(LinearProgressIndicator), findsNothing);
      await tester.pump(const Duration(milliseconds: 500));
      final middle = tester.getTopLeft(van);
      await tester.pump(const Duration(milliseconds: 600));
      final end = tester.getTopLeft(van);
      if (reducedMotion) {
        expect(middle, initial);
        expect(end, initial);
      } else {
        expect(middle.dx, greaterThan(initial.dx));
        expect(end.dx, greaterThan(middle.dx));
      }
      await tester.pump(const Duration(seconds: 3));
      expect(tester.getTopLeft(van), end);
      expect(tester.takeException(), isNull);
    });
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
