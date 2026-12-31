import 'package:trotxi_client/mobile_design.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';

import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/commuter_preference.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/personal_info.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_notification.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_security.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/help_support_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/phone_verification_page.dart';
import 'package:trotxi_commuter/core/config/layout/responsive_layout.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'notifications_inbox_page.dart';

class ProfileTab extends StatefulWidget {
  const ProfileTab({super.key, required this.client});
  final CommuterApi client;

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  Account? _user;
  bool _loading = true;
  Object? _error;
  String? _version;

  @override
  void initState() {
    super.initState();
    _fetchUser();
    _loadVersion();
  }

  Future<void> _loadVersion() async {
    try {
      final package = await PackageInfo.fromPlatform();
      if (mounted) {
        setState(
          () => _version = '${package.version} (${package.buildNumber})',
        );
      }
    } catch (_) {
      // Package metadata is decorative and must not block account controls.
    }
  }

  Future<void> _fetchUser() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final account = await widget.client.account();
      if (!mounted) return;
      setState(() {
        _user = account;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _loading = false;
      });
      debugPrint('Profile fetch error: ${e.runtimeType}');
    }
  }

  Future<void> _openPersonalInfo() async {
    final user = _user;
    if (user == null) return;

    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (context) =>
            PersonalInfoPage(client: widget.client, initialUser: user),
      ),
    );

    // The name may have changed on that screen — refresh so this tab and
    // the shared Navbar (which also reads displayName) stay in sync.
    if (!mounted) return;
    _fetchUser();
  }

  /// The redesigned "Appearance" row has no inline switch (per the new
  /// layout), so light/dark/system selection now lives behind this sheet —
  /// keeps the working theme toggle without reintroducing a switch tile.
  void _showAppearanceSheet(BuildContext context) {
    final themeController = AppThemeControllerScope.of(context);
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      backgroundColor: context.appColors.surfaceElevated,
      builder: (sheetContext) => _AppearanceSheet(controller: themeController),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final layout = ResponsiveLayoutInfo.of(context);
    final maxContentWidth = layout.select(
      phone: 520.0,
      tabletPortrait: 680.0,
      tabletLandscape: 960.0,
    );
    final horizontalPadding = layout.select(
      phone: AppSpacing.phoneEdge,
      tabletPortrait: 24.0,
      tabletLandscape: 32.0,
    );

    return Container(
      color: colors.backgroundDefault,
      child: SafeArea(
        bottom: false,
        child: Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: maxContentWidth),
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(
                horizontalPadding,
                24,
                horizontalPadding,
                80,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _buildHeader(context),
                  const SizedBox(height: AppSpacing.sectionGap),
                  if (_loading && _user == null)
                    const _ProfileHeaderLoading()
                  else if (_error != null && _user == null)
                    _ProfileHeaderError(onRetry: _fetchUser)
                  else
                    _ProfileHeader(
                      displayName: _user?.displayName,
                      phone: _user?.phone,
                      email: _user?.email,
                      avatarUrl: _user?.avatarUrl,
                      onEdit: _openPersonalInfo,
                    ),
                  const SizedBox(height: AppSpacing.sectionGap),
                  Text(
                    'Account',
                    style: AppTypography.label.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 10),
                  _settingsRows([
                    AppSettingsRow(
                      icon: Icons.person_outline_rounded,
                      title: 'Personal information',
                      subtitle: 'Your name and photo',
                      onTap: _user == null ? null : _openPersonalInfo,
                    ),
                    AppSettingsRow(
                      icon: Icons.phone_outlined,
                      title: 'Phone number',
                      subtitle: 'Manage your verified sign-in number',
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) =>
                              PhoneVerificationPage(client: widget.client),
                        ),
                      ),
                    ),
                    AppSettingsRow(
                      icon: Icons.route_outlined,
                      title: 'My commute',
                      subtitle: 'Route, stops and travel preferences',
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) =>
                              CommutePreferencesPage(client: widget.client),
                        ),
                      ),
                    ),
                    AppSettingsRow(
                      icon: Icons.notifications_outlined,
                      title: 'Notifications',
                      subtitle: 'Ride alerts and updates',
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) =>
                              ProfileNotificationsPage(client: widget.client),
                        ),
                      ),
                    ),
                    AppSettingsRow(
                      icon: Icons.brightness_6_outlined,
                      title: 'Appearance',
                      subtitle: 'Light, dark or device settings',
                      onTap: () => _showAppearanceSheet(context),
                    ),
                  ]),
                  const SizedBox(height: 20),
                  Text(
                    'Support & security',
                    style: AppTypography.label.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 10),
                  _settingsRows([
                    AppSettingsRow(
                      icon: Icons.shield_outlined,
                      title: 'Security & sign-in',
                      subtitle: 'Password, email and signed-in devices',
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) =>
                              ProfileSecurityPage(client: widget.client),
                        ),
                      ),
                    ),
                    AppSettingsRow(
                      icon: Icons.help_outline_rounded,
                      title: 'Help & support',
                      subtitle: 'Contact Trotxi and read our policies',
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) =>
                              HelpSupportPage(client: widget.client),
                        ),
                      ),
                    ),
                  ]),
                  const SizedBox(height: AppSpacing.sectionGap),
                  Center(
                    child: Text(
                      _version == null
                          ? 'Trotxi'
                          : 'Trotxi · Version $_version',
                      textAlign: TextAlign.center,
                      style: AppTypography.bodySmall.copyWith(
                        color: colors.textTertiary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _settingsRows(List<Widget> rows) => Column(
    children: [
      for (var i = 0; i < rows.length; i++) ...[
        if (i > 0) const SizedBox(height: AppSpacing.cardGap),
        AppSettingsGroup(children: [rows[i]]),
      ],
    ],
  );

  Widget _buildHeader(BuildContext context) {
    return CommuterRootHeader(
      title: 'Profile',
      subtitle: 'Manage your Trotxi account and preferences.',
      onNotifications: () => Navigator.of(context).push<void>(
        MaterialPageRoute(
          builder: (_) => NotificationsInboxPage(client: widget.client),
        ),
      ),
    );
  }
}

/// Avatar (photo, or initials if none) + name + phone, with a tap-to-edit
/// "Edit profile" link underneath.
class _ProfileHeader extends StatelessWidget {
  const _ProfileHeader({
    required this.displayName,
    required this.phone,
    required this.email,
    required this.avatarUrl,
    required this.onEdit,
  });

  final String? displayName;
  final String? phone;
  final String? email;
  final String? avatarUrl;
  final VoidCallback onEdit;

  String get _initials {
    final trimmed = displayName?.trim() ?? '';
    if (trimmed.isEmpty) return '?';

    final parts = trimmed
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    if (parts.length == 1) {
      final word = parts.first;
      return (word.length >= 2 ? word.substring(0, 2) : word).toUpperCase();
    }
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final hasAvatar = avatarUrl != null && avatarUrl!.isNotEmpty;

    return Material(
      color: colors.surfaceElevated,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(MobileDesign.cardRadius),
        side: BorderSide(color: colors.borderSubtle),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onEdit,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Container(
                width: 48,
                height: 48,
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(
                  color: hasAvatar ? null : colors.actionPrimaryDefault,
                  shape: BoxShape.circle,
                  image: hasAvatar
                      ? DecorationImage(
                          image: NetworkImage(avatarUrl!),
                          fit: BoxFit.cover,
                        )
                      : null,
                ),
                child: hasAvatar
                    ? null
                    : Center(
                        child: Text(
                          _initials,
                          style: AppTypography.title.copyWith(
                            color: colors.actionOnPrimary,
                          ),
                        ),
                      ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      displayName?.trim().isNotEmpty == true
                          ? displayName!
                          : 'Add your name',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: AppTypography.label.copyWith(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (phone?.trim().isNotEmpty == true)
                      Text(
                        phone!,
                        style: AppTypography.caption.copyWith(
                          fontSize: 11,
                          color: colors.textSecondary,
                        ),
                      ),
                    if (email?.trim().isNotEmpty == true)
                      Text(
                        email!.trim(),
                        style: AppTypography.caption.copyWith(
                          fontSize: 11,
                          color: colors.textSecondary,
                        ),
                      ),
                    const SizedBox(height: 6),
                    Text(
                      'Edit profile',
                      style: AppTypography.caption.copyWith(
                        fontSize: 11,
                        color: colors.actionSecondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ProfileHeaderLoading extends StatelessWidget {
  const _ProfileHeaderLoading();

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Container(
      height: 112,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(MobileDesign.cardRadius),
      ),
      child: CircularProgressIndicator(color: colors.actionPrimaryDefault),
    );
  }
}

class _ProfileHeaderError extends StatelessWidget {
  const _ProfileHeaderError({required this.onRetry});
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(MobileDesign.cardRadius),
      ),
      child: Row(
        children: [
          Icon(Icons.error_outline_rounded, size: 28, color: colors.iconSubtle),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              "Couldn't load your profile",
              style: AppTypography.label.copyWith(color: colors.textSecondary),
            ),
          ),
          TextButton(onPressed: onRetry, child: const Text('Retry')),
        ],
      ),
    );
  }
}

/// A standalone, individually-carded settings row with a title/subtitle and
/// a trailing chevron — each row is its own card, not grouped with dividers.
/// Bottom sheet behind the "Appearance" row — light/dark/system selection,
/// wired straight to the shared [AppThemeController].
class _AppearanceSheet extends StatelessWidget {
  const _AppearanceSheet({required this.controller});

  final AppThemeController controller;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Appearance',
                  style: AppTypography.title.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Choose how Trotxi looks on this device.',
                  style: AppTypography.bodySmall.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
                const SizedBox(height: 8),
                _option(context, label: 'Light', mode: ThemeMode.light),
                _option(context, label: 'Dark', mode: ThemeMode.dark),
                _option(
                  context,
                  label: 'System default',
                  mode: ThemeMode.system,
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _option(
    BuildContext context, {
    required String label,
    required ThemeMode mode,
  }) {
    final colors = context.appColors;
    final selected = controller.themeMode == mode;
    return InkWell(
      onTap: () => controller.setThemeMode(mode),
      borderRadius: BorderRadius.circular(MobileDesign.cardRadius),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(
          children: [
            Icon(
              selected
                  ? Icons.radio_button_checked_rounded
                  : Icons.radio_button_unchecked_rounded,
              color: selected ? colors.actionSecondary : colors.iconSubtle,
              size: 20,
            ),
            const SizedBox(width: 12),
            Text(
              label,
              style: AppTypography.body.copyWith(color: colors.textPrimary),
            ),
          ],
        ),
      ),
    );
  }
}
