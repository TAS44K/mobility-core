import 'package:trotxi_client/mobile_design.dart';
import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';

/// Shared controls for the approved commuter design, including sheets and dialogs.
class AppTheme {
  AppTheme._();
  static ThemeData get lightTheme => _build(Brightness.light);
  static ThemeData get darkTheme => _build(Brightness.dark);

  static ThemeData _build(Brightness brightness) {
    final colors = brightness == Brightness.dark
        ? AppSemanticColors.dark
        : AppSemanticColors.light;
    final type = ThemeData(brightness: brightness).textTheme
        .apply(fontFamily: AppTypography.fontFamily)
        .merge(AppTypography.textTheme)
        .apply(bodyColor: colors.textPrimary, displayColor: colors.textPrimary);
    const minimum = Size(48, MobileDesign.commuterTarget);
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(MobileDesign.fieldRadius),
      borderSide: BorderSide(color: colors.borderSubtle),
    );
    final button = MobileDesign.primary(
      fill: colors.actionPrimaryDefault,
      foreground: colors.actionOnPrimary,
      disabledFill: colors.actionPrimaryDisabled,
      disabledForeground: colors.actionOnDisabled,
      minimum: minimum,
    );
    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme:
          ColorScheme.fromSeed(
            seedColor: AppPrimitiveColors.homeGreen,
            brightness: brightness,
          ).copyWith(
            primary: colors.actionPrimaryDefault,
            onPrimary: colors.actionOnPrimary,
            primaryContainer: colors.backgroundSubtle,
            onPrimaryContainer: colors.textPrimary,
            surface: colors.surfaceDefault,
            onSurface: colors.textPrimary,
            onSurfaceVariant: colors.textSecondary,
            outline: colors.borderDefault,
            outlineVariant: colors.borderSubtle,
            error: colors.error,
          ),
      scaffoldBackgroundColor: colors.backgroundDefault,
      extensions: [colors],
      fontFamily: AppTypography.fontFamily,
      textTheme: type,
      primaryTextTheme: type,
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: CupertinoPageTransitionsBuilder(),
          TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
        },
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: colors.backgroundDefault,
        foregroundColor: colors.textPrimary,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleSpacing: 16,
        toolbarHeight: 56,
        titleTextStyle: AppTypography.label.copyWith(
          fontSize: 17,
          fontWeight: FontWeight.w600,
          color: colors.textPrimary,
        ),
      ),
      cardTheme: MobileDesign.cardTheme(
        colors.surfaceElevated,
        colors.borderSubtle,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: colors.surfaceElevated,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
        border: border,
        enabledBorder: border,
        focusedBorder: border.copyWith(
          borderSide: BorderSide(color: colors.actionPrimaryDefault, width: 2),
        ),
        errorBorder: border.copyWith(
          borderSide: BorderSide(color: colors.error),
        ),
        focusedErrorBorder: border.copyWith(
          borderSide: BorderSide(color: colors.error, width: 2),
        ),
        hintStyle: AppTypography.bodySmall.copyWith(color: colors.textTertiary),
        labelStyle: AppTypography.bodySmall.copyWith(
          color: colors.textSecondary,
        ),
        errorMaxLines: 3,
      ),
      filledButtonTheme: FilledButtonThemeData(style: button),
      elevatedButtonTheme: ElevatedButtonThemeData(style: button),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: MobileDesign.secondary(
          foreground: colors.textPrimary,
          border: colors.borderSubtle,
          minimum: minimum,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: colors.actionSecondary,
          minimumSize: const Size(44, 44),
          textStyle: AppTypography.buttonAction,
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: colors.surfaceElevated,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        titleTextStyle: AppTypography.title.copyWith(color: colors.textPrimary),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: colors.surfaceElevated,
        modalBackgroundColor: colors.surfaceElevated,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
      ),
      listTileTheme: ListTileThemeData(
        textColor: colors.textPrimary,
        iconColor: colors.iconDefault,
        titleTextStyle: AppTypography.body.copyWith(color: colors.textPrimary),
        subtitleTextStyle: AppTypography.bodySmall.copyWith(
          color: colors.textSecondary,
        ),
        contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 4),
      ),
      dividerTheme: DividerThemeData(color: colors.borderSubtle, thickness: 1),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: colors.textPrimary,
        contentTextStyle: AppTypography.bodySmall.copyWith(
          color: colors.backgroundDefault,
        ),
        shape: MobileDesign.buttonShape,
      ),
    );
  }
}
