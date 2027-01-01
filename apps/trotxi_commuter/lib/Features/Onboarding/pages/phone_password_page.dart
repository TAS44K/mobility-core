import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:trotxi_client/credential_username.dart';
import 'package:trotxi_client/mobile_build_config.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/auth/password_policy.dart';
import 'package:trotxi_commuter/core/auth/password_strength_meter.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/public_information_links.dart';
import 'package:trotxi_commuter/core/widgets/terms_acceptance.dart';
import 'package:trotxi_client/public_information.dart';
import 'package:trotxi_client/trotxi_client.dart'
    show InvalidCredentialsException;

enum _Step {
  signIn,
  signUp,
  credentials,
  code,
  finish,
  reset,
  resetCode,
  resetEmail,
}

/// The app never persists passwords. Only a successful sign-in or registration
/// may offer credentials to the system password manager.
class PhonePasswordPage extends StatefulWidget {
  const PhonePasswordPage({
    super.key,
    required this.client,
    this.signup = false,
    this.resume = false,
  });

  final CommuterApi client;
  final bool signup;
  final bool resume;

  @override
  State<PhonePasswordPage> createState() => _PhonePasswordPageState();
}

class _PhonePasswordPageState extends State<PhonePasswordPage> {
  final _form = GlobalKey<FormState>();
  final _first = TextEditingController();
  final _last = TextEditingController();
  final _other = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  final _code = TextEditingController();
  late _Step _step = widget.resume
      ? _Step.finish
      : widget.signup
      ? _Step.signUp
      : _Step.signIn;
  bool _busy = false;
  bool _savePassword = false;
  bool _showPassword = false;
  bool _acceptedTerms = false;
  String? _error;
  String? _message;
  String? _challengeId;
  String? _challengePhone;
  DateTime? _expiresAt;

  /// The server's limits on one code: how long it lasts, and wrong guesses.
  static const _codeLifetime = Duration(minutes: 5);
  static const _maxWrongCodes = 5;
  int _wrongCodes = 0;
  DateTime? _resendAt;
  Timer? _ticker;

  @override
  void initState() {
    super.initState();
    _password.addListener(_refreshPasswordStrength);
    _confirm.addListener(_refreshPasswordStrength);
  }

  void _refreshPasswordStrength() {
    if (mounted &&
        (_step == _Step.credentials ||
            _step == _Step.finish ||
            _step == _Step.resetCode)) {
      setState(() {});
    }
  }

  int get _wait =>
      ((_resendAt?.difference(DateTime.now()).inSeconds ?? 0)).clamp(0, 60);

  @override
  void dispose() {
    _ticker?.cancel();
    _password.removeListener(_refreshPasswordStrength);
    _confirm.removeListener(_refreshPasswordStrength);
    for (final controller in [
      _first,
      _last,
      _other,
      _phone,
      _email,
      _password,
      _confirm,
      _code,
    ]) {
      controller.dispose();
    }
    super.dispose();
  }

  void _change(_Step step) {
    TextInput.finishAutofillContext(shouldSave: false);
    setState(() {
      _step = step;
      _savePassword = false;
      _error = null;
      _message = null;
      _password.clear();
      _confirm.clear();
      if (step == _Step.signIn) _acceptedTerms = false;
    });
  }

  void _showStep(_Step step) {
    setState(() {
      _step = step;
      _error = null;
      _message = null;
    });
  }

  Future<void> _back() async {
    if (_busy) return;
    switch (_step) {
      case _Step.credentials:
        TextInput.finishAutofillContext(shouldSave: false);
        _showStep(_Step.signUp);
        return;
      case _Step.code:
        _showStep(_Step.credentials);
        return;
      case _Step.reset:
        _change(_Step.signIn);
        return;
      case _Step.resetCode:
      case _Step.resetEmail:
        _change(_Step.reset);
        return;
      case _Step.finish:
        await widget.client.auth.signOut();
        if (mounted && Navigator.of(context).canPop()) {
          Navigator.of(context).pop();
        }
        return;
      case _Step.signIn:
        if (Navigator.of(context).canPop()) Navigator.of(context).pop();
        return;
      case _Step.signUp:
        if (!widget.signup) {
          _change(_Step.signIn);
          return;
        }
        if (Navigator.of(context).canPop()) Navigator.of(context).pop();
        return;
    }
  }

  Future<void> _sendCode() async {
    if (_busy) return;
    if (_wait > 0 && _challengePhone == _phone.text.trim()) {
      setState(
        () => _error = 'Wait $_wait seconds before asking for another code.',
      );
      return;
    }
    final next = _step == _Step.reset || _step == _Step.resetCode
        ? _Step.resetCode
        : _Step.code;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final challenge = await widget.client.requestPhoneCode(
        _phone.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _challengeId = challenge.challengeId;
        _challengePhone = _phone.text.trim();
        // Counted from here, since this phone's clock may be wrong.
        _expiresAt = DateTime.now().add(_codeLifetime);
        _wrongCodes = 0;
        _resendAt = DateTime.now().add(
          Duration(seconds: challenge.resendAfterSeconds),
        );
        _step = next;
        _code.clear();
      });
      _ticker ??= Timer.periodic(const Duration(seconds: 1), (_) {
        final now = DateTime.now();
        if (!mounted ||
            (!now.isBefore(_expiresAt!) && !now.isBefore(_resendAt!))) {
          _ticker?.cancel();
          _ticker = null;
        }
        if (mounted && (ModalRoute.of(context)?.isCurrent ?? true)) {
          setState(() {});
        }
      });
    } on TrotxiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not send a code. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // Only the production app owns the commuter.trotxi.com credential scope.
  bool get _canSaveOnIOS {
    final production = mobileEnvironmentPolicies['production']!;
    final scope = widget.client.store.scope;
    return defaultTargetPlatform == TargetPlatform.iOS &&
        scope.baseUrl == production.apiOrigin &&
        scope.realm == production.realm;
  }

  Future<void> _signIn() async {
    final phone = _phone.text.trim();
    final password = _password.text;
    final useIOS = _canSaveOnIOS;
    final save = _savePassword;
    await widget.client.signInPhonePassword(phone, password);
    if (!mounted || widget.client.stage.value != CommuterStage.ready) return;

    // Keep AutoFill suggestions, but never ask two providers to save, or
    // allow form disposal to override the rider's choice.
    TextInput.finishAutofillContext(shouldSave: !useIOS);
    if (useIOS && save) {
      unawaited(_saveOnIOS(phone, password));
    }
  }

  Future<void> _saveOnIOS(String phone, String password) async {
    try {
      await const MethodChannel(
        'trotxi/rider_password',
      ).invokeMethod<void>('save', {'username': phone, 'password': password});
    } on PlatformException {
      // Optional. Never log credentials or turn a declined save into a login error.
    } on MissingPluginException {
      // A host without the iOS bridge must not repeat authentication.
    }
  }

  Future<void> _submit() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
      _message = null;
    });
    try {
      switch (_step) {
        case _Step.signIn:
          await _signIn();
          break;
        case _Step.signUp:
          _showStep(_Step.credentials);
          break;
        case _Step.credentials:
          // Keep the details in memory. Create the account only after the SMS
          // challenge succeeds, and reuse a valid challenge after navigating back.
          if (_codeStillValid) {
            _showStep(_Step.code);
            break;
          }
          setState(() => _busy = false);
          await _sendCode();
          return;
        case _Step.code:
          if (_codeExpired) {
            setState(() => _error = 'This code expired. Request a new one.');
            return;
          }
          final account = await widget.client.verifyPhone(
            _challengeId!,
            _code.text,
          );
          if (account.phoneRegistrationPending != true) {
            await widget.client.auth.signOut();
            if (mounted) _showExistingAccount();
            return;
          }
          await _finishRegistration(account.phone ?? _challengePhone);
          break;
        case _Step.finish:
          await _finishRegistration(widget.client.currentAccount?.phone);
          break;
        case _Step.reset:
          // Another send is refused for a minute, so reuse a live code.
          if (_codeStillValid) {
            _showStep(_Step.resetCode);
            break;
          }
          setState(() => _busy = false);
          await _sendCode();
          return;
        case _Step.resetCode:
          if (_codeExpired) {
            setState(() => _error = 'This code expired. Request a new one.');
            return;
          }
          await _resetPassword();
          break;
        case _Step.resetEmail:
          final message = await widget.client.auth.requestPasswordReset(
            _email.text.trim(),
          );
          if (mounted) setState(() => _message = message);
          break;
      }
    } on TrotxiException catch (error) {
      if (mounted) {
        if (_step == _Step.code &&
            error is ApiException &&
            error.code == 'password_required') {
          _showExistingAccount();
        } else if (_step == _Step.resetCode &&
            error is ApiException &&
            error.code == 'phone_password_not_set') {
          _change(_Step.reset);
          setState(() {
            _challengeId = null;
            _error = error.message;
          });
        } else if ((_step == _Step.code || _step == _Step.resetCode) &&
            error is InvalidCredentialsException &&
            ++_wrongCodes >= _maxWrongCodes) {
          // The server refuses this code from now on, even if typed correctly.
          setState(() {
            _challengeId = null;
            _error = 'Too many wrong codes. Request a new one.';
          });
        } else {
          setState(() => _error = error.message);
        }
      }
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Could not connect. Please try again.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  bool get _codeExpired =>
      _challengeId == null ||
      (_expiresAt != null && !DateTime.now().isBefore(_expiresAt!));

  /// A code sent to the number now in the field that can still be entered.
  bool get _codeStillValid =>
      !_codeExpired && _challengePhone == _phone.text.trim();

  Future<void> _resetPassword() async {
    // The code belongs to this number, whatever the field holds by now.
    final phone = _challengePhone!;
    await widget.client.auth.resetPhonePassword(
      challengeId: _challengeId!,
      code: _code.text,
      password: _password.text,
    );
    _challengeId = null;
    if (mounted) TextInput.finishAutofillContext();
    try {
      await widget.client.signInPhonePassword(phone, _password.text);
    } catch (_) {
      // The new password is saved. Only the sign-in after it failed.
      if (!mounted) return;
      setState(() {
        _step = _Step.signIn;
        _password.clear();
        _confirm.clear();
        _message = 'Password changed. Sign in with your new password.';
      });
    }
  }

  void _showExistingAccount() {
    TextInput.finishAutofillContext(shouldSave: false);
    setState(() {
      _step = _Step.signIn;
      _challengeId = null;
      _challengePhone = null;
      _code.clear();
      _password.clear();
      _confirm.clear();
      _error =
          'This number already has an account. Sign in with your password.';
    });
  }

  Future<void> _finishRegistration(String? phone) async {
    try {
      final signedIn = await widget.client.finishPhoneRegistration(
        phone: phone,
        firstName: _first.text.trim(),
        lastName: _last.text.trim(),
        otherNames: _other.text.trim().isEmpty ? null : _other.text.trim(),
        email: _email.text.trim(),
        password: _password.text,
        acceptedTerms: _acceptedTerms,
        termsVersion: TrotxiPublicInformation.currentTermsVersion,
        onRegistered: () {
          if (mounted) {
            TextInput.finishAutofillContext(
              shouldSave: phone?.isNotEmpty == true,
            );
          }
        },
      );
      if (!mounted || signedIn) return;
      setState(() {
        _step = _Step.signIn;
        _phone.text = phone ?? _phone.text;
        _password.clear();
        _confirm.clear();
        _message =
            'Account created. Sign in with your phone and password. Check your email to verify your contact address.';
      });
    } on TrotxiException {
      if (mounted) setState(() => _step = _Step.finish);
      rethrow;
    }
  }

  String? _required(String? value) =>
      value == null || value.trim().isEmpty ? 'Required' : null;

  String? _phoneCheck(String? value) {
    final phone = (value ?? '').replaceAll(RegExp(r'[ ()-]'), '');
    return RegExp(r'^(0[25]\d{8}|\+?233[25]\d{8})$').hasMatch(phone)
        ? null
        : 'Enter a Ghana mobile number, such as 0241234567 or +233241234567.';
  }

  String? _emailCheck(String? value) =>
      RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(value?.trim() ?? '')
      ? null
      : 'Enter a valid email address.';

  Widget _input(
    String label,
    TextEditingController controller, {
    String? Function(String?)? validator,
    TextInputType? keyboard,
    bool secret = false,
    int? maxLength,
  }) {
    final colors = context.appColors;
    final hint = switch (label) {
      'First name' => 'e.g. Ama',
      'Last name' => 'Family name',
      'Other names (optional)' => 'Middle name, if any',
      'Phone number' => '024 123 4567',
      'Email' => 'name@example.com',
      'Six-digit code' => '000000',
      _ => null,
    };
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: BorderSide(color: colors.borderSubtle),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: TextFormField(
        // Steps keep their text, but start with a clean validation state.
        key: ValueKey((
          secret && _step == _Step.code ? _Step.credentials : _step,
          label,
        )),
        readOnly: secret && _step == _Step.code,
        controller: controller,
        autovalidateMode: AutovalidateMode.onUserInteractionIfError,
        enabled: !_busy,
        keyboardType: keyboard,
        autofocus: label == 'Six-digit code',
        textCapitalization:
            label == 'First name' ||
                label == 'Last name' ||
                label == 'Other names (optional)'
            ? TextCapitalization.words
            : TextCapitalization.none,
        textInputAction:
            (label == 'Six-digit code' && _step == _Step.code) ||
                label == 'Confirm password' ||
                (_step == _Step.signIn && label == 'Password')
            ? TextInputAction.done
            : TextInputAction.next,
        inputFormatters: label == 'Six-digit code'
            ? [FilteringTextInputFormatter.digitsOnly]
            : null,
        validator: validator,
        maxLength: maxLength,
        obscureText: secret && !_showPassword,
        enableSuggestions: !secret,
        autocorrect: !secret,
        autofillHints: switch (label) {
          'Phone number' =>
            _step == _Step.signIn
                ? const [AutofillHints.username]
                : const [AutofillHints.telephoneNumber],
          'Email' => const [AutofillHints.email],
          'Password' =>
            _step == _Step.signIn
                ? const [AutofillHints.password]
                : const [AutofillHints.newPassword],
          'Confirm password' => const [AutofillHints.newPassword],
          'Six-digit code' => const [AutofillHints.oneTimeCode],
          'First name' => const [AutofillHints.givenName],
          'Last name' => const [AutofillHints.familyName],
          _ => null,
        },
        decoration: InputDecoration(
          labelText: label,
          hintText: hint,
          floatingLabelBehavior: FloatingLabelBehavior.always,
          counterText: '',
          filled: true,
          fillColor: colors.surfaceElevated,
          contentPadding: const EdgeInsets.symmetric(
            horizontal: 18,
            vertical: 18,
          ),
          border: border,
          enabledBorder: border,
          focusedBorder: border.copyWith(
            borderSide: BorderSide(
              color: colors.actionPrimaryDefault,
              width: 2,
            ),
          ),
          errorBorder: border.copyWith(
            borderSide: BorderSide(color: colors.error),
          ),
          focusedErrorBorder: border.copyWith(
            borderSide: BorderSide(color: colors.error, width: 2),
          ),
          suffixIcon: secret
              ? IconButton(
                  tooltip: _showPassword ? 'Hide password' : 'Show password',
                  onPressed: () =>
                      setState(() => _showPassword = !_showPassword),
                  icon: Icon(
                    _showPassword ? Icons.visibility_off : Icons.visibility,
                  ),
                )
              : null,
        ),
      ),
    );
  }

  // Keep the credential clients in the same autofill group until verification
  // succeeds, even when the keyboard moves to the one-time code.
  Widget _registrationCredentials() => Visibility(
    key: const ValueKey('registration-credentials'),
    visible: _step != _Step.code,
    maintainState: true,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CredentialUsername(
          label: 'Phone number',
          value: widget.client.currentAccount?.phone ?? _phone.text.trim(),
        ),
        const SizedBox(height: 16),
        _input(
          'Password',
          _password,
          secret: true,
          maxLength: 128,
          validator: validateNewPassword,
        ),
        PasswordStrengthMeter(password: _password.text),
        _input(
          'Confirm password',
          _confirm,
          secret: true,
          maxLength: 128,
          validator: (value) =>
              value == _password.text ? null : 'Passwords do not match.',
        ),
      ],
    ),
  );

  Widget _codeInput() => _input(
    'Six-digit code',
    _code,
    validator: (value) => RegExp(r'^\d{6}$').hasMatch(value ?? '')
        ? null
        : 'Enter the six-digit code.',
    keyboard: TextInputType.number,
    maxLength: 6,
  );

  Widget _signupProgress(BuildContext context) {
    final colors = context.appColors;
    final current = switch (_step) {
      _Step.signUp => 0,
      _Step.credentials || _Step.finish => 1,
      _Step.code => 2,
      _ => 0,
    };
    const labels = ['Your details', 'Password', 'Phone verification'];
    return Padding(
      padding: const EdgeInsets.only(bottom: 28),
      child: Column(
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 16,
            runSpacing: 4,
            children: [
              Text(
                'STEP ${current + 1} OF 3',
                style: AppTypography.caption.copyWith(
                  color: colors.actionSecondary,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1,
                ),
              ),
              Text(
                labels[current],
                style: AppTypography.caption.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              for (var i = 0; i < labels.length; i++) ...[
                if (i > 0) const SizedBox(width: 6),
                Expanded(
                  child: LinearProgressIndicator(
                    value: i <= current ? 1 : 0,
                    color: colors.actionPrimaryDefault,
                    backgroundColor: colors.borderSubtle,
                    minHeight: 4,
                    borderRadius: BorderRadius.circular(5),
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final brightness = Theme.of(context).brightness;
    final title = switch (_step) {
      _Step.signIn => 'Sign in',
      _Step.signUp || _Step.credentials || _Step.finish => 'Create account',
      _Step.code => 'Verify your phone',
      _Step.reset || _Step.resetCode || _Step.resetEmail => 'Reset password',
    };
    final heading = switch (_step) {
      _Step.signIn => 'Welcome back.',
      _Step.signUp => 'Let’s get to know you.',
      _Step.credentials => 'Keep your account yours.',
      _Step.code => 'Check your messages.',
      _Step.finish => 'Finish your account',
      _Step.reset => 'Let’s get you back in.',
      _Step.resetCode => 'Choose a new password.',
      _Step.resetEmail => 'Reset by email.',
    };
    final action = switch (_step) {
      _Step.signIn => 'Sign in',
      _Step.signUp => 'Continue',
      _Step.credentials => 'Send verification code',
      _Step.code => 'Verify and create account',
      _Step.finish => 'Complete signup',
      _Step.reset => 'Send code',
      _Step.resetCode => 'Change password',
      _Step.resetEmail => 'Send reset link',
    };
    return PopScope(
      canPop:
          !_busy &&
          !widget.resume &&
          (_step == _Step.signIn || (_step == _Step.signUp && widget.signup)),
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: Scaffold(
        backgroundColor: AppPrimitiveColors.authPage(brightness),
        appBar: AppBar(
          backgroundColor: AppPrimitiveColors.authPage(brightness),
          scrolledUnderElevation: 0,
          title: Text(title),
          leading: IconButton(
            tooltip: 'Back',
            icon: const Icon(Icons.arrow_back),
            onPressed: _busy ? null : _back,
          ),
        ),
        body: SafeArea(
          child: Form(
            key: _form,
            autovalidateMode: AutovalidateMode.disabled,
            child: AutofillGroup(
              onDisposeAction: AutofillContextAction.cancel,
              child: Column(
                children: [
                  Expanded(
                    child: ListView(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 24,
                        vertical: 20,
                      ),
                      children: [
                        Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 520),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                if (_step == _Step.signUp ||
                                    _step == _Step.credentials ||
                                    _step == _Step.code ||
                                    _step == _Step.finish)
                                  _signupProgress(context),
                                Text(
                                  heading,
                                  style: AppTypography.heading1.copyWith(
                                    color: colors.textPrimary,
                                    letterSpacing: -0.9,
                                  ),
                                ),
                                const SizedBox(height: 10),
                                Text(
                                  switch (_step) {
                                    _Step.signIn =>
                                      'Sign in to your Trotxi account.',
                                    _Step.signUp =>
                                      'Your full name helps us identify you on your rides.',
                                    _Step.credentials =>
                                      'Choose a password you don’t use elsewhere.',
                                    _Step.code =>
                                      'Enter the six-digit code we sent to ${_phone.text.trim()}.',
                                    _Step.finish =>
                                      'Phone verified. Complete your details to finish signup.',
                                    _Step.reset =>
                                      'We’ll text a six-digit code to the number you sign in with.',
                                    _Step.resetCode =>
                                      'Enter the code we sent to ${_phone.text.trim()}.',
                                    _Step.resetEmail =>
                                      'We can only email an address you have verified. If nothing arrives, go back and use your phone.',
                                  },
                                  style: AppTypography.body.copyWith(
                                    color: colors.textSecondary,
                                    height: 1.5,
                                  ),
                                ),
                                const SizedBox(height: 28),
                                if (_step == _Step.signUp ||
                                    _step == _Step.finish) ...[
                                  LayoutBuilder(
                                    builder: (context, constraints) {
                                      final fields = [
                                        _input(
                                          'First name',
                                          _first,
                                          validator: _required,
                                        ),
                                        _input(
                                          'Last name',
                                          _last,
                                          validator: _required,
                                        ),
                                      ];
                                      if (constraints.maxWidth < 330 ||
                                          MediaQuery.textScalerOf(
                                                context,
                                              ).scale(16) >
                                              20) {
                                        return Column(children: fields);
                                      }
                                      return Row(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Expanded(child: fields[0]),
                                          const SizedBox(width: 12),
                                          Expanded(child: fields[1]),
                                        ],
                                      );
                                    },
                                  ),
                                  _input('Other names (optional)', _other),
                                ],
                                if (_step == _Step.signIn ||
                                    _step == _Step.signUp ||
                                    _step == _Step.reset)
                                  _input(
                                    'Phone number',
                                    _phone,
                                    validator: _phoneCheck,
                                    keyboard: TextInputType.phone,
                                    maxLength: 16,
                                  ),
                                if (_step == _Step.signUp ||
                                    _step == _Step.finish ||
                                    _step == _Step.resetEmail)
                                  _input(
                                    'Email',
                                    _email,
                                    validator: _emailCheck,
                                    keyboard: TextInputType.emailAddress,
                                  ),
                                if (_step == _Step.signIn)
                                  _input(
                                    'Password',
                                    _password,
                                    secret: true,
                                    maxLength: 128,
                                    validator: _required,
                                  ),
                                if (_step == _Step.resetCode) _codeInput(),
                                if (_step == _Step.credentials ||
                                    _step == _Step.code ||
                                    _step == _Step.finish ||
                                    _step == _Step.resetCode)
                                  _registrationCredentials(),
                                if ((_step == _Step.credentials ||
                                        _step == _Step.finish ||
                                        _step == _Step.resetCode) &&
                                    _confirm.text.isNotEmpty)
                                  Padding(
                                    padding: const EdgeInsets.only(bottom: 12),
                                    child: Text(
                                      _confirm.text == _password.text
                                          ? 'Passwords match'
                                          : 'Passwords do not match yet',
                                      style: AppTypography.caption.copyWith(
                                        color: _confirm.text == _password.text
                                            ? colors.actionSecondary
                                            : colors.textSecondary,
                                      ),
                                    ),
                                  ),
                                if (_step == _Step.credentials ||
                                    _step == _Step.finish) ...[
                                  TermsAcceptance(
                                    accepted: _acceptedTerms,
                                    onChanged: (value) =>
                                        setState(() => _acceptedTerms = value),
                                  ),
                                  const SizedBox(height: 12),
                                ],
                                if (_step == _Step.code) _codeInput(),
                                if (_error != null) ...[
                                  Semantics(
                                    liveRegion: true,
                                    child: Card(
                                      color: colors.error.withValues(
                                        alpha: 0.10,
                                      ),
                                      child: Padding(
                                        padding: const EdgeInsets.all(12),
                                        child: Text(
                                          _error!,
                                          style: TextStyle(color: colors.error),
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 12),
                                ],
                                if (_message != null) ...[
                                  Semantics(
                                    liveRegion: true,
                                    child: Text(
                                      _message!,
                                      style: TextStyle(
                                        color: colors.actionSecondary,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 12),
                                ],
                                if (_step == _Step.code ||
                                    _step == _Step.resetCode) ...[
                                  TextButton(
                                    onPressed: _busy || _wait > 0
                                        ? null
                                        : _sendCode,
                                    child: Text(
                                      _wait > 0
                                          ? 'Resend in ${_wait}s'
                                          : 'Resend code',
                                    ),
                                  ),
                                  TextButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _step == _Step.resetCode
                                              ? _change(_Step.reset)
                                              : _showStep(_Step.signUp),
                                    child: const Text('Change phone number'),
                                  ),
                                ],
                                if (_step == _Step.signIn) ...[
                                  if (_canSaveOnIOS)
                                    CheckboxListTile(
                                      contentPadding: EdgeInsets.zero,
                                      controlAffinity:
                                          ListTileControlAffinity.leading,
                                      title: const Text(
                                        'Save password on this iPhone',
                                      ),
                                      value: _savePassword,
                                      onChanged: _busy
                                          ? null
                                          : (value) => setState(
                                              () =>
                                                  _savePassword = value == true,
                                            ),
                                    ),
                                  Align(
                                    alignment: Alignment.centerRight,
                                    child: TextButton(
                                      onPressed: _busy
                                          ? null
                                          : () => _change(_Step.reset),
                                      child: const Text('Forgot password?'),
                                    ),
                                  ),
                                ] else if (_step == _Step.reset ||
                                    _step == _Step.resetEmail) ...[
                                  TextButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _change(
                                            _step == _Step.reset
                                                ? _Step.resetEmail
                                                : _Step.reset,
                                          ),
                                    child: Text(
                                      _step == _Step.reset
                                          ? 'Use my verified email instead'
                                          : 'Use my phone instead',
                                    ),
                                  ),
                                  TextButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _change(_Step.signIn),
                                    child: const Text('Back to sign in'),
                                  ),
                                ],
                                if (_step == _Step.signUp ||
                                    _step == _Step.finish) ...[
                                  Text(
                                    'Your email is used for updates and account recovery.',
                                    textAlign: TextAlign.center,
                                    style: AppTypography.caption.copyWith(
                                      color: colors.textSecondary,
                                    ),
                                  ),
                                  if (_step == _Step.signUp)
                                    const PublicInformationLinks(
                                      showDeletion: false,
                                      showTerms: false,
                                    ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.fromLTRB(24, 12, 24, 16),
                    decoration: BoxDecoration(
                      color: AppPrimitiveColors.authPage(brightness),
                      border: Border(
                        top: BorderSide(color: colors.borderSubtle),
                      ),
                    ),
                    child: Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 520),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            SizedBox(
                              width: double.infinity,
                              height: 56,
                              child: FilledButton(
                                onPressed:
                                    _busy ||
                                        ((_step == _Step.credentials ||
                                                _step == _Step.finish) &&
                                            (!_acceptedTerms ||
                                                validateNewPassword(
                                                      _password.text,
                                                    ) !=
                                                    null ||
                                                _confirm.text !=
                                                    _password.text))
                                    ? null
                                    : _submit,
                                child: Text(_busy ? 'Please wait…' : action),
                              ),
                            ),
                            if (_step == _Step.signIn ||
                                _step == _Step.signUp) ...[
                              const SizedBox(height: 4),
                              TextButton(
                                onPressed: _busy
                                    ? null
                                    : () => _change(
                                        _step == _Step.signIn
                                            ? _Step.signUp
                                            : _Step.signIn,
                                      ),
                                child: Text(
                                  _step == _Step.signIn
                                      ? 'New to Trotxi? Create an account'
                                      : 'Already have an account? Sign in',
                                ),
                              ),
                            ],
                          ],
                        ),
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
}
