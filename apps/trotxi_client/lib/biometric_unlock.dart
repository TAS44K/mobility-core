import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
    this.elapsed,
  });

  final ScopedTokenStore store;
  final bool signedIn;
  final Future<void> Function() onSignOut;
  final Widget child;
  final Future<bool> Function()? authenticate;
  @visibleForTesting
  final Duration Function()? elapsed;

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

  static const _privacy = MethodChannel('trotxi/session_privacy');
  static const _grace = Duration(minutes: 1);
  final _clock = Stopwatch()..start();
  Duration get _now => widget.elapsed?.call() ?? _clock.elapsed;
  Duration? _backgroundedAt;
  int? _lockVersion;
  int _interruption = 0;
  bool _covered = false;

  // Each OS records locks even while the Flutter engine is suspended. Read a
  // counter, not a consumable flag: a stale reply must not swallow a lock.
  Future<int?> _deviceLockVersion() async {
    try {
      return await _privacy
          .invokeMethod<int>('lockVersion')
          .timeout(const Duration(seconds: 2));
    } catch (_) {
      return null;
    }
  }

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
    _lockVersion = null;
    _backgroundedAt = null;
    _covered = false;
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
      // A device lock before a fresh credential sign-in is already covered.
      final version = enabled && !_locked ? await _deviceLockVersion() : null;
      if (!mounted || revision != _revision) return;
      setState(() {
        _lockVersion = version;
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
    if (!widget.signedIn || !_enabled) return;
    if (state == AppLifecycleState.resumed) {
      if (_covered) {
        unawaited(_checkReturn(_revision, _interruption));
      } else {
        _scheduleAutomaticUnlock();
      }
      return;
    }
    _interruption++;
    if (state == AppLifecycleState.paused) {
      _backgroundedAt ??= _now;
      // A cancelled prompt stays locked. A separate visit can retry once.
      if (_locked && !_busy) _automaticUnlockPending = true;
    }
    if (_locked || _covered) return;
    if (state == AppLifecycleState.inactive &&
        defaultTargetPlatform == TargetPlatform.android) {
      unawaited(_coverUnlessSplitScreen(_revision, _interruption));
    } else {
      setState(() => _covered = true);
    }
  }

  // In Android split screen, touching the other app only takes the focus.
  // Trotxi is still on show, so a driver using Maps must keep seeing the trip.
  // Leaving the screen altogether sends hidden and paused, which still cover.
  Future<void> _coverUnlessSplitScreen(int revision, int interruption) async {
    var splitScreen = false;
    try {
      splitScreen = await _privacy
              .invokeMethod<bool>('inSplitScreen')
              .timeout(const Duration(seconds: 2)) ??
          false;
    } catch (_) {
      // Cover when Android cannot say.
    }
    if (splitScreen ||
        !mounted ||
        revision != _revision ||
        interruption != _interruption ||
        _locked ||
        _covered ||
        WidgetsBinding.instance.lifecycleState != AppLifecycleState.inactive) {
      return;
    }
    setState(() => _covered = true);
  }

  Future<void> _checkReturn(int revision, int interruption) async {
    final version = await _deviceLockVersion();
    if (!mounted ||
        revision != _revision ||
        interruption != _interruption ||
        !_covered) return;
    final started = _backgroundedAt;
    final elapsed = started == null ? Duration.zero : _now - started;
    final requireUnlock = version == null ||
        version < 0 ||
        version != _lockVersion ||
        elapsed.isNegative ||
        elapsed >= _grace;
    setState(() {
      _covered = false;
      _backgroundedAt = null;
      _locked = requireUnlock;
      _automaticUnlockPending = requireUnlock;
    });
    _scheduleAutomaticUnlock();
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
    _backgroundedAt = null;
    var authenticated = false;
    int? version;
    try {
      authenticated = await _authenticate();
      if (authenticated && mounted && revision == _revision) {
        version = await _deviceLockVersion();
      }
    } catch (_) {
      // Cancellation, unavailable biometrics and OS errors all stay locked.
    }
    if (!mounted || revision != _revision) return;
    setState(() {
      _busy = false;
      // An in-flight authentication must not unlock a backgrounded app.
      _locked = !authenticated || _backgroundedAt != null;
      if (!_locked) _lockVersion = version;
      _backgroundedAt = null;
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
    int? version;
    try {
      if (enabled) {
        if (!await _authenticate()) {
          throw StateError('Biometrics are unavailable or cancelled');
        }
        if (!mounted || revision != _revision) return;
        version = await _deviceLockVersion();
        if (!mounted || revision != _revision) return;
        await widget.store.storage.write(_key, 'enabled');
      } else {
        await widget.store.storage.delete(_key);
      }
      if (!mounted || revision != _revision) return;
      setState(() {
        _enabled = enabled;
        _lockVersion = version;
        if (!enabled) {
          _covered = false;
          _backgroundedAt = null;
          _automaticUnlockPending = false;
          _locked = false;
        }
      });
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
    final covered = widget.signedIn && _covered;
    return _BiometricUnlockScope(
      enabled: _enabled,
      busy: _busy,
      error: _error,
      onChanged: _setEnabled,
      child: Stack(
        fit: StackFit.expand,
        children: [
          Offstage(
            offstage: locked || covered,
            child:
                ExcludeFocus(excluding: locked || covered, child: widget.child),
          ),
          if (covered)
            ColoredBox(color: Theme.of(context).scaffoldBackgroundColor)
          else if (locked)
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
