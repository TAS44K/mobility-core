import 'dart:async';

import 'package:flutter/material.dart';
import 'package:local_auth/local_auth.dart';

import 'scoped_token_store.dart';

/// Optional on-device lock around the app navigator. The signed-in session
/// still uses the usual token store, refresh and server-side revocation.
class BiometricUnlockGate extends StatefulWidget {
  const BiometricUnlockGate({
    super.key,
    required this.store,
    required this.signedIn,
    required this.onSignOut,
    required this.child,
    this.authenticate,
  });

  final ScopedTokenStore store;
  final bool signedIn;
  final Future<void> Function() onSignOut;
  final Widget child;
  final Future<bool> Function()? authenticate;

  @override
  State<BiometricUnlockGate> createState() => _BiometricUnlockGateState();
}

class _BiometricUnlockGateState extends State<BiometricUnlockGate>
    with WidgetsBindingObserver {
  late final _authentication = LocalAuthentication();
  bool _enabled = false;
  bool _locked = false;
  bool _busy = false;
  bool _automaticUnlockPending = false;
  bool _settingsReadFailed = false;
  String? _error;
  int _revision = 0;

  String get _key => '${widget.store.scope.storageKey}.biometric-unlock';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _sessionChanged();
  }

  @override
  void didUpdateWidget(BiometricUnlockGate oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.signedIn != widget.signedIn ||
        oldWidget.store != widget.store) {
      _sessionChanged();
    }
  }

  Future<void> _sessionChanged() async {
    final revision = ++_revision;
    _enabled = false;
    _busy = widget.signedIn;
    _automaticUnlockPending = false;
    _settingsReadFailed = false;
    _error = null;
    // A fresh sign-in already supplied the app credential. An app restart
    // restores an existing session without stepping through that screen.
    _locked = widget.signedIn && widget.store.generation == 0;
    if (!widget.signedIn) return;
    try {
      final enabled = await widget.store.storage.read(_key) == 'enabled';
      if (!mounted || revision != _revision) return;
      setState(() {
        _enabled = enabled;
        _busy = false;
        _locked = _locked && enabled;
        _automaticUnlockPending = _locked;
      });
      _scheduleAutomaticUnlock();
    } catch (_) {
      if (!mounted || revision != _revision) return;
      setState(() {
        _busy = false;
        _settingsReadFailed = true;
        _error = 'Could not read your device unlock settings.';
      });
    }
  }

  void _retrySettings() {
    if (_busy || !widget.signedIn) return;
    setState(() => _busy = true);
    unawaited(_sessionChanged());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused &&
        widget.signedIn &&
        _enabled &&
        !_busy) {
      setState(() {
        _locked = true;
        _automaticUnlockPending = true;
      });
    } else if (state == AppLifecycleState.resumed) {
      _scheduleAutomaticUnlock();
    }
  }

  void _scheduleAutomaticUnlock() {
    if (!_automaticUnlockPending) return;
    final revision = _revision;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final lifecycle = WidgetsBinding.instance.lifecycleState;
      if (!mounted ||
          revision != _revision ||
          !_automaticUnlockPending ||
          (lifecycle != null && lifecycle != AppLifecycleState.resumed)) {
        return;
      }
      // Run after the lock screen is mounted. A native biometric dialog can
      // itself make the app inactive/resumed; consume this attempt first so
      // cancelling it never opens another prompt automatically.
      _automaticUnlockPending = false;
      unawaited(_unlock());
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  Future<bool> _authenticate() async {
    final authenticate = widget.authenticate;
    if (authenticate != null) return authenticate();
    if ((await _authentication.getAvailableBiometrics()).isEmpty) return false;
    return _authentication.authenticate(
      localizedReason: 'Unlock Trotxi with your device biometrics',
      biometricOnly: true,
    );
  }

  Future<void> _unlock() async {
    if (_busy || !widget.signedIn || !_enabled || !_locked) return;
    _automaticUnlockPending = false;
    final revision = _revision;
    setState(() {
      _busy = true;
      _error = null;
    });
    var authenticated = false;
    try {
      authenticated = await _authenticate();
    } catch (_) {
      // Cancellation, unavailable biometrics and OS errors all stay locked.
    }
    if (!mounted || revision != _revision) return;
    setState(() {
      _busy = false;
      _locked = !authenticated;
      _error = authenticated ? null : 'Could not unlock. Try again or sign in.';
    });
  }

  Future<void> _setEnabled(bool enabled) async {
    if (_busy || !widget.signedIn) return;
    final revision = _revision;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (enabled) {
        if (!await _authenticate()) {
          throw StateError('Biometrics are unavailable or cancelled');
        }
        if (!mounted || revision != _revision) return;
        await widget.store.storage.write(_key, 'enabled');
      } else {
        await widget.store.storage.delete(_key);
      }
      if (!mounted || revision != _revision) return;
      setState(() => _enabled = enabled);
    } catch (_) {
      if (!mounted || revision != _revision) return;
      // Display the error where the setting is, within the app navigator.
      setState(
        () => _error = enabled
            ? 'Could not enable biometrics. Check your device settings and try again.'
            : 'Could not turn off biometric unlock. Try again.',
      );
    } finally {
      if (mounted && revision == _revision) setState(() => _busy = false);
    }
  }

  Future<void> _signOut() async {
    if (_busy) return;
    final revision = _revision;
    setState(() => _busy = true);
    try {
      await widget.onSignOut();
    } catch (_) {
      if (mounted && revision == _revision) {
        setState(() => _error = 'Could not sign out. Please try again.');
      }
    } finally {
      if (mounted && revision == _revision) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final locked = widget.signedIn && _locked;
    return _BiometricUnlockScope(
      enabled: _enabled,
      busy: _busy,
      error: _error,
      onChanged: _setEnabled,
      child: Stack(
        fit: StackFit.expand,
        children: [
          Offstage(
            offstage: locked,
            child: ExcludeFocus(excluding: locked, child: widget.child),
          ),
          if (locked)
            Scaffold(
              body: SafeArea(
                child: Center(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.fingerprint, size: 48),
                        const SizedBox(height: 16),
                        Text(
                          'Unlock Trotxi',
                          style: Theme.of(context).textTheme.headlineSmall,
                        ),
                        const SizedBox(height: 16),
                        if (_error != null) Text(_error!),
                        FilledButton(
                          onPressed: _busy
                              ? null
                              : _settingsReadFailed
                                  ? _retrySettings
                                  : _unlock,
                          child: Text(_settingsReadFailed
                              ? 'Retry unlock settings'
                              : 'Use biometrics'),
                        ),
                        TextButton(
                          onPressed: _busy ? null : _signOut,
                          child: const Text('Sign in again'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class BiometricUnlockSetting extends StatelessWidget {
  const BiometricUnlockSetting({super.key});

  @override
  Widget build(BuildContext context) {
    final scope =
        context.dependOnInheritedWidgetOfExactType<_BiometricUnlockScope>();
    if (scope == null) return const SizedBox.shrink();
    return SwitchListTile(
      secondary: const Icon(Icons.fingerprint),
      title: const Text('Biometric unlock'),
      subtitle: Text(
        scope.error ?? 'Use face recognition or fingerprint on this device',
      ),
      value: scope.enabled,
      onChanged: scope.busy ? null : scope.onChanged,
    );
  }
}

class _BiometricUnlockScope extends InheritedWidget {
  const _BiometricUnlockScope({
    required this.enabled,
    required this.busy,
    required this.error,
    required this.onChanged,
    required super.child,
  });

  final bool enabled;
  final bool busy;
  final String? error;
  final ValueChanged<bool> onChanged;

  @override
  bool updateShouldNotify(_BiometricUnlockScope oldWidget) =>
      enabled != oldWidget.enabled ||
      busy != oldWidget.busy ||
      error != oldWidget.error;
}
