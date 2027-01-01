// The driver design system. These assert the two things that break silently:
// a role missing from one brightness, and a widget reading a colour that does
// not actually change between themes.

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/config/theme/app_theme_controller.dart';

void main() {
  test('shared mobile controls keep a single shape and a safe target', () {
    for (final theme in [AppTheme.lightTheme, AppTheme.darkTheme]) {
      for (final style in [
        theme.filledButtonTheme.style!,
        theme.elevatedButtonTheme.style!,
        theme.outlinedButtonTheme.style!,
      ]) {
        final shape = style.shape!.resolve({})! as RoundedRectangleBorder;
        expect(shape.borderRadius, BorderRadius.circular(14));
        expect(
          style.minimumSize!.resolve({})!.height,
          greaterThanOrEqualTo(56),
        );
        expect(style.textStyle!.resolve({})!.fontWeight, FontWeight.w600);
      }
      final field = theme.inputDecorationTheme.border! as OutlineInputBorder;
      expect(field.borderRadius, BorderRadius.circular(16));
      final card = theme.cardTheme.shape! as RoundedRectangleBorder;
      expect(card.borderRadius, BorderRadius.circular(20));
    }
  });
  group('AppTheme', () {
    testWidgets('every Poppins face is available from the app bundle', (
      tester,
    ) async {
      for (final weight in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
        final bytes = await rootBundle.load('assets/fonts/Poppins-$weight.ttf');
        expect(bytes.lengthInBytes, greaterThan(0));
      }
    });
    test('both themes carry the AppColors extension', () {
      // Without this a `context.driverColors` call site throws a null assertion
      // at runtime rather than failing to compile.
      expect(AppTheme.lightTheme.extension<AppColors>(), AppColors.light);
      expect(AppTheme.darkTheme.extension<AppColors>(), AppColors.dark);
    });

    test('every role differs between light and dark', () {
      // Catches a role that was added to one set and copy-pasted into the other,
      // which reads as "theming works" until that one screen is opened at night.
      final light = AppColors.light;
      final dark = AppColors.dark;
      expect(light.page, isNot(dark.page));
      expect(light.surface, isNot(dark.surface));
      expect(light.textPrimary, isNot(dark.textPrimary));
      expect(light.textSecondary, isNot(dark.textSecondary));
      expect(light.action, isNot(dark.action));
      expect(light.onAction, isNot(dark.onAction));
      expect(light.scanTrack, isNot(dark.scanTrack));
    });

    test('scaffold ground matches the page role in both themes', () {
      expect(AppTheme.lightTheme.scaffoldBackgroundColor, AppColors.light.page);
      expect(AppTheme.darkTheme.scaffoldBackgroundColor, AppColors.dark.page);
    });

    test('all Material text roles use the driver design Poppins family', () {
      for (final theme in [AppTheme.lightTheme, AppTheme.darkTheme]) {
        for (final text in [theme.textTheme, theme.primaryTextTheme]) {
          for (final style in [
            text.displayLarge,
            text.displayMedium,
            text.displaySmall,
            text.headlineLarge,
            text.headlineMedium,
            text.headlineSmall,
            text.titleLarge,
            text.titleMedium,
            text.titleSmall,
            text.bodyLarge,
            text.bodyMedium,
            text.bodySmall,
            text.labelLarge,
            text.labelMedium,
            text.labelSmall,
          ]) {
            expect(style?.fontFamily, 'Poppins');
          }
        }
      }
    });

    test('supporting controls use driver colours and readable typography', () {
      for (final theme in [AppTheme.lightTheme, AppTheme.darkTheme]) {
        final colors = theme.extension<AppColors>()!;
        expect(theme.dialogTheme.backgroundColor, colors.surface);
        expect(theme.dialogTheme.titleTextStyle?.fontFamily, 'Poppins');
        expect(theme.bottomSheetTheme.backgroundColor, colors.surface);
        expect(
          theme.listTileTheme.subtitleTextStyle?.color,
          colors.textSecondary,
        );
        expect(theme.listTileTheme.minTileHeight, AppTheme.minTapTarget);
        expect(theme.progressIndicatorTheme.color, colors.action);
      }
    });

    test('primary buttons clear the driver tap-target floor', () {
      // 56dp, above Material's 48. The driver taps a mounted phone, often with
      // the engine running.
      for (final theme in [AppTheme.lightTheme, AppTheme.darkTheme]) {
        final size = theme.elevatedButtonTheme.style?.minimumSize?.resolve({});
        expect(size?.height, AppTheme.minTapTarget);
      }
    });

    test('lerp resolves to the far end at t = 1', () {
      final mixed = AppColors.light.lerp(AppColors.dark, 1);
      expect(mixed.page, AppColors.dark.page);
      expect(mixed.action, AppColors.dark.action);
    });

    testWidgets('context.driverColors resolves per brightness', (tester) async {
      late AppColors seen;
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: Builder(
            builder: (context) {
              seen = context.driverColors;
              return const SizedBox.shrink();
            },
          ),
        ),
      );
      expect(seen, AppColors.dark);
    });
  });

  group('AppThemeController', () {
    test('appearance shortcut overrides and restores device mode', () {
      final controller = AppThemeController();
      addTearDown(controller.dispose);
      expect(controller.themeMode, ThemeMode.system);

      controller.toggleDeviceAppearance(Brightness.dark);
      expect(controller.themeMode, ThemeMode.light);

      controller.toggleDeviceAppearance(Brightness.dark);
      expect(controller.themeMode, ThemeMode.system);

      controller.toggleDeviceAppearance(Brightness.light);
      expect(controller.themeMode, ThemeMode.dark);
    });

    test('setting the current mode does not notify', () {
      final controller = AppThemeController(initialMode: ThemeMode.dark);
      var notifications = 0;
      controller.addListener(() => notifications++);

      controller.setThemeMode(ThemeMode.dark);
      expect(notifications, 0);

      controller.setThemeMode(ThemeMode.light);
      expect(notifications, 1);
    });
  });

  group('driver palette', () {
    test('light text meets 4.5:1 on every card and field background', () {
      const colors = AppColors.light;
      for (final ink in [colors.textMuted, colors.warning, colors.action]) {
        for (final background in [
          colors.page,
          colors.surface,
          colors.surfaceStrong,
          colors.surfaceSelected,
          colors.field,
        ]) {
          final ratio =
              (background.computeLuminance() + .05) /
              (ink.computeLuminance() + .05);
          expect(
            ratio,
            greaterThanOrEqualTo(4.5),
            reason: '$ink on $background',
          );
        }
      }
    });
    test('actions and primary/secondary text meet normal-text contrast', () {
      for (final colors in [AppColors.light, AppColors.dark]) {
        for (final pair in [
          (colors.action, colors.onAction),
          (colors.page, colors.textPrimary),
          (colors.surface, colors.textSecondary),
        ]) {
          final a = pair.$1.computeLuminance();
          final b = pair.$2.computeLuminance();
          final contrast = a > b
              ? (a + .05) / (b + .05)
              : (b + .05) / (a + .05);
          expect(contrast, greaterThanOrEqualTo(4.5));
        }
      }
    });
    test('primary actions retain the driver muted off-blue palette', () {
      expect(AppColors.light.action, const Color(0xFF436482));
      expect(AppColors.dark.action, const Color(0xFF7A9AB8));
    });

    test('the contrast rule holds: white on the CTA in light, ink in dark', () {
      expect(AppColors.light.onAction, const Color(0xFFFFFFFF));
      expect(AppColors.dark.onAction, const Color(0xFF09131D));
    });

    test('status colours are the four the file defines, kept apart', () {
      expect(AppColors.light.success, const Color(0xFF147A3B));
      expect(AppColors.light.danger, const Color(0xFFB42318));
      expect(AppColors.light.info, const Color(0xFF1769AA));
      expect(AppColors.light.warning, const Color(0xFF99500D));

      expect(AppColors.dark.success, const Color(0xFF4FD37A));
      expect(AppColors.dark.danger, const Color(0xFFFF776B));
      expect(AppColors.dark.info, const Color(0xFF64B5F6));
      expect(AppColors.dark.warning, const Color(0xFFFF9D3D));
    });

    test('grounds match the file', () {
      expect(AppColors.light.page, const Color(0xFFF7F9FB));
      expect(AppColors.dark.page, const Color(0xFF09131D));
    });
  });
}
