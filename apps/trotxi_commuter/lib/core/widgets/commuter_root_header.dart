import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/figma_commuter_icon.dart';

/// The header shared by the four persistent commuter destinations.
///
/// Figma keeps notifications and appearance in the same position on every
/// root screen. Pushed screens continue to use a conventional back app bar.
class CommuterRootHeader extends StatelessWidget {
  const CommuterRootHeader({
    super.key,
    required this.title,
    required this.subtitle,
    required this.onNotifications,
  });

  final String title;
  final String subtitle;
  final VoidCallback onNotifications;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: AppTypography.heading2.copyWith(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  color: colors.textPrimary,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                style: AppTypography.caption.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: 8),
        ...commuterHeaderActions(context, onNotifications: onNotifications),
      ],
    );
  }
}

class CommuterHeaderAction extends StatelessWidget {
  const CommuterHeaderAction({
    super.key,
    required this.tooltip,
    required this.onPressed,
    required this.child,
  });

  final String tooltip;
  final VoidCallback onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) => Material(
    color: context.appColors.surfaceElevated,
    shape: CircleBorder(
      side: BorderSide(color: context.appColors.borderSubtle),
    ),
    child: IconButton(
      tooltip: tooltip,
      onPressed: onPressed,
      constraints: const BoxConstraints.tightFor(width: 44, height: 44),
      padding: const EdgeInsets.all(10),
      icon: child,
    ),
  );
}

/// Shares signed-in navigation with detail screens, including screens opened
/// from the dashboard search or a different tab.
class CommuterShellScope extends InheritedWidget {
  const CommuterShellScope({
    super.key,
    required this.onInbox,
    required this.onHome,
    required this.visible,
    required super.child,
  });
  final VoidCallback onInbox;
  final VoidCallback onHome;
  final bool visible;

  static CommuterShellScope? of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<CommuterShellScope>();

  @override
  bool updateShouldNotify(CommuterShellScope oldWidget) =>
      visible != oldWidget.visible ||
      onInbox != oldWidget.onInbox ||
      onHome != oldWidget.onHome;
}

List<Widget> commuterHeaderActions(
  BuildContext context, {
  VoidCallback? onNotifications,
}) {
  final colors = context.appColors;
  final themeController = AppThemeControllerScope.maybeOf(context);
  final deviceBrightness = MediaQuery.platformBrightnessOf(context);
  final followsDevice = themeController?.themeMode == ThemeMode.system;
  final isDark = deviceBrightness == Brightness.dark;
  return [
    if (onNotifications != null)
      CommuterHeaderAction(
        tooltip: 'Open notifications',
        onPressed: onNotifications,
        child: Icon(
          Icons.notifications_none_rounded,
          size: 22,
          color: colors.iconDefault,
        ),
      ),
    if (themeController != null) ...[
      const SizedBox(width: 8),
      CommuterHeaderAction(
        tooltip: followsDevice
            ? (isDark ? 'Switch to light mode' : 'Switch to dark mode')
            : 'Use device appearance',
        onPressed: () =>
            themeController.toggleDeviceAppearance(deviceBrightness),
        child: followsDevice
            ? FigmaCommuterIcon(isDark ? CommuterIcon.sun : CommuterIcon.moon)
            : Icon(Icons.brightness_auto_outlined, color: colors.iconDefault),
      ),
    ],
  ];
}

class CommuterDetailBar extends StatelessWidget implements PreferredSizeWidget {
  const CommuterDetailBar({
    super.key,
    required this.title,
    this.actions = const [],
    this.showInbox = true,
  });
  final Widget title;
  final List<Widget> actions;
  final bool showInbox;
  @override
  Size get preferredSize => const Size.fromHeight(kToolbarHeight);

  @override
  Widget build(BuildContext context) {
    final shell = CommuterShellScope.of(context);
    return AppBar(
      centerTitle: false,
      title: DefaultTextStyle.merge(
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        child: title,
      ),
      actions: [
        ...actions,
        ...commuterHeaderActions(
          context,
          onNotifications: showInbox ? shell?.onInbox : null,
        ),
        const SizedBox(width: 8),
      ],
    );
  }
}
