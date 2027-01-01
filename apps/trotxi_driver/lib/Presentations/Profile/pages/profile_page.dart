import 'package:trotxi_client/mobile_design.dart';
import 'package:trotxi_client/biometric_unlock.dart';
import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:permission_handler/permission_handler.dart' as permissions;
import 'package:trotxi_client/mobile_build_config.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/data/profile_repository.dart';
import 'package:trotxi_driver/Presentations/Profile/widgets/photo_action.dart';
import 'package:trotxi_driver/Presentations/Readiness/pages/device_readiness_page.dart';
import 'package:geolocator/geolocator.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/Presentations/Schedule/pages/schedule_page.dart';
import 'package:trotxi_driver/Presentations/Support/pages/incident_support_page.dart';
import 'package:trotxi_driver/Presentations/Work/pages/work_requests_page.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';
import 'package:trotxi_driver/core/state/driver_notifications.dart';
import 'driver_information_page.dart';
import '../../Notifications/pages/notifications_page.dart';

/// Profile and settings (prototype frames 49 to 54).
///
/// Assignment alerts reflect device permission and actual API registration;
/// general notification preferences remain outside this driver's workflow.
enum DriverProfileSection { hub, identity, preferences, notifications, device }

class ProfilePage extends StatefulWidget {
  const ProfilePage({
    super.key,
    this.onPhotoChanged,
    this.imagePicker,
    this.initialSection = DriverProfileSection.hub,
  });

  final DriverProfileSection initialSection;

  final ValueChanged<String?>? onPhotoChanged;
  final ImagePicker? imagePicker;

  @override
  State<ProfilePage> createState() => _ProfilePageState();
}

class _ProfilePageState extends State<ProfilePage> with WidgetsBindingObserver {
  LocationPermission? _locationPermission;
  bool? _locationServices;
  permissions.PermissionStatus? _cameraPermission;
  String? _photoUrl;
  bool _uploading = false;
  int _photoRevision = 0;
  String? _version;
  String? _phone;
  String? _email;
  late DriverProfileSection _section;

  @override
  void initState() {
    super.initState();
    _section = widget.initialSection;
    WidgetsBinding.instance.addObserver(this);
    _readDeviceState();
    _readPhoto();
    _readVersion();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _readDeviceState();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  Future<void> _readVersion() async {
    try {
      final package = await PackageInfo.fromPlatform();
      if (mounted) {
        setState(
          () => _version = '${package.version} (${package.buildNumber})',
        );
      }
    } catch (_) {
      // Optional device metadata must not block profile access.
    }
  }

  /// A missing photo is the ordinary case, not an error worth showing: the
  /// card falls back to initials, which is what it drew before there were
  /// photos at all.
  Future<void> _readPhoto() async {
    final revision = _photoRevision;
    try {
      final account = await DriverProfileRepository(
        context.read<DriverApi>(),
      ).account();
      if (mounted && revision == _photoRevision) {
        setState(() {
          _photoUrl = account.avatarUrl;
          _phone = account.phone;
          _email = account.email;
        });
        widget.onPhotoChanged?.call(account.avatarUrl);
      }
    } on TrotxiException {
      // Leave the initials in place.
    }
  }

  void _say(String message) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));

  /// Riders already see a driver's manifest photo of themselves; this is the
  /// other half of that. Resized before it leaves the handset because a phone
  /// photo is several megabytes and the server caps the upload, so sending the
  /// original spends a driver's data to earn a 413.
  Future<void> _changePhoto() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('Take a photo'),
              onTap: () => Navigator.of(sheet).pop(ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Choose from library'),
              onTap: () => Navigator.of(sheet).pop(ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (source == null || !mounted) return;

    final XFile? picked;
    try {
      picked = await (widget.imagePicker ?? ImagePicker()).pickImage(
        source: source,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );
    } on PlatformException {
      if (mounted) {
        _say('Trotxi needs permission to use that. Check your settings.');
      }
      return;
    }
    if (picked == null || !mounted) return;

    final contentType = DriverProfileRepository
        .accepted[picked.name.split('.').last.toLowerCase()];
    if (contentType == null) {
      _say('Choose a JPEG, PNG or WebP image.');
      return;
    }

    final repository = DriverProfileRepository(context.read<DriverApi>());
    // A read started before this upload must never restore the old picture.
    ++_photoRevision;
    setState(() => _uploading = true);
    try {
      final Uint8List bytes = await picked.readAsBytes();
      final url = await repository.uploadPhoto(
        bytes,
        contentType: contentType,
        filename: picked.name,
      );
      if (!mounted) return;
      setState(() => _photoUrl = url);
      widget.onPhotoChanged?.call(url);
      _say('Photo updated.');
    } on ApiException catch (error) {
      if (!mounted) return;
      _say(switch (error.statusCode) {
        413 => 'That photo is too large. Try a smaller one.',
        415 => 'That file is not an image Trotxi can read.',
        429 => 'Too many attempts. Wait a moment and try again.',
        _ => 'Could not upload that photo. Try again.',
      });
    } on TrotxiException {
      if (mounted) _say('Could not upload that photo. Try again.');
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _readDeviceState() async {
    try {
      final permission = await Geolocator.checkPermission();
      final services = await Geolocator.isLocationServiceEnabled();
      if (mounted) {
        setState(() {
          _locationPermission = permission;
          _locationServices = services;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _locationPermission = null;
          _locationServices = null;
        });
      }
    }
    try {
      final camera = await permissions.Permission.camera.status;
      if (mounted) setState(() => _cameraPermission = camera);
    } catch (_) {
      if (mounted) setState(() => _cameraPermission = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final session = context.watch<SessionController>();
    final theme = context.watch<AppThemeController>();
    final driver = session.session;
    final alerts = context.watch<DriverNotifications?>();
    final identity = _Card(
      colors: colors,
      child: InkWell(
        onTap: _section == DriverProfileSection.hub
            ? () => _openSection(DriverProfileSection.identity)
            : null,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              _Photo(
                url: _photoUrl,
                initials: _initials(driver?.fullName ?? '?'),
                busy: _uploading,
                colors: colors,
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      driver?.fullName ?? 'Driver',
                      style: AppTypography.authName,
                    ),
                    Text(
                      'Driver account',
                      style: AppTypography.bodySmall.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                    if (driver?.driverCode != null)
                      Text(
                        driver!.driverCode!,
                        style: AppTypography.caption.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                    if (_section == DriverProfileSection.identity)
                      PhotoAction(
                        hasPhoto: _photoUrl != null,
                        busy: _uploading,
                        onPressed: _changePhoto,
                      ),
                  ],
                ),
              ),
              if (_section == DriverProfileSection.hub)
                const Icon(Icons.chevron_right),
            ],
          ),
        ),
      ),
    );
    final appearance = _ProfileSection(
      label: 'Theme',
      colors: colors,
      child: _Card(
        colors: colors,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Use the device appearance or choose a theme.',
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textSecondary,
                ),
              ),
              const SizedBox(height: 12),
              SegmentedButton<ThemeMode>(
                segments: const [
                  ButtonSegment(value: ThemeMode.system, label: Text('Device')),
                  ButtonSegment(value: ThemeMode.light, label: Text('Light')),
                  ButtonSegment(value: ThemeMode.dark, label: Text('Dark')),
                ],
                selected: {theme.themeMode},
                onSelectionChanged: (selected) =>
                    theme.setThemeMode(selected.single),
                showSelectedIcon: false,
                expandedInsets: EdgeInsets.zero,
                style: ButtonStyle(
                  minimumSize: const WidgetStatePropertyAll(Size(0, 56)),
                  textStyle: const WidgetStatePropertyAll(AppTypography.label),
                  foregroundColor: WidgetStateProperty.resolveWith(
                    (states) => states.contains(WidgetState.selected)
                        ? colors.onAction
                        : colors.textSecondary,
                  ),
                  backgroundColor: WidgetStateProperty.resolveWith(
                    (states) => states.contains(WidgetState.selected)
                        ? colors.action
                        : colors.surface,
                  ),
                  side: WidgetStatePropertyAll(
                    BorderSide(color: colors.border),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    final device = _ProfileSection(
      label: 'Device status',
      colors: colors,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Card(
            colors: colors,
            child: Column(
              children: [
                _StatusRow(
                  label: 'Location services',
                  ok: _locationServices ?? false,
                  detail: (_locationServices ?? false)
                      ? 'On'
                      : 'Off. Riders cannot see the bus.',
                  colors: colors,
                ),
                Divider(height: 1, color: colors.border),
                _StatusRow(
                  label: 'Location access',
                  ok: _locationGranted,
                  detail: _locationDetail,
                  colors: colors,
                ),
                Divider(height: 1, color: colors.border),
                _StatusRow(
                  label: 'Camera access',
                  ok: _cameraPermission?.isGranted == true,
                  detail: _cameraPermission == null
                      ? 'Could not check'
                      : _cameraPermission!.isGranted
                      ? 'Allowed for QR boarding'
                      : 'Not allowed. Code boarding remains available.',
                  colors: colors,
                ),
                if (alerts != null) ...[
                  Divider(height: 1, color: colors.border),
                  _StatusRow(
                    label: 'Notifications',
                    ok: alerts.enabled,
                    detail: alerts.status,
                    colors: colors,
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () async {
              await Navigator.of(context).push<void>(
                MaterialPageRoute(builder: (_) => const DeviceReadinessPage()),
              );
              if (mounted) await _readDeviceState();
            },
            icon: const Icon(Icons.fact_check_outlined),
            label: const Text('Check camera & location'),
          ),
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: () async {
              final opened = await Geolocator.openAppSettings();
              if (mounted && !opened) {
                _say('Open Trotxi Driver in your device settings.');
              }
            },
            child: const Text('Open device settings'),
          ),
        ],
      ),
    );
    final notifications = _ProfileSection(
      label: 'Assignment updates',
      colors: colors,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Card(
            colors: colors,
            child: ListTile(
              leading: const Icon(Icons.notifications_outlined),
              title: const Text('Assignment alerts'),
              subtitle: Text(
                alerts?.status ?? 'Alerts are unavailable on this device.',
              ),
              trailing: alerts == null
                  ? null
                  : alerts.enabled
                  ? Icon(Icons.check_circle_outline, color: colors.success)
                  : TextButton(
                      onPressed: alerts.busy ? null : alerts.enable,
                      child: const Text('Enable'),
                    ),
            ),
          ),
          const SizedBox(height: 12),
          if (alerts != null)
            OutlinedButton.icon(
              onPressed: () => Navigator.of(context).push<void>(
                MaterialPageRoute(
                  builder: (_) => const DriverNotificationsPage(),
                ),
              ),
              icon: const Icon(Icons.inbox_outlined),
              label: const Text('Open notifications'),
            ),
          const SizedBox(height: 12),
          Text(
            'Assignment notices received on this phone are saved in Notifications. Manage notification sounds in your device settings.',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
        ],
      ),
    );
    final signOut = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FilledButton.icon(
          onPressed: session.isBusy
              ? null
              : () => _confirmSignOut(context, session),
          style: FilledButton.styleFrom(
            backgroundColor: colors.danger,
            foregroundColor: Colors.white,
          ),
          icon: const Icon(Icons.logout),
          label: const Text('Sign out'),
        ),
        const SizedBox(height: 8),
        Text(
          'Using a shared phone? Sign out at the end of your shift.',
          textAlign: TextAlign.center,
          style: AppTypography.authCaption.copyWith(
            color: colors.textSecondary,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          '${_version == null ? 'Trotxi Driver' : 'Version $_version'} · ${MobileBuildConfig.fromEnvironment.environment}',
          textAlign: TextAlign.center,
          style: AppTypography.authCaption.copyWith(
            color: colors.textSecondary,
          ),
        ),
      ],
    );
    final information = _tile(
      context,
      title: 'Driver information',
      subtitle: 'Privacy, location sharing and safe operation',
      pageTitle: 'Driver information',
      page: const DriverInformationPage(showHeading: false),
      colors: colors,
    );
    final content = switch (_section) {
      DriverProfileSection.hub => <Widget>[
        identity,
        _ProfileSection(
          label: 'Driver tools',
          colors: colors,
          child: Column(
            children: [
              _tile(
                context,
                title: 'Schedule',
                subtitle: 'Assigned trips by date',
                pageTitle: 'Schedule',
                page: const SchedulePage(showHeading: false),
                colors: colors,
              ),
              const SizedBox(height: 8),
              _tile(
                context,
                title: 'Work & requests',
                subtitle: 'Routes, leave and request status',
                pageTitle: 'Work & requests',
                page: const WorkRequestsPage(showHeading: false),
                colors: colors,
              ),
              const SizedBox(height: 8),
              _tile(
                context,
                title: 'Help & support',
                subtitle: 'Assistance and incident reporting',
                pageTitle: 'Help & support',
                page: const IncidentSupportPage(showHeading: false),
                colors: colors,
              ),
            ],
          ),
        ),
        _ProfileSection(
          label: 'Settings',
          colors: colors,
          child: Column(
            children: [
              _sectionTile(
                'App preferences',
                'Theme and display',
                DriverProfileSection.preferences,
                colors,
              ),
              const SizedBox(height: 8),
              _sectionTile(
                'Notifications',
                'Assignment alerts and updates',
                DriverProfileSection.notifications,
                colors,
              ),
              const SizedBox(height: 8),
              _sectionTile(
                'Device & permissions',
                'Location, camera and connectivity',
                DriverProfileSection.device,
                colors,
              ),
            ],
          ),
        ),
        signOut,
      ],
      DriverProfileSection.identity => <Widget>[
        identity,
        _ProfileSection(
          label: 'Account details',
          colors: colors,
          child: Column(
            children: [
              if (_phone != null) _detail('Mobile number', _phone!, colors),
              if (_email != null) ...[
                const SizedBox(height: 8),
                _detail('Email', _email!, colors),
              ],
              const SizedBox(height: 8),
              _detail(
                'Driver code',
                driver?.driverCode ?? 'Unavailable after session restoration',
                colors,
              ),
            ],
          ),
        ),
        _Card(
          colors: colors,
          child: const ListTile(
            leading: Icon(Icons.shield_outlined),
            title: Text('Managed by operations'),
            subtitle: Text(
              'Contact support to correct your identity, contact or licence details.',
            ),
          ),
        ),
        information,
      ],
      DriverProfileSection.preferences => <Widget>[
        appearance,
        _Card(colors: colors, child: const BiometricUnlockSetting()),
        _ProfileSection(
          label: 'General',
          colors: colors,
          child: Column(
            children: [
              _detail('Language', 'English', colors),
              const SizedBox(height: 8),
              _detail('Text size', 'Uses device settings', colors),
            ],
          ),
        ),
        Text(
          'Your device controls text size and notification sounds. Navigation voice is managed in your navigation app.',
          style: AppTypography.bodySmall.copyWith(color: colors.textSecondary),
        ),
      ],
      DriverProfileSection.notifications => <Widget>[notifications],
      DriverProfileSection.device => <Widget>[device, information],
    };
    final (title, subtitle) = switch (_section) {
      DriverProfileSection.hub => (
        'Profile & settings',
        'Manage your driver account and app preferences.',
      ),
      DriverProfileSection.identity => (
        'Driver profile',
        'Your driver account details.',
      ),
      DriverProfileSection.preferences => (
        'App preferences',
        'Theme and display settings.',
      ),
      DriverProfileSection.notifications => (
        'Notifications',
        'Assignment alerts on this device.',
      ),
      DriverProfileSection.device => (
        'Device & permissions',
        'Location, camera and connectivity.',
      ),
    };
    return PopScope(
      canPop: _section == DriverProfileSection.hub,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _openSection(DriverProfileSection.hub);
      },
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(AppSpacing.phoneEdge),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (_section != DriverProfileSection.hub) ...[
                  BackButton(
                    onPressed: () => _openSection(DriverProfileSection.hub),
                  ),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: AppTypography.heading2.copyWith(
                          color: colors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        subtitle,
                        style: AppTypography.bodySmall.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async {
                await _readDeviceState();
                await _readPhoto();
              },
              child: ListView(
                key: ValueKey(_section),
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.phoneEdge,
                  0,
                  AppSpacing.phoneEdge,
                  AppSpacing.sectionGap,
                ),
                children: [
                  for (var i = 0; i < content.length; i++) ...[
                    Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 720),
                        child: content[i],
                      ),
                    ),
                    if (i < content.length - 1) const SizedBox(height: 20),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  void _openSection(DriverProfileSection section) =>
      setState(() => _section = section);

  Widget _sectionTile(
    String title,
    String subtitle,
    DriverProfileSection section,
    AppColors colors,
  ) => _Card(
    colors: colors,
    child: ListTile(
      title: Text(title, style: AppTypography.authRowTitle),
      subtitle: Text(
        subtitle,
        style: AppTypography.authCaption.copyWith(color: colors.textSecondary),
      ),
      trailing: const Icon(Icons.chevron_right),
      onTap: () => _openSection(section),
    ),
  );

  Widget _detail(String label, String value, AppColors colors) => _Card(
    colors: colors,
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        spacing: 16,
        runSpacing: 8,
        children: [
          Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          Text(value, style: AppTypography.label),
        ],
      ),
    ),
  );

  Widget _tile(
    BuildContext context, {
    required String title,
    required String subtitle,
    required String pageTitle,
    required Widget page,
    required AppColors colors,
  }) => _Card(
    colors: colors,
    child: _destination(
      context,
      title: title,
      subtitle: subtitle,
      pageTitle: pageTitle,
      page: page,
      colors: colors,
    ),
  );

  Widget _destination(
    BuildContext context, {
    required String title,
    required String subtitle,
    required String pageTitle,
    required Widget page,
    required AppColors colors,
    bool danger = false,
  }) => ListTile(
    title: Text(
      title,
      style: AppTypography.body.copyWith(
        color: danger ? colors.danger : colors.textPrimary,
      ),
    ),
    subtitle: Text(
      subtitle,
      style: AppTypography.authCaption.copyWith(color: colors.textSecondary),
    ),
    trailing: const Icon(Icons.chevron_right),
    onTap: () => Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => Scaffold(
          appBar: AppBar(title: Text(pageTitle)),
          body: SafeArea(child: page),
        ),
      ),
    ),
  );

  bool get _locationGranted =>
      _locationPermission == LocationPermission.always ||
      _locationPermission == LocationPermission.whileInUse;

  String get _locationDetail => switch (_locationPermission) {
    LocationPermission.whileInUse => 'Allowed while using the app',
    LocationPermission.always => 'Always allowed',
    LocationPermission.deniedForever => 'Denied. Change it in device settings.',
    LocationPermission.denied => 'Not allowed yet',
    _ => 'Unknown',
  };

  Future<void> _confirmSignOut(
    BuildContext context,
    SessionController session,
  ) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Sign out?'),
        content: const Text(
          'You will need your driver code and PIN to sign back in. Any trip you '
          'have running stays running. GPS positions not yet uploaded are removed '
          'from this phone when you sign out. Reconnect first to preserve them.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Sign out'),
          ),
        ],
      ),
    );
    if (confirmed ?? false) {
      try {
        await session.signOut();
      } on TrotxiException catch (error) {
        if (context.mounted) {
          ScaffoldMessenger.of(
            context,
          ).showSnackBar(SnackBar(content: Text(error.message)));
        }
      }
    }
  }

  static String _initials(String name) {
    final parts = name
        .trim()
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    if (parts.isEmpty) return '?';
    if (parts.length == 1) return parts.first.characters.first.toUpperCase();
    return (parts.first.characters.first + parts.last.characters.first)
        .toUpperCase();
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel({required this.text, required this.colors});

  final String text;
  final AppColors colors;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: AppSpacing.space8),
    child: Text(
      text,
      style: AppTypography.label.copyWith(color: colors.textPrimary),
    ),
  );
}

class _ProfileSection extends StatelessWidget {
  const _ProfileSection({
    required this.label,
    required this.colors,
    required this.child,
  });

  final String label;
  final AppColors colors;
  final Widget child;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      _SectionLabel(text: label, colors: colors),
      child,
    ],
  );
}

class _Card extends StatelessWidget {
  const _Card({required this.child, required this.colors});

  final Widget child;
  final AppColors colors;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    child: Material(
      color: colors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: AppRadii.circular(AppRadii.lg),
        side: BorderSide(color: colors.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: child,
    ),
  );
}

class _StatusRow extends StatelessWidget {
  const _StatusRow({
    required this.label,
    required this.ok,
    required this.detail,
    required this.colors,
  });

  final String label;
  final bool ok;
  final String detail;
  final AppColors colors;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      leading: Icon(
        ok ? Icons.check_circle_outline : Icons.error_outline,
        color: ok ? colors.success : colors.warning,
      ),
      title: Text(
        label,
        style: AppTypography.body.copyWith(color: colors.textPrimary),
      ),
      subtitle: Text(
        detail,
        style: AppTypography.bodySmall.copyWith(color: colors.textSecondary),
      ),
    );
  }
}

/// The driver's photo, or their initials until there is one.
///
/// A photo that will not load falls back to the initials rather than a broken
/// image: the card has to read as a person either way.
class _Photo extends StatelessWidget {
  const _Photo({
    required this.url,
    required this.initials,
    required this.busy,
    required this.colors,
  });

  final String? url;
  final String initials;
  final bool busy;
  final AppColors colors;

  @override
  Widget build(BuildContext context) {
    final letters = Text(
      initials,
      style: AppTypography.title.copyWith(color: colors.textPrimary),
    );
    return Container(
      width: 56,
      height: 56,
      alignment: Alignment.center,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: colors.surfaceSelected,
        borderRadius: AppRadii.circular(AppRadii.full),
      ),
      child: busy
          ? const SizedBox(
              width: 20,
              height: 20,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
          : url == null
          ? letters
          : Image.network(
              url!,
              width: 56,
              height: 56,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => letters,
            ),
    );
  }
}
