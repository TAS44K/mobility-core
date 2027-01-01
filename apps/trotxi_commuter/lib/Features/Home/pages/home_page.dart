import 'package:trotxi_client/mobile_design.dart';
import '../widgets/commuter_skeleton.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/notifications_inbox_page.dart';
import 'package:dio/dio.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/trip_tracking_page.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/Features/Home/models/home_ride_lifecycle_state.dart';
import 'package:trotxi_commuter/Features/Home/widgets/BottomNavigation/commuter_navigation.dart';
import 'package:trotxi_commuter/Features/Search/commuter_search.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/home_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/help_support_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/reservation_trips_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/published_routes_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/wallet_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';

/// An [IndexedStack] replacement that only builds a child the first time
/// its index becomes active, instead of building all children up front.
///
/// Once a child has been built it stays mounted (like a normal
/// [IndexedStack]), so switching tabs away and back preserves its state
/// (including any data it has already fetched) without needing
/// [AutomaticKeepAliveClientMixin].
class LazyIndexedStack extends StatefulWidget {
  const LazyIndexedStack({
    super.key,
    required this.index,
    required this.children,
  });

  final int index;
  final List<Widget> children;

  @override
  State<LazyIndexedStack> createState() => _LazyIndexedStackState();
}

class _LazyIndexedStackState extends State<LazyIndexedStack> {
  final Set<int> _builtIndices = {};

  @override
  void initState() {
    super.initState();
    _builtIndices.add(widget.index);
  }

  @override
  void didUpdateWidget(covariant LazyIndexedStack oldWidget) {
    super.didUpdateWidget(oldWidget);
    _builtIndices.add(widget.index);
  }

  @override
  Widget build(BuildContext context) {
    return IndexedStack(
      index: widget.index,
      children: List.generate(widget.children.length, (i) {
        return _builtIndices.contains(i)
            ? widget.children[i]
            : const SizedBox.shrink();
      }),
    );
  }
}

class HomePage extends StatefulWidget {
  const HomePage({
    super.key,
    required this.client,
    this.mapBuilder = buildTripMap,
    this.onNavigationReady,
    this.now = DateTime.now,
  });
  final CommuterApi client;
  final TripMapBuilder mapBuilder;
  final VoidCallback? onNavigationReady;
  final DateTime Function() now;

  @override
  State<HomePage> createState() => HomePageState();
}

class HomePageState extends State<HomePage> {
  // Pages are indexed in the same order as CommuterDestination.values:
  // 0 = home, 1 = trips, 2 = wallet, 3 = profile.
  CommuterDestination _selected = CommuterDestination.home;

  final _journeys = GlobalKey<NavigatorState>();
  final _routes = _CommuterRoutes();
  bool get navigationReady => _journeys.currentState != null;
  Account? _userData;
  bool _loadingUser = true;
  TrotxiException? _activeError;

  @override
  void initState() {
    super.initState();
    _fetchCurrentUser(restored: widget.client.currentAccount);
  }

  /// Safely extracts custom [TrotxiException] from Dio wrappers
  TrotxiException _parseError(Object e) {
    if (e is DioException && e.error is TrotxiException) {
      return e.error as TrotxiException;
    }
    if (e is TrotxiException) {
      return e;
    }
    return const ApiException(0, 'Could not load your account. Please retry.');
  }

  Future<void> _fetchCurrentUser({Account? restored}) async {
    setState(() {
      _loadingUser = true;
      _activeError = null;
    });

    try {
      final generation = widget.client.sessionGeneration;
      final account = restored ?? await widget.client.account();
      widget.client.ensureSession(generation);

      if (!mounted) return;
      setState(() {
        _userData = account;
        _loadingUser = false;
      });
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) widget.onNavigationReady?.call();
      });
    } catch (e) {
      if (!mounted) return;
      final parsedError = _parseError(e);

      setState(() {
        _activeError = parsedError;
        _loadingUser = false;
      });

      debugPrint('Error fetching user data: $parsedError');
    }
  }

  Future<void> _handleUnauthorized() async {
    try {
      await widget.client.signOut();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not clear the local session. Please retry.'),
          ),
        );
      }
    }
  }

  void _goToDestination(CommuterDestination destination) {
    if (!_routes.canNavigate) return;
    _journeys.currentState?.popUntil(
      (route) =>
          route.isFirst || route.popDisposition == RoutePopDisposition.doNotPop,
    );
    if (_journeys.currentState?.canPop() == true) return;
    setState(() => _selected = destination);
  }

  /// Pass is no longer a persistent bottom-nav tab (CommuterDestination has
  /// no slot for it), so it's opened as a pushed screen instead.
  Future<void> showInbox() async {
    if (!_routes.canNavigate) return;
    await _journeys.currentState?.push(
      MaterialPageRoute<void>(
        builder: (_) => NotificationsInboxPage(client: widget.client),
      ),
    );
  }

  void showHome() => _goToDestination(CommuterDestination.home);

  void _showBoardingPass() {
    _journeys.currentState?.push(
      MaterialPageRoute(builder: (context) => PassTab(client: widget.client)),
    );
  }

  void _showRoutes() {
    _journeys.currentState?.push(
      MaterialPageRoute(builder: (_) => RoutesPage(client: widget.client)),
    );
  }

  void _showSupport() {
    _journeys.currentState?.push(
      MaterialPageRoute(builder: (_) => HelpSupportPage(client: widget.client)),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_loadingUser) {
      return Scaffold(
        body: SafeArea(
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 512),
              child: const SingleChildScrollView(
                padding: EdgeInsets.symmetric(
                  horizontal: AppSpacing.phoneEdge,
                  vertical: 12,
                ),
                child: CommuterSkeleton.home(),
              ),
            ),
          ),
        ),
      );
    }

    if (_activeError is OfflineException) {
      return Scaffold(
        body: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(
                  Icons.wifi_off_rounded,
                  size: 64,
                  color: AppColors.textsecondary,
                ),
                const SizedBox(height: 16),
                const Text(
                  'No Connection',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Text(
                  _activeError!.message,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: AppColors.textsecondary),
                ),
                const SizedBox(height: 24),
                if (_activeError is OfflineException)
                  SavedBoardingButton(client: widget.client),
                ElevatedButton.icon(
                  onPressed: _fetchCurrentUser,
                  icon: const Icon(Icons.refresh),
                  label: const Text('Try Again'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    // 3. Session Expired / Unauthorized State
    if (_activeError is UnauthorizedException) {
      return Scaffold(
        body: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(
                  Icons.lock_clock_outlined,
                  size: 64,
                  color: Colors.orange,
                ),
                const SizedBox(height: 16),
                const Text(
                  'Session Expired',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Text(
                  _activeError!.message,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: AppColors.textsecondary),
                ),
                const SizedBox(height: 24),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: _handleUnauthorized,
                    child: const Text('Go to Login'),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    // 4. Rate Limit (429) State
    if (_activeError is RateLimitException) {
      final rateErr = _activeError as RateLimitException;
      return Scaffold(
        body: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(
                  Icons.speed_rounded,
                  size: 64,
                  color: AppColors.primary,
                ),
                const SizedBox(height: 16),
                const Text(
                  'Too Many Requests',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Text(
                  '${rateErr.message} Please wait ${rateErr.retryAfter.inSeconds}s.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: AppColors.textsecondary),
                ),
                const SizedBox(height: 24),
                ElevatedButton(
                  onPressed: _fetchCurrentUser,
                  child: const Text('Retry Again Later'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    if (_userData == null) {
      return Scaffold(
        body: Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Text('Something went wrong.'),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _fetchCurrentUser,
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    // 5. Success State — _userData is guaranteed non-null past this point,
    // so it's safe to build tabs that require it (HomeTab).
    final userData = _userData!;

    // Order matches CommuterDestination.values: home, trips, wallet, profile.
    final pages = [
      HomeTab(
        client: widget.client,
        mapBuilder: widget.mapBuilder,
        now: widget.now,
        isActive:
            _selected == CommuterDestination.home &&
            (ModalRoute.isCurrentOf(context) ?? true),
        userData: userData,
        onShowBoardingPass: _showBoardingPass,
        onShowTrips: () => _goToDestination(CommuterDestination.trips),
        onShowRoutes: _showRoutes,
        onShowWallet: () => _goToDestination(CommuterDestination.wallet),
        onShowSupport: _showSupport,
      ),
      ReservationTripsTab(
        client: widget.client,
        isActive:
            _selected == CommuterDestination.trips &&
            (ModalRoute.isCurrentOf(context) ?? true),
        mapBuilder: widget.mapBuilder,
      ),
      WalletTab(client: widget.client),
      ProfileTab(client: widget.client),
    ];

    return CommuterShellScope(
      visible: ModalRoute.isCurrentOf(context) ?? true,
      onInbox: showInbox,
      onHome: showHome,
      child: Scaffold(
        // Every persistent destination owns the same Figma root header. Keeping
        // it inside each scroll view prevents the old logo bar from doubling the
        // page title and keeps the bell/theme actions aligned across tabs.
        // None of the 4 tabs hosts a TextField directly (edits happen in
        // pushed pages/dialogs, which have their own Scaffolds), so this
        // Scaffold never needs to shrink for the keyboard — and a stuck/
        // phantom bottom inset (seen on some OEM ROMs after a dialog's
        // keyboard closes) must not squash the dock up the screen either.
        resizeToAvoidBottomInset: false,
        body: NavigatorPopHandler<Object?>(
          onPopWithResult: (result) => _journeys.currentState?.maybePop(result),
          child: Navigator(
            key: _journeys,
            observers: [_routes],
            pages: [
              MaterialPage<void>(
                key: const ValueKey('commuter-tabs'),
                child: LazyIndexedStack(
                  index: _selected.index,
                  children: pages,
                ),
              ),
            ],
            onDidRemovePage: (_) {},
          ),
        ),
        bottomNavigationBar: CommuterNavigation(
          selected: _selected,
          onDestinationSelected: _goToDestination,
          onSearch: () {
            if (!_routes.canNavigate) return;
            showCommuterSearch(
              _journeys.currentState!.overlay!.context,
              client: widget.client,
              onDestination: _goToDestination,
            );
          },
        ),
      ),
    );
  }
}

class _CommuterRoutes extends NavigatorObserver {
  Route<dynamic>? _top;
  bool get canNavigate =>
      _top != null &&
      _top is! PopupRoute &&
      _top!.popDisposition != RoutePopDisposition.doNotPop;
  @override
  void didChangeTop(
    Route<dynamic> topRoute,
    Route<dynamic>? previousTopRoute,
  ) => _top = topRoute;
}
