import 'dart:async';

import 'package:trotxi_client/biometric_unlock.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:trotxi_diagnostics/diagnostics.dart';
import 'package:trotxi_diagnostics/firebase_diagnostics.dart';
import 'package:trotxi_diagnostics/timing_interceptor.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/full_name_page.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:trotxi_commuter/Features/Onboarding/widgets/splash_view.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/onboard_page.dart';
import 'package:trotxi_commuter/Features/Home/pages/home_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_client/public_information.dart';
import 'package:trotxi_client/terms.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:trotxi_client/optional_service.dart';
import 'package:trotxi_client/mobile_build_config.dart';
import 'package:trotxi_commuter/core/Tokens/token_storage.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/cache/public_cache.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';
import 'package:trotxi_commuter/firebase_options.dart';

// Build inputs, never defaults: run with
// `--dart-define-from-file=config/staging.json` (or a production file).
const _apiBaseUrl = String.fromEnvironment('API_BASE_URL');
const _apiRealm = String.fromEnvironment('API_SESSION_REALM');

final trotxiClientProvider = Provider<CommuterApi>((ref) {
  throw UnimplementedError(
    'trotxiClientProvider has no default  override it in main() with '
    'trotxiClientProvider.overrideWithValue(client) before runApp().',
  );
});

Future<void> main() async {
  var launched = false;
  MobileDiagnostics? diagnostics;
  await runZonedGuarded(
    () async {
      WidgetsFlutterBinding.ensureInitialized();
      MobileBuildConfig.fromEnvironment.validate(
        release: kReleaseMode,
        app: 'trotxi_commuter',
      );
      TrotxiPublicInformation.ensureConfigured(release: kReleaseMode);
      final tokens = TokenStorage(baseUrl: _apiBaseUrl, realm: _apiRealm);
      final firebaseReady = await initializeOptionalService(() async {
        await Firebase.initializeApp(
          options: DefaultFirebaseOptions.currentPlatform,
        );
      });
      if (firebaseReady) {
        await initializeOptionalService(() async {
          diagnostics = startFirebaseDiagnostics(
            release: kReleaseMode,
            scope:
                '${const String.fromEnvironment('APP_ENVIRONMENT')}:${DefaultFirebaseOptions.currentPlatform.projectId}',
          );
        });
      }

      // Catch Flutter framework errors (widget build errors, layout errors, etc.)
      FlutterError.onError = (errorDetails) {
        if (kDebugMode) FlutterError.presentError(errorDetails);
        diagnostics?.report(
          errorDetails.exception,
          errorDetails.stack ?? StackTrace.empty,
          ErrorSource.framework,
        );
      };

      // Catch errors outside Flutter's error handling (async errors, isolate errors)
      PlatformDispatcher.instance.onError = (error, stack) {
        diagnostics?.report(error, stack, ErrorSource.platform, fatal: true);
        return true;
      };

      final package = await PackageInfo.fromPlatform();
      final platform = switch (defaultTargetPlatform) {
        TargetPlatform.iOS => 'ios',
        TargetPlatform.android => 'android',
        _ => throw UnsupportedError(
          'The commuter app requires iOS or Android.',
        ),
      };
      final metadata = wire.ClientMetadata(
        app: 'commuter',
        build: int.parse(package.buildNumber),
        platform: platform,
      );
      final transport = wire.TrotxiClientFactory.create(
        baseUrl: _apiBaseUrl,
        tokenStore: tokens,
        metadata: metadata,
      );
      final reporting = diagnostics;
      if (reporting != null) {
        transport.dio.interceptors.add(
          DiagnosticTimingInterceptor(reporting, apiOrigin: _apiBaseUrl),
        );
      }
      final client = CommuterApi(
        client: transport,
        store: tokens,
        metadata: metadata,
        publicCache: PublicCache(scope: _apiBaseUrl),
      );
      runApp(TrotxiCommuterApp(client: client));
      launched = true;
    },
    (error, stack) {
      diagnostics?.report(error, stack, ErrorSource.zone, fatal: true);
      if (!launched) {
        runApp(
          const MaterialApp(
            home: Scaffold(
              body: SafeArea(
                child: Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      'This build has missing or unapproved environment settings. Contact support.',
                      textAlign: TextAlign.center,
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      }
    },
  );
}

class TrotxiCommuterApp extends StatefulWidget {
  const TrotxiCommuterApp({super.key, required this.client});

  final CommuterApi client;

  @override
  State<TrotxiCommuterApp> createState() => _TrotxiCommuterAppState();
}

class _TrotxiCommuterAppState extends State<TrotxiCommuterApp>
    with WidgetsBindingObserver {
  /// Away for less than this and the access token is very likely still good.
  static const _revalidateAfter = Duration(minutes: 5);

  final _themeController = AppThemeController();
  GlobalKey<HomePageState> _homeKey = GlobalKey<HomePageState>();
  GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();
  GlobalKey<ScaffoldMessengerState> _scaffoldMessengerKey =
      GlobalKey<ScaffoldMessengerState>();
  late final CommuterNotifications _notifications = CommuterNotifications(
    api: widget.client,
    openInbox: _openInbox,
    showForegroundNotice: _showRideNotice,
    openRide: _openRide,
    showBusNearNotice: _showBusNearNotice,
  );
  DateTime? _pausedAt;
  bool _pendingInbox = false;
  bool _openingInbox = false;
  String? _boundOwner;
  late CommuterStage _boundStage;
  late bool _boundUpgrade;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _boundStage = widget.client.stage.value;
    _boundUpgrade = widget.client.upgradeRequired.value;
    widget.client.stage.addListener(_syncNotificationOwner);
    widget.client.identityRevision.addListener(_syncNotificationOwner);
    widget.client.upgradeRequired.addListener(_syncNotificationOwner);
    _notifications.start();
    unawaited(widget.client.load());
  }

  void _syncNotificationOwner() {
    final ready = widget.client.stage.value == CommuterStage.ready;
    final owner = ready ? widget.client.currentAccount?.id : null;
    final stage = widget.client.stage.value;
    final upgrade = widget.client.upgradeRequired.value;
    if (owner != _boundOwner ||
        stage != _boundStage ||
        upgrade != _boundUpgrade) {
      _boundOwner = owner;
      _boundStage = stage;
      _boundUpgrade = upgrade;
      _navigatorKey = GlobalKey<NavigatorState>();
      _homeKey = GlobalKey<HomePageState>();
      _scaffoldMessengerKey = GlobalKey<ScaffoldMessengerState>();
      _openingInbox = false;
    }
    _notifications.setOwner(owner);
    if (widget.client.stage.value == CommuterStage.signedOut) {
      _pendingInbox = false;
    } else if (ready && _pendingInbox) {
      _openInbox();
    }
  }

  void _openInbox() {
    if (widget.client.stage.value != CommuterStage.ready) {
      _pendingInbox = widget.client.stage.value == CommuterStage.loading;
      return;
    }
    final home = _homeKey.currentState;
    if (home == null || !home.navigationReady) {
      _pendingInbox = true;
      return;
    }
    _pendingInbox = false;
    if (_notifications.refreshOpenInbox() || _openingInbox) return;
    _openingInbox = true;
    unawaited(
      home.showInbox().whenComplete(() {
        if (mounted && identical(home, _homeKey.currentState)) {
          _openingInbox = false;
        }
      }),
    );
  }

  /// Home carries the live ride. A cold start already lands there.
  void _openRide() {
    if (widget.client.stage.value != CommuterStage.ready) return;
    widget.client.membershipRevision.value++;
    _homeKey.currentState?.showHome();
  }

  void _showBusNearNotice() {
    if (widget.client.stage.value != CommuterStage.ready) return;
    widget.client.membershipRevision.value++;
    _scaffoldMessengerKey.currentState?.showSnackBar(
      SnackBar(
        content: const Text('Your bus is close. Head to your pickup stop.'),
        action: SnackBarAction(label: 'Follow', onPressed: _openRide),
      ),
    );
  }

  void _showRideNotice() {
    final messenger = _scaffoldMessengerKey.currentState;
    if (messenger == null || widget.client.stage.value != CommuterStage.ready) {
      return;
    }
    // Ops allocation sends a ride alert. Refresh from the signed-in account,
    // never from the message payload.
    widget.client.membershipRevision.value++;
    messenger.showSnackBar(
      SnackBar(
        content: const Text('You have a new Trotxi update.'),
        action: SnackBarAction(label: 'View', onPressed: _openInbox),
      ),
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.client.stage.removeListener(_syncNotificationOwner);
    widget.client.identityRevision.removeListener(_syncNotificationOwner);
    widget.client.upgradeRequired.removeListener(_syncNotificationOwner);
    _notifications.dispose();
    _themeController.dispose();
    super.dispose();
  }

  /// A phone left idle keeps showing the last signed-in screen, and nothing on
  /// it asks the server anything. On return, make one authenticated call: if
  /// the session has expired the client refreshes, and when that fails it signs
  /// the rider out, which swaps this tree to the sign-in screen.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) {
      _pausedAt = DateTime.now();
    } else if (state == AppLifecycleState.resumed) {
      if (widget.client.stage.value == CommuterStage.ready) {
        unawaited(_notifications.sync());
      }
      final pausedAt = _pausedAt;
      _pausedAt = null;
      if (pausedAt != null &&
          DateTime.now().difference(pausedAt) >= _revalidateAfter &&
          widget.client.stage.value == CommuterStage.ready) {
        unawaited(
          widget.client.account().then<void>(
            (_) {},
            onError: (Object _) {
              // Offline or a transient failure: stay put. An expired session is
              // handled by the client itself, not here.
            },
          ),
        );
      }
    }
  }

  /// Riders accept the current Rider Terms at sign-up and again after every
  /// new version. Keyed to the signed-in account so a new rider is checked.
  Widget _riderTermsGate(Widget home) {
    final terms = TermsClient(
      client: widget.client.client,
      metadata: widget.client.metadata,
    );
    return TermsGate(
      key: ValueKey(widget.client.currentAccount?.id),
      load: terms.status,
      accept: terms.accept,
      termsName: 'Rider Terms',
      onReadTerms: (_) => launchUrl(
        TrotxiPublicInformation.terms,
        mode: LaunchMode.externalApplication,
      ),
      onSignOut: () async {
        await widget.client.signOut();
      },
      child: home,
    );
  }

  @override
  Widget build(BuildContext context) {
    // AppThemeControllerScope makes the controller reachable from anywhere
    // in the tree (e.g. the dark-mode toggle in ProfileTab); the
    // AnimatedBuilder re-renders MaterialApp itself whenever it changes,
    // since an InheritedWidget update alone wouldn't re-run this build.
    return AppThemeControllerScope(
      controller: _themeController,
      child: AnimatedBuilder(
        animation: Listenable.merge([
          _themeController,
          widget.client.stage,
          widget.client.identityRevision,
          widget.client.upgradeRequired,
        ]),
        builder: (context, _) => ProviderScope(
          key: ValueKey(
            '${widget.client.stage.value}:${widget.client.store.generation}:${widget.client.upgradeRequired.value}',
          ),
          overrides: [trotxiClientProvider.overrideWithValue(widget.client)],
          child: CommuterNotificationsScope(
            notifications: _notifications,
            child: MaterialApp(
              navigatorKey: _navigatorKey,
              scaffoldMessengerKey: _scaffoldMessengerKey,
              title: 'Trotxi',
              theme: AppTheme.lightTheme,
              darkTheme: AppTheme.darkTheme,
              themeMode: _themeController.themeMode,
              builder: (context, child) => BiometricUnlockGate(
                store: widget.client.store,
                signedIn:
                    widget.client.offlineStartup ||
                    widget.client.stage.value == CommuterStage.ready &&
                        widget
                                .client
                                .currentAccount
                                ?.phoneRegistrationPending !=
                            true &&
                        !widget.client.upgradeRequired.value,
                onSignOut: () async {
                  await widget.client.signOut();
                },
                child: child ?? const SizedBox.shrink(),
              ),
              home: widget.client.upgradeRequired.value
                  ? const PopScope(
                      canPop: false,
                      child: Scaffold(
                        body: SafeArea(
                          child: Center(
                            child: Text('Please update the app to continue.'),
                          ),
                        ),
                      ),
                    )
                  : switch (widget.client.stage.value) {
                      CommuterStage.loading => const Scaffold(
                        body: SplashView(),
                      ),
                      CommuterStage.signedOut => OnBoardPage(
                        client: widget.client,
                      ),
                      CommuterStage.ready =>
                        widget
                                    .client
                                    .currentAccount
                                    ?.phoneRegistrationPending ==
                                true
                            ? PhonePasswordPage(
                                client: widget.client,
                                resume: true,
                              )
                            : widget.client.currentAccount?.firstName == null ||
                                  widget.client.currentAccount?.lastName == null
                            ? FullNamePage(
                                client: widget.client,
                                requiredForSignup: true,
                              )
                            : _riderTermsGate(
                                HomePage(
                                  key: _homeKey,
                                  client: widget.client,
                                  onNavigationReady: () {
                                    if (_pendingInbox) _openInbox();
                                  },
                                ),
                              ),
                      CommuterStage.failed =>
                        widget.client.offlineStartup
                            ? OfflineBoardingPage(
                                client: widget.client,
                                onRetry: widget.client.load,
                              )
                            : Scaffold(
                                body: SafeArea(
                                  child: Center(
                                    child: Column(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Text(
                                          widget.client.startupError?.message ??
                                              'Could not restore your session.',
                                        ),
                                        TextButton(
                                          onPressed: widget.client.load,
                                          child: const Text('Try again'),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                    },
            ),
          ),
        ),
      ),
    );
  }
}
