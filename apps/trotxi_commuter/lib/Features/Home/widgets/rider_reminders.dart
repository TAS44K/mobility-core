import 'dart:async';

import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';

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
    with WidgetsBindingObserver {
  late final _generation = widget.client.sessionGeneration;
  bool _pending = false;
  bool _checking = false;
  bool _sending = false;
  bool _enabling = false;
  String? _mailNotice;

  bool get _current =>
      mounted && widget.client.sessionGeneration == _generation;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _pending = widget.client.offerRideAlerts && widget.account.email == null;
    if (widget.account.email == null) unawaited(_checkEmail());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _pending) {
      unawaited(_checkEmail());
    }
  }

  Future<void> _checkEmail() async {
    if (_checking || !_current) return;
    _checking = true;
    try {
      final status = await widget.client.emailAccess();
      if (_current) {
        setState(() {
          _pending =
              status.passwordEnabled &&
              !status.emailVerified &&
              status.email != null;
        });
      }
    } on TrotxiException {
      // Keep the last known state. This check must never block Home.
    } finally {
      _checking = false;
    }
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
    _finishInvite(push.status);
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
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final push = CommuterNotificationsScope.maybeOf(context);
    final invite =
        widget.client.offerRideAlerts && push != null && !push.enabled;
    if (!invite && !_pending) return const SizedBox.shrink();
    final colors = context.appColors;
    final heading = AppTypography.body.copyWith(
      fontWeight: FontWeight.w600,
      color: colors.textPrimary,
    );
    final detail = AppTypography.bodySmall.copyWith(
      color: colors.textSecondary,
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
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  FilledButton(
                    onPressed: _enabling ? null : () => _enable(push),
                    child: Text(_enabling ? 'Turning on…' : 'Turn on alerts'),
                  ),
                  TextButton(
                    onPressed: _enabling
                        ? null
                        : () => _finishInvite(
                            'Turn on alerts later in Profile under Notifications.',
                          ),
                    child: const Text('Not now'),
                  ),
                ],
              ),
            ],
            if (invite && _pending) const Divider(height: 24),
            if (_pending) ...[
              Text('Verify your email for plan offers', style: heading),
              const SizedBox(height: 4),
              Semantics(
                liveRegion: true,
                child: Text(
                  _mailNotice ??
                      'Check your inbox and open the link from Trotxi.',
                  style: detail,
                ),
              ),
              TextButton(
                onPressed: _sending ? null : _resend,
                child: Text(_sending ? 'Sending…' : 'Resend link'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
