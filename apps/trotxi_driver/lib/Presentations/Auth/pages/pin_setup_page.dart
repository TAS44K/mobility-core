import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:trotxi_client/credential_username.dart';
import 'package:trotxi_driver/Presentations/Auth/widgets/auth_layout.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/widgets/driver_note.dart';
import 'package:uuid/uuid.dart';

/// Six digits, not all the same, not a run up or down. The server applies the
/// same rule; checking here first saves a driver a round trip on a weak signal.
String? pinProblem(String pin) {
  if (!RegExp(r'^\d{6}$').hasMatch(pin)) return 'Enter six digits.';
  if (pin.split('').toSet().length == 1) {
    return 'Choose a PIN that is not one digit repeated.';
  }
  var up = true, down = true;
  for (var i = 1; i < pin.length; i++) {
    final step = pin.codeUnitAt(i) - pin.codeUnitAt(i - 1);
    if (step != 1) up = false;
    if (step != -1) down = false;
  }
  if (up || down) return 'Choose a PIN that is not a run like 123456.';
  return null;
}

/// Choose a private PIN after signing in with one from operations.
///
/// Reached from sign-in or from a restored session whose PIN is still
/// temporary. The server refuses assigned work until this succeeds, so this
/// screen is the only way on, apart from signing out.
///
/// Nothing submits itself: a sixth digit is not a decision. A retry after an
/// unanswered request reuses the same key, so the server applies the change
/// once; changing what was typed starts a new request.
class PinSetupPage extends StatefulWidget {
  const PinSetupPage({
    super.key,
    required this.changePin,
    required this.onChanged,
    required this.onUncertain,
    required this.onSignOut,
    this.temporaryPin,
    this.saveForDriverCode,
  });

  /// The temporary PIN from sign-in, when this app still holds it. Null after
  /// a restored session, and the driver types it instead.
  final String? temporaryPin;

  /// Only supplied when the driver chose to remember this personal phone.
  final String? saveForDriverCode;

  final Future<void> Function({
    required String currentPin,
    required String newPin,
    required String idempotencyKey,
  })
  changePin;
  final Future<void> Function(String newPin) onChanged;
  final Future<void> Function() onUncertain;
  final Future<void> Function() onSignOut;

  @override
  State<PinSetupPage> createState() => _PinSetupPageState();
}

class _PinSetupPageState extends State<PinSetupPage> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _confirm = TextEditingController();
  bool _working = false;
  bool _saved = false;
  String? _error;
  bool _expired = false;
  String? _key;
  String? _keyFor;
  bool _uncertain = false;

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _confirm.dispose();
    super.dispose();
  }

  bool get _canSave => widget.saveForDriverCode?.trim().isNotEmpty == true;

  String get _currentPin => widget.temporaryPin ?? _current.text;

  /// A retry after no answer resends exactly what was sent, under the same
  /// key. If the first request went through, the server has already revoked
  /// this session and only that PIN works, so letting the driver edit it
  /// here would point them at a PIN that was never set. The fields stay
  /// locked until the server answers definitely.
  bool get _locked => _uncertain;

  Future<void> _submit() async {
    if (_working || _expired) return;
    FocusScope.of(context).unfocus();
    if (_locked) return _send();
    final problem = widget.temporaryPin == null && _current.text.length != 6
        ? 'Enter the six-digit temporary PIN from our team.'
        : pinProblem(_next.text) ??
              (_next.text != _confirm.text
                  ? 'The two new PINs do not match.'
                  : _next.text == _currentPin
                  ? 'Choose a PIN different from the temporary one.'
                  : null);
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    // Same typed values, same key: a retry after no answer is the same request.
    final fingerprint = '$_currentPin:${_next.text}';
    if (_keyFor != fingerprint) {
      _key = const Uuid().v4();
      _keyFor = fingerprint;
    }
    await _send();
  }

  /// A definite refusal proves the change did not apply: had it applied, the
  /// session would be revoked and this would be a 401. The PIN can be edited
  /// again.
  void _settled() => _uncertain = false;

  Future<void> _send() async {
    setState(() {
      _working = true;
      _error = null;
    });
    final newPin = _next.text;
    try {
      await widget.changePin(
        currentPin: _currentPin,
        newPin: newPin,
        idempotencyKey: _key!,
      );
      if (!mounted) return;
      TextInput.finishAutofillContext(shouldSave: _canSave);
      setState(() => _saved = true);
      _keyFor = null;
      _current.clear();
      _next.clear();
      _confirm.clear();
      await widget.onChanged(newPin);
    } on OfflineException {
      _uncertain = true;
      _fail(
        'No answer from Trotxi. The change may or may not have gone through. '
        'Retry when you have signal: it sends the same PIN again, which is safe.',
      );
    } on UnauthorizedException {
      // Only reachable once the session is gone. After an unanswered attempt
      // that means the change probably applied; otherwise it was revoked.
      if (_uncertain) {
        await widget.onUncertain();
      } else {
        _fail('Your session has ended. Sign in again with your temporary PIN.');
      }
    } on InvalidCredentialsException {
      _settled();
      _fail('The temporary PIN is not right. Check the email or ask our team.');
    } on CredentialLockedException catch (error) {
      _settled();
      final minutes = (error.retryAfter.inSeconds / 60).ceil();
      _fail(
        'Too many wrong PINs. Try again in $minutes '
        '${minutes == 1 ? 'minute' : 'minutes'}, or ask our team to unlock it.',
      );
    } on RateLimitException catch (error) {
      _fail(
        'Too many attempts. Wait ${error.retryAfter.inSeconds} seconds, then try again.',
      );
    } on ApiException catch (error) {
      // A 4xx is the server's answer; a 5xx says nothing about the outcome.
      if (error.statusCode >= 500 && error.statusCode < 600) {
        _uncertain = true;
        _fail(
          'No confirmed answer from Trotxi. The change may or may not have gone '
          'through. Retry when you have signal: it sends the same PIN again, '
          'which is safe.',
        );
        return;
      }
      if (error.statusCode >= 400 && error.statusCode < 500) _settled();
      if (error.code == 'temporary_pin_expired') {
        setState(() => _expired = true);
        _fail('Your temporary PIN has expired. Ask our team for a new one.');
        return;
      }
      _fail(error.message);
    } on TrotxiException catch (error) {
      _fail(error.message);
    }
  }

  void _fail(String message) {
    if (!mounted) return;
    setState(() {
      _working = false;
      _error = message;
    });
  }

  @override
  Widget build(BuildContext context) => AutofillGroup(
    onDisposeAction: AutofillContextAction.cancel,
    child: _buildForm(context),
  );

  Widget _buildForm(BuildContext context) {
    final colors = context.driverColors;
    final editable = !_working && !_expired && !_locked;
    return AuthLayout(
      title: 'Choose your PIN',
      subtitle:
          'Choose a private six-digit PIN to replace your temporary PIN. '
          'Our team cannot see it.',
      trailing: TextButton(
        onPressed: _working ? null : widget.onSignOut,
        child: Text(
          'Sign out',
          style: AppTypography.fieldLabel.copyWith(color: colors.textPrimary),
        ),
      ),
      pinnedAction: FilledButton(
        onPressed: _working || _expired ? null : _submit,
        style: authPrimaryButton(colors),
        child: _working
            ? SizedBox(
                height: 20,
                width: 20,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: colors.onAction,
                  semanticsLabel: _saved ? 'Signing you in' : 'Saving your PIN',
                ),
              )
            : AuthButtonLabel(_locked ? 'Retry saving this PIN' : 'Save PIN'),
      ),
      footer: [
        const DriverNote(
          title: 'After you save',
          body:
              'We’ll sign you in on this device with your new PIN and sign '
              'you out on all other devices.',
        ),
      ],
      children: [
        if (_canSave)
          CredentialUsername(
            label: 'Driver code',
            value: widget.saveForDriverCode!,
          ),
        if (widget.temporaryPin == null)
          _PinField(
            label: 'Temporary PIN',
            controller: _current,
            enabled: editable,
          ),
        _PinField(
          label: 'New PIN',
          controller: _next,
          enabled: editable,
          newPinAutofill: _canSave,
        ),
        _PinField(
          label: 'Confirm new PIN',
          controller: _confirm,
          newPinAutofill: _canSave,
          enabled: editable,
          onSubmitted: (_) => _submit(),
        ),
        if (_error != null)
          Semantics(
            liveRegion: true,
            child: Text(
              _error!,
              style: AppTypography.authRowDetail.copyWith(color: colors.danger),
            ),
          ),
      ],
    );
  }
}

class _PinField extends StatefulWidget {
  const _PinField({
    required this.label,
    required this.controller,
    required this.enabled,
    this.onSubmitted,
    this.newPinAutofill = false,
  });

  final String label;
  final TextEditingController controller;
  final bool enabled;
  final bool newPinAutofill;
  final ValueChanged<String>? onSubmitted;

  @override
  State<_PinField> createState() => _PinFieldState();
}

class _PinFieldState extends State<_PinField> {
  bool _visible = false;

  @override
  void didUpdateWidget(_PinField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!widget.enabled || widget.controller != oldWidget.controller) {
      _visible = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.space20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            widget.label,
            style: AppTypography.fieldLabel.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: AppSpacing.space8),
          TextField(
            key: ValueKey('pin-field:${widget.label}'),
            controller: widget.controller,
            autofillHints: widget.newPinAutofill
                ? const [AutofillHints.newPassword]
                : null,
            enabled: widget.enabled,
            obscureText: !_visible,
            keyboardType: TextInputType.number,
            onTapOutside: (_) => FocusScope.of(context).unfocus(),
            autocorrect: false,
            enableSuggestions: false,
            onSubmitted: widget.onSubmitted,
            style: AppTypography.fieldText.copyWith(
              color: colors.textPrimary,
              letterSpacing: _visible ? 2 : 4,
            ),
            inputFormatters: [
              FilteringTextInputFormatter.digitsOnly,
              LengthLimitingTextInputFormatter(6),
            ],
            decoration: InputDecoration(
              hintText: '•' * 6,
              semanticCounterText: widget.label,
              suffixIcon: IconButton(
                onPressed: widget.enabled
                    ? () => setState(() => _visible = !_visible)
                    : null,
                tooltip: '${_visible ? 'Hide' : 'Show'} ${widget.label}',
                icon: Icon(
                  _visible
                      ? Icons.visibility_off_outlined
                      : Icons.visibility_outlined,
                  size: 20,
                  color: colors.textSecondary,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
