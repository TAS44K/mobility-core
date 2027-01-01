import 'dart:async';

import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';

import 'edit_contact_email.dart';

/// Optional setup on Home. A verified contact address and consent to
/// notifications on this device are independent.
class RiderReminders extends StatefulWidget {
  const RiderReminders({
    super.key,
    required this.client,
    required this.account,
  });

  final CommuterApi client;
  final Account account;

  @override
  State<RiderReminders> createState() => _RiderRemindersState();
}

class _RiderRemindersState extends State<RiderReminders>
    with WidgetsBindingObserver, AutomaticKeepAliveClientMixin {
  // Scrolling the card out of view must not read the address again.
  @override
  bool get wantKeepAlive => true;

  late final int _generation;
  String? _address;
  String? _alertNotice;
  int _check = 0;
  bool _dismissed = false;
  bool _editing = false;
  bool _sending = false;
  bool _enabling = false;
  String? _mailNotice;

  bool get _current =>
      mounted && widget.client.sessionGeneration == _generation;

  @override
  void initState() {
    super.initState();
    _generation = widget.client.sessionGeneration;
    WidgetsBinding.instance.addObserver(this);
    if (widget.account.email == null) unawaited(_restoreReminder());
  }

  String get _dismissalKey =>
      '${widget.client.store.scope.storageKey}.dismiss-email.${widget.account.id}';

  Future<void> _restoreReminder() async {
    try {
      _dismissed =
          await widget.client.store.storage.read(_dismissalKey) == 'yes';
    } catch (_) {
      // An unavailable preference must not prevent the rider from fixing a typo.
    }
    if (!_current || _dismissed) return;
    widget.client.contactEmailRevision.addListener(_checkEmail);
    await _checkEmail();
  }

  Future<void> _dismissEmail() async {
    setState(() {
      _dismissed = true;
      _address = null;
    });
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Verify your email later in Profile under Security & sign-in.',
        ),
      ),
    );
    try {
      await widget.client.store.storage.write(_dismissalKey, 'yes');
    } catch (_) {
      // The card stays hidden on this Home even if the device cannot save it.
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed &&
        !_editing &&
        !_sending &&
        _address != null) {
      unawaited(_checkEmail());
    }
  }

  Future<void> _checkEmail() async {
    if (!_current || _dismissed) return;
    final check = ++_check;
    try {
      final status = await widget.client.emailAccess();
      if (!_current || _dismissed || check != _check) return;
      setState(() {
        if (status.email != _address) _mailNotice = null;
        _address = status.passwordEnabled && !status.emailVerified
            ? status.email
            : null;
      });
    } on TrotxiException {
      // Keep the last known state. This check must never block Home.
    }
  }

  Future<void> _editEmail() async {
    if (!_current || _editing || _sending || _address == null) return;
    _editing = true;
    final result = await editContactEmail(context, widget.client, _address!);
    if (!_current) return;
    _editing = false;
    if (result == null) return;
    setState(() {
      _check++;
      _address = result.address;
      _mailNotice = result.notice;
    });
  }

  Future<void> _resend() async {
    if (_sending || !_current) return;
    setState(() => _sending = true);
    try {
      final message = await widget.client.resendContactEmail();
      if (_current) _mailNotice = message;
    } on TrotxiException catch (error) {
      if (_current) _mailNotice = error.message;
    } finally {
      if (_current) setState(() => _sending = false);
    }
  }

  Future<void> _enable(CommuterNotifications push) async {
    if (_enabling || !_current) return;
    setState(() => _enabling = true);
    await push.enable();
    if (!_current) return;
    if (push.enabled) {
      _finishInvite(push.status);
    } else {
      setState(() {
        _enabling = false;
        _alertNotice =
            '${push.status} Try again here or in Profile under Notifications.';
      });
    }
  }

  void _finishInvite(String message) {
    if (!_current) return;
    setState(widget.client.dismissRideAlerts);
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  void dispose() {
    widget.client.contactEmailRevision.removeListener(_checkEmail);
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final push = CommuterNotificationsScope.maybeOf(context);
    final invite =
        widget.client.offerRideAlerts && push != null && !push.enabled;
    final address = _address;
    if (!invite && address == null) return const SizedBox.shrink();
    final colors = context.appColors;
    final heading = AppTypography.body.copyWith(
      fontWeight: FontWeight.w600,
      color: colors.textPrimary,
    );
    final detail = AppTypography.bodySmall.copyWith(
      color: colors.textSecondary,
    );
    // Level with the text above, on one line or wrapped onto the next.
    final link = TextButton.styleFrom(
      padding: EdgeInsets.zero,
      alignment: AlignmentDirectional.centerStart,
    );
    Widget notice(String message) => Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Semantics(
        liveRegion: true,
        child: Text(message, style: detail.copyWith(color: colors.textPrimary)),
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.cardGap),
      child: AppSurface(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (invite) ...[
              Text('Get ride alerts', style: heading),
              const SizedBox(height: 4),
              Text(
                'Get ride reminders, plan offers and alerts when your bus is close.',
                style: detail,
              ),
              if (_alertNotice != null) notice(_alertNotice!),
              const SizedBox(height: 8),
              Wrap(
                spacing: 18,
                runSpacing: 4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  FilledButton(
                    onPressed: _enabling ? null : () => _enable(push),
                    child: Text(_enabling ? 'Turning on…' : 'Turn on alerts'),
                  ),
                  TextButton(
                    style: link,
                    onPressed: _enabling
                        ? null
                        : () => _finishInvite(
                            'Turn on alerts later in Profile under Notifications.',
                          ),
                    child: const Text('Maybe later'),
                  ),
                ],
              ),
            ],
            if (invite && address != null) const Divider(height: 24),
            if (address != null) ...[
              Text('Verify your email for plan offers', style: heading),
              const SizedBox(height: 4),
              Text(address, style: detail),
              if (_mailNotice != null) notice(_mailNotice!),
              Wrap(
                spacing: 18,
                children: [
                  TextButton(
                    style: link,
                    onPressed: _sending ? null : _resend,
                    child: Text(_sending ? 'Sending…' : 'Resend link'),
                  ),
                  TextButton(
                    style: link,
                    onPressed: _sending ? null : _editEmail,
                    child: const Text('Edit email'),
                  ),
                  TextButton(
                    style: link,
                    onPressed: _dismissEmail,
                    child: const Text('Not now'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
