import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';
import 'package:trotxi_driver/core/state/driver_notifications.dart';
import 'package:trotxi_driver/Presentations/Notifications/pages/notifications_page.dart';

/// The persistent identity bar (every phone frame in the file carries it).
///
/// Not an AppBar. It sits above the screen title rather than replacing it, and
/// it answers a question a driver asks all shift without meaning to: which
/// account is this handset signed in as, and which vehicle. On a phone passed
/// between drivers that is the difference between boarding riders as yourself
/// and boarding them as the last person who held it.
class DriverHeader extends StatelessWidget {
  const DriverHeader({super.key, this.vehicleRegistration, this.photoUrl});

  final String? photoUrl;

  /// Shown beside the role when a run has told us which vehicle this is.
  final String? vehicleRegistration;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final theme = context.watch<AppThemeController>();
    final name =
        context.watch<SessionController>().session?.fullName ?? 'Driver';
    final deviceBrightness = MediaQuery.platformBrightnessOf(context);
    final followsDevice = theme.themeMode == ThemeMode.system;
    final isDark = deviceBrightness == Brightness.dark;
    final alerts = context.watch<DriverNotifications?>();

    return Container(
      margin: const EdgeInsets.fromLTRB(
        AppSpacing.space16,
        AppSpacing.space8,
        AppSpacing.space16,
        AppSpacing.space12,
      ),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.space12,
        vertical: AppSpacing.space12,
      ),
      decoration: BoxDecoration(
        color: colors.page,
        borderRadius: AppRadii.circular(AppRadii.lg),
        border: Border.all(color: colors.border),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  name,
                  style: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
                Text(
                  // The registration only appears once a run has named a
                  // vehicle. Showing a placeholder would be inventing a plate.
                  vehicleRegistration == null
                      ? 'Driver'
                      : '$vehicleRegistration · Driver',
                  style: AppTypography.bodySmall.copyWith(
                    color: colors.textSecondary,
                    fontSize: 11,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
          _CircleButton(
            colors: colors,
            icon: Icons.notifications_none_rounded,
            semanticLabel:
                'Notifications${alerts == null || alerts.unreadCount == 0 ? '' : ', ${alerts.unreadCount} unread'}',
            unread: (alerts?.unreadCount ?? 0) > 0,
            outlined: true,
            onTap: alerts == null
                ? null
                : () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const DriverNotificationsPage(),
                    ),
                  ),
          ),
          const SizedBox(width: AppSpacing.space4),
          _CircleButton(
            colors: colors,
            icon: followsDevice
                ? (isDark
                      ? Icons.light_mode_outlined
                      : Icons.dark_mode_outlined)
                : Icons.brightness_auto_outlined,
            onTap: () => theme.toggleDeviceAppearance(deviceBrightness),
            semanticLabel: followsDevice
                ? (isDark ? 'Switch to light theme' : 'Switch to dark theme')
                : 'Use device appearance',
          ),
          const SizedBox(width: AppSpacing.space8),
          _Initials(name: name, colors: colors, photoUrl: photoUrl),
        ],
      ),
    );
  }
}

class _CircleButton extends StatelessWidget {
  const _CircleButton({
    required this.colors,
    required this.icon,
    required this.onTap,
    required this.semanticLabel,
    this.unread = false,
    this.outlined = false,
  });

  final AppColors colors;
  final IconData icon;
  final VoidCallback? onTap;
  final String semanticLabel;
  final bool unread;
  final bool outlined;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: semanticLabel,
      enabled: onTap != null,
      child: InkWell(
        onTap: onTap,
        customBorder: const CircleBorder(),
        child: Container(
          width: 48,
          height: 48,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: colors.surfaceSelected,
            shape: BoxShape.circle,
          ),
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              Container(
                width: 40,
                height: 40,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: outlined ? Border.all(color: colors.border) : null,
                ),
                child: Icon(icon, size: 20, color: colors.textPrimary),
              ),
              if (unread)
                Positioned(
                  right: 3,
                  top: 2,
                  child: Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: colors.info,
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Initials extends StatelessWidget {
  const _Initials({required this.name, required this.colors, this.photoUrl});

  final String name;
  final AppColors colors;
  final String? photoUrl;

  @override
  Widget build(BuildContext context) {
    final parts = name
        .trim()
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    final initials = parts.isEmpty
        ? '?'
        : parts.length == 1
        ? parts.first.characters.first.toUpperCase()
        : (parts.first.characters.first + parts.last.characters.first)
              .toUpperCase();

    final letters = Text(
      initials,
      style: AppTypography.label.copyWith(color: colors.textPrimary),
    );
    return Container(
      width: 40,
      height: 40,
      alignment: Alignment.center,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: colors.surfaceSelected,
        shape: BoxShape.circle,
      ),
      child: photoUrl == null
          ? letters
          : Image.network(
              photoUrl!,
              width: 40,
              height: 40,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => letters,
            ),
    );
  }
}
