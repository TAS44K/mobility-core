import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show PlatformException;
import 'package:image_picker/image_picker.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/layout/responsive_layout.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';

enum _PhotoAction { camera, gallery, remove }

/// Full-page "Personal information" editor, pushed from ProfileTab's
/// "Personal information" row.
///
/// Full name parts and the rider's photo are the two things this page changes.
/// The photo matters beyond the profile screen: a driver checks it against the
/// person in front of them at boarding, so a missing one weakens that check.
class PersonalInfoPage extends StatefulWidget {
  const PersonalInfoPage({
    super.key,
    required this.client,
    required this.initialUser,
  });

  final CommuterApi client;
  final Account initialUser;

  @override
  State<PersonalInfoPage> createState() => _PersonalInfoPageState();
}

class _PersonalInfoPageState extends State<PersonalInfoPage> {
  late final TextEditingController _firstController = TextEditingController(
    text: widget.initialUser.firstName,
  );
  late final TextEditingController _otherController = TextEditingController(
    text: widget.initialUser.otherNames,
  );
  late final TextEditingController _lastController = TextEditingController(
    text: widget.initialUser.lastName,
  );
  bool get _dirty =>
      _firstController.text.trim() != (widget.initialUser.firstName ?? '') ||
      _lastController.text.trim() != (widget.initialUser.lastName ?? '') ||
      _otherController.text.trim() != (widget.initialUser.otherNames ?? '');
  bool get _valid =>
      _firstController.text.trim().isNotEmpty &&
      _lastController.text.trim().isNotEmpty;
  bool _saving = false;
  bool _confirming = false;

  Future<void> _onBack(bool popped, Object? result) async {
    if (popped || _saving || _confirming || !_dirty) return;
    _confirming = true;
    final discard = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Discard name changes?'),
        content: const Text('Your unsaved name changes will be lost.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep editing'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Discard'),
          ),
        ],
      ),
    );
    _confirming = false;
    if (discard == true &&
        mounted &&
        ModalRoute.of(context)?.isCurrent == true) {
      Navigator.pop(context);
    }
  }

  bool _uploading = false;

  /// Set once an upload returns, so the new picture shows without a round trip.
  /// Signed and short-lived: never persisted, never reused after this screen.
  String? _avatarUrl;
  bool _avatarRemoved = false;

  @override
  void dispose() {
    _firstController.dispose();
    _otherController.dispose();
    _lastController.dispose();
    super.dispose();
  }

  String get _initials {
    final trimmed = widget.initialUser.displayName.trim();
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

  /// The types the server accepts. It reads the file's own header rather than
  /// trusting the extension, so anything else is refused however it is named.
  static const _accepted = {
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'webp': 'image/webp',
  };

  Future<void> _onChangePhoto() async {
    final action = await showModalBottomSheet<_PhotoAction>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('Take a photo'),
              onTap: () => Navigator.of(sheet).pop(_PhotoAction.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Choose from library'),
              onTap: () => Navigator.of(sheet).pop(_PhotoAction.gallery),
            ),
            if (!_avatarRemoved &&
                (_avatarUrl ?? widget.initialUser.avatarUrl) != null)
              ListTile(
                leading: const Icon(Icons.delete_outline_rounded),
                title: const Text('Remove photo'),
                onTap: () => Navigator.of(sheet).pop(_PhotoAction.remove),
              ),
          ],
        ),
      ),
    );
    if (!mounted || action == null) return;
    if (action == _PhotoAction.remove) {
      setState(() => _uploading = true);
      try {
        await widget.client.deleteAvatar();
        if (!mounted) return;
        setState(() {
          _avatarRemoved = true;
          _avatarUrl = null;
        });
        _say('Photo removed.');
      } catch (error) {
        if (mounted) _say('Could not remove that photo. Try again.');
      } finally {
        if (mounted) setState(() => _uploading = false);
      }
      return;
    }

    final XFile? picked;
    try {
      // Resized before it leaves the device: a modern phone photo is several
      // megabytes and the server caps the upload, so sending the original
      // wastes a rider's data to earn a 413. 1024px is far more than the
      // boarding screen shows.
      picked = await ImagePicker().pickImage(
        source: action == _PhotoAction.camera
            ? ImageSource.camera
            : ImageSource.gallery,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );
    } on PlatformException {
      if (!mounted) return;
      _say('Trotxi needs permission to use that. Check your settings.');
      return;
    }
    if (picked == null || !mounted) return;

    final extension = picked.name.split('.').last.toLowerCase();
    final contentType = _accepted[extension];
    if (contentType == null) {
      _say('Choose a JPEG, PNG or WebP image.');
      return;
    }

    setState(() => _uploading = true);
    try {
      final Uint8List bytes = await picked.readAsBytes();
      final avatar = await widget.client.uploadAvatar(
        bytes,
        contentType: contentType,
        filename: picked.name,
      );
      if (!mounted) return;
      // The URL is signed and short-lived, so it is held only for this screen
      // and re-read from the server the next time anything needs it.
      setState(() {
        _avatarUrl = avatar.url;
        _avatarRemoved = false;
      });
      _say('Photo updated.');
    } on ApiException catch (error) {
      if (!mounted) return;
      _say(switch (error.statusCode) {
        413 => 'That photo is too large. Try a smaller one.',
        415 => 'That file is not an image Trotxi can read.',
        429 => 'Too many attempts. Wait a moment and try again.',
        _ => 'Could not upload that photo. Try again.',
      });
    } catch (error) {
      if (!mounted) return;
      _say('Could not upload that photo. Try again.');
      debugPrint('Avatar upload error: ${error.runtimeType}');
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  void _say(String message) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));

  Future<void> _onSave() async {
    if (_saving || !_dirty || !_valid || _uploading) return;
    final first = _firstController.text.trim();
    final last = _lastController.text.trim();
    final other = _otherController.text.trim();
    setState(() => _saving = true);
    try {
      await widget.client.saveFullName(
        first,
        last,
        other.isEmpty ? null : other,
      );
      if (!mounted) return;
      final route = ModalRoute.of(context);
      if (route != null && !route.isCurrent) {
        Navigator.of(context).removeRoute(route);
      } else {
        Navigator.of(context).pop();
      }
    } on TrotxiException catch (e) {
      if (mounted) _say(e.message);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not save changes. Try again.')),
      );
      debugPrint('Profile update error: ${e.runtimeType}');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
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

    return PopScope<Object?>(
      canPop: !_dirty && !_saving,
      onPopInvokedWithResult: _onBack,
      child: Scaffold(
        backgroundColor: colors.backgroundDefault,
        appBar: CommuterDetailBar(title: const Text('Personal information')),
        body: SafeArea(
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: maxContentWidth),
              child: SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(
                  horizontalPadding,
                  12,
                  horizontalPadding,
                  32,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _buildAvatarSection(context),
                    if (_dirty && !_valid)
                      const Text('Enter your first and last names.'),
                    const SizedBox(height: 28),
                    for (final field in [
                      (
                        'First name',
                        _firstController,
                        60,
                        AutofillHints.givenName,
                      ),
                      (
                        'Last name',
                        _lastController,
                        60,
                        AutofillHints.familyName,
                      ),
                      (
                        'Other names (optional)',
                        _otherController,
                        80,
                        AutofillHints.middleName,
                      ),
                    ]) ...[
                      TextField(
                        key: ValueKey(field.$1),
                        controller: field.$2,
                        onChanged: (_) => setState(() {}),
                        enabled: !_saving,
                        maxLength: field.$3,
                        buildCounter:
                            (
                              context, {
                              required currentLength,
                              required isFocused,
                              maxLength,
                            }) => null,
                        autofillHints: [field.$4],
                        textCapitalization: TextCapitalization.words,
                        style: AppTypography.bodySmall.copyWith(
                          color: colors.textPrimary,
                        ),
                        decoration: InputDecoration(
                          labelText: field.$1,
                          counterText: '',
                        ),
                      ),
                      const SizedBox(height: 20),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
        bottomNavigationBar: SafeArea(
          top: false,
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              horizontalPadding,
              8,
              horizontalPadding,
              16,
            ),
            child: Align(
              heightFactor: 1,
              child: ConstrainedBox(
                constraints: BoxConstraints(maxWidth: maxContentWidth),
                child: SizedBox(
                  width: double.infinity,

                  child: FilledButton(
                    onPressed: _saving || _uploading || !_dirty || !_valid
                        ? null
                        : _onSave,
                    child: _saving
                        ? SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(
                              strokeWidth: 2.5,
                              color: colors.actionOnPrimary,
                            ),
                          )
                        : const Text('Save changes'),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildAvatarSection(BuildContext context) {
    final colors = context.appColors;
    final avatarUrl = _avatarRemoved
        ? null
        : _avatarUrl ?? widget.initialUser.avatarUrl;
    final hasAvatar = avatarUrl != null && avatarUrl.isNotEmpty;

    return Column(
      children: [
        Container(
          width: 76,
          height: 76,
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: hasAvatar
                ? null
                : colors.actionPrimaryDefault.withValues(alpha: 0.12),
            shape: BoxShape.circle,
            image: hasAvatar
                ? DecorationImage(
                    image: NetworkImage(avatarUrl),
                    fit: BoxFit.cover,
                  )
                : null,
          ),
          child: hasAvatar
              ? null
              : Center(
                  child: Text(
                    _initials,
                    style: AppTypography.heading3.copyWith(
                      color: colors.actionSecondary,
                    ),
                  ),
                ),
        ),
        const SizedBox(height: 12),
        if (_uploading)
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              SizedBox(
                width: 14,
                height: 14,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: colors.actionPrimaryDefault,
                ),
              ),
              const SizedBox(width: 8),
              Text(
                'Uploading',
                style: AppTypography.label.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            ],
          )
        else
          // A button, not a tappable label: a GestureDetector defers hit
          // testing to its child and a bare Text does not hit test itself, so
          // this rendered correctly and never fired.
          TextButton(
            onPressed: _onChangePhoto,
            style: TextButton.styleFrom(
              padding: EdgeInsets.zero,
              alignment: Alignment.centerLeft,
              minimumSize: const Size(0, 44),
              foregroundColor: colors.actionSecondary,
            ),
            child: Text(
              hasAvatar ? 'Change photo' : 'Add a photo',
              style: AppTypography.label,
            ),
          ),
      ],
    );
  }
}
