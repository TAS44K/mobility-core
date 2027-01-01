/// Flutter controls shared by the two Trotxi apps. Import explicitly so that
/// transport and model consumers do not need to load the Material library.
library mobile_design;

import 'package:flutter/material.dart';

class AppSpacing {
  AppSpacing._();
  static const double space2 = 2;
  static const double space4 = 4;
  static const double space8 = 8;
  static const double space10 = 10;
  static const double space12 = 12;
  static const double space14 = 14;
  static const double space16 = 16;
  static const double space20 = 20;
  static const double space24 = 24;
  static const double space32 = 32;
  static const double space40 = 40;
  static const double space48 = 48;
  static const double space64 = 64;

  static const phoneEdge = space16;
  static const cardGap = space12;
  static const sectionGap = space24;
}

class MobileDesign {
  MobileDesign._();
  static const fontFamily = 'Poppins';
  static const bodySmall = TextStyle(
    fontFamily: fontFamily,
    fontSize: 14,
    fontWeight: FontWeight.w400,
    height: 20 / 14,
  );
  static const action = TextStyle(
    fontFamily: fontFamily,
    fontSize: 16,
    fontWeight: FontWeight.w600,
    height: 20 / 16,
    letterSpacing: 0.1,
  );

  static const double cardRadius = 20;
  static const double buttonRadius = 14;
  static const double fieldRadius = 16;
  static const double commuterTarget = 52;
  // Retain larger controls on mounted driver phones.
  static const double driverTarget = 56;
  static const buttonShape = RoundedRectangleBorder(
    borderRadius: BorderRadius.all(Radius.circular(buttonRadius)),
  );

  static RoundedRectangleBorder cardShape(Color border) =>
      RoundedRectangleBorder(
        borderRadius: const BorderRadius.all(Radius.circular(cardRadius)),
        side: BorderSide(color: border),
      );

  static CardThemeData cardTheme(Color surface, Color border) => CardThemeData(
        color: surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: cardShape(border),
      );

  static ButtonStyle primary({
    required Color fill,
    required Color foreground,
    required Color disabledFill,
    required Color disabledForeground,
    required Size minimum,
  }) =>
      FilledButton.styleFrom(
        backgroundColor: fill,
        foregroundColor: foreground,
        disabledBackgroundColor: disabledFill,
        disabledForegroundColor: disabledForeground,
        textStyle: action,
        minimumSize: minimum,
        elevation: 0,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        shape: buttonShape,
      );

  static ButtonStyle secondary({
    required Color foreground,
    required Color border,
    required Size minimum,
  }) =>
      OutlinedButton.styleFrom(
        foregroundColor: foreground,
        side: BorderSide(color: border),
        textStyle: action,
        minimumSize: minimum,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        shape: buttonShape,
      );
}

/// Use for a loading or failed read with no content. Keep existing data on
/// screen during refresh and leave the retry decision to the user.
class MobileLoadCard extends StatelessWidget {
  const MobileLoadCard.loading({super.key, required this.message})
      : onRetry = null;
  const MobileLoadCard.error(
      {super.key, required this.message, required VoidCallback retry})
      : onRetry = retry;

  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => Semantics(
        liveRegion: true,
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.space16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(message,
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.bodySmall),
                const SizedBox(height: AppSpacing.cardGap),
                if (onRetry == null)
                  const LinearProgressIndicator()
                else
                  OutlinedButton(
                      onPressed: onRetry, child: const Text('Try again')),
              ],
            ),
          ),
        ),
      );
}

/// Keep every destination visible when enlarged labels need a second row.
/// Each row gets its own equal-width tap targets, in the original tab order.
class MobileTabRows extends StatelessWidget {
  const MobileTabRows({
    super.key,
    required this.minTabWidth,
    required this.tabs,
  });

  final double minTabWidth;
  final List<Widget> tabs;

  @override
  Widget build(BuildContext context) {
    Widget row(List<Widget> items) => IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [for (final item in items) Expanded(child: item)],
          ),
        );

    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth >= minTabWidth * tabs.length) return row(tabs);
        final split = (tabs.length + 1) ~/ 2;
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [row(tabs.sublist(0, split)), row(tabs.sublist(split))],
        );
      },
    );
  }
}
