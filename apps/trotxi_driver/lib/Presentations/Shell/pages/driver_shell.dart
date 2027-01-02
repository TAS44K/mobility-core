import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/state/loadable.dart';
import 'package:trotxi_driver/core/state/foreground_refresh.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/scan_page.dart';
import 'package:trotxi_driver/Presentations/Profile/pages/profile_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/manifest_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/run_page.dart';
import 'package:trotxi_driver/Presentations/Shell/widgets/driver_header.dart';
import 'package:trotxi_driver/Presentations/Shell/widgets/driver_nav.dart';
import 'package:trotxi_driver/Presentations/Today/pages/today_page.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/core/state/today_controller.dart';
import 'package:trotxi_driver/data/trips_repository.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';

/// The app's frame: identity header on top, the five-tab bar underneath.
///
/// The run controller survives tab switches. Only the visible tab is mounted
/// so leaving Scan releases its camera.
class DriverShell extends StatefulWidget {
  const DriverShell({super.key});

  @override
  State<DriverShell> createState() => _DriverShellState();
}

class _DriverShellState extends State<DriverShell> {
  String? _photoUrl;
  Object? _photoOwner;
  int _photoRevision = 0;
  TodayController? _boundBoard;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final owner = context.watch<SessionController>().session;
    if (!identical(owner, _photoOwner)) {
      _photoOwner = owner;
      _photoRevision++;
      _photoUrl = owner?.avatarUrl;
    }
  }

  ForegroundRefresh? _refresh;
  @override
  void initState() {
    super.initState();
    _refresh = ForegroundRefresh(
      () async {
        if (!mounted) return;
        await context.read<TodayController>().load();
      },
      interval: const Duration(seconds: 30),
      shouldRefresh: () =>
          mounted &&
          (ModalRoute.of(context)?.isCurrent ?? true) &&
          _tab != DriverTab.me &&
          (_run?.currentRun.isActive == true ||
              context.read<TodayController>().board.valueOrNull?.active !=
                  null),
    );
  }

  DriverTab _tab = DriverTab.today;

  /// One controller for the run the driver is on, shared by Trip, Scan and
  /// Manifest. Those three are views of the SAME run: giving each its own
  /// would have a boarding on one tab leave the other two showing a manifest
  /// from before it happened.
  RunController? _run;
  String? _runId;
  String? _scanRequest;

  void _select(DriverTab tab, DriverRun? run) {
    setState(() {
      _tab = tab;
      _scanRequest = tab == DriverTab.scan && run?.isActive == true
          ? run?.id
          : null;
    });
  }
  // Keep the filter and scroll offset only for the current run, never the
  // scanner or a previous assignment's passenger names.
  PageStorageBucket _manifest = PageStorageBucket();

  void _onRunChanged() {
    if (_run?.currentRun.isActive != true) _scanRequest = null;
    if (mounted) setState(() {});
  }

  void _disposeRun() {
    _boundBoard?.bindRun(null);
    _boundBoard = null;
    _run?.removeListener(_onRunChanged);
    _run?.dispose();
    _run = null;
    _runId = null;
    _manifest = PageStorageBucket();
  }

  /// Build or reuse the controller for whichever run is active.
  ///
  /// @param run - the active run, or null when none is.
  /// @returns the controller, or null when there is nothing to show.
  RunController? _controllerFor(DriverRun? run) {
    if (run == null) {
      _disposeRun();
      return null;
    }
    if (_runId != run.id) {
      _disposeRun();
      final controller = RunController(
        trips: context.read<TripsRepository>(),
        run: run,
      );
      // load() notifies synchronously before its first await. Start it before
      // subscribing so creating the controller during build cannot schedule a
      // setState inside that same build; later results and lifecycle changes
      // still rebuild the shell.
      _boundBoard = context.read<TodayController>()..bindRun(controller);
      controller.open();
      controller.addListener(_onRunChanged);
      _run = controller;
      _runId = run.id;
    }
    return _run;
  }

  @override
  void dispose() {
    _refresh?.dispose();
    _disposeRun();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final board = context.watch<TodayController>().board.valueOrNull;
    // Trip and Manifest follow whichever run the day leads with, started or
    // not. Scan needs one actually under way.
    final leading = board?.active ?? board?.next;
    if (_runId != null && _runId != leading?.id) {
      _scanRequest = null;
      _disposeRun();
    }
    // RunController owns the latest accepted start/complete response. Today is
    // a separate cached roster and can still say "scheduled" for a frame (or
    // until its next refresh), which previously left Scan disabled after the
    // driver had successfully started the trip.
    final observed = _runId == leading?.id ? _run?.currentRun : null;
    final isRunning = observed?.isActive ?? (board?.active != null);

    return Scaffold(
      backgroundColor: colors.page,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            if (_tab != DriverTab.me)
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1080),
                child: DriverHeader(
                  vehicleRegistration: leading?.vehicleRegistration,
                  photoUrl: _photoUrl,
                ),
              ),
            Expanded(
              child: Center(
                child: ConstrainedBox(
                  // Page 21 gives mount and tablet surfaces a deliberate
                  // working width. Without this, list rows and map controls
                  // drift to opposite edges of a 12-inch display.
                  constraints: const BoxConstraints(maxWidth: 1080),
                  child: _body(leading),
                ),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: DriverNav(
        current: _tab,
        hasRun: leading != null,
        canScan: isRunning,
        // The file's navigation rule, stated in as many words: "Trip retains a
        // live blue indicator during an active run even when another
        // destination is selected". A driver who has wandered to Manifest or Me
        // should be able to see at a glance that a run is still going.
        tripHasAlert: isRunning,
        onSelect: (tab) => _select(tab, observed ?? leading),
      ),
    );
  }

  Widget _body(DriverRun? leading) {
    if (_tab == DriverTab.today) {
      return TodayPage(
        onOpenLeadingTrip: () => setState(() => _tab = DriverTab.trip),
      );
    }
    if (_tab == DriverTab.me) {
      final revision = _photoRevision;
      return ProfilePage(
        onPhotoChanged: (url) {
          if (mounted && revision == _photoRevision) {
            ++_photoRevision;
            setState(() => _photoUrl = url);
          }
        },
      );
    }

    if (leading == null) {
      final board = context.watch<TodayController>().board;
      if (board.isInitialLoad) {
        return const Center(child: CircularProgressIndicator());
      }
      final failed = board is Failure<TodayBoard>;
      return _TabNotice(
        title: failed
            ? 'Could not check assignments'
            : switch (_tab) {
                DriverTab.scan => 'No trip to scan for',
                DriverTab.manifest => 'No rider list yet',
                _ => 'No upcoming trip',
              },
        detail: failed
            ? board.message
            : 'Your next assignment will appear here when dispatch adds it.',
        action: 'Refresh assignments',
        onPressed: context.read<TodayController>().load,
      );
    }

    final run = _controllerFor(leading)!;
    // A roster update alone must never switch on the camera.
    if (_tab == DriverTab.scan &&
        (!run.currentRun.isActive || _scanRequest != leading.id)) {
      final active = run.currentRun.isActive;
      return _TabNotice(
        title: active ? 'Ready to scan' : 'Scanning is off',
        detail: active
            ? 'Open the scanner for ${run.currentRun.routeName}.'
            : 'Start your assigned trip before scanning rider passes.',
        action: active ? 'Open scanner' : 'View trip',
        onPressed: () => _select(
          active ? DriverTab.scan : DriverTab.trip,
          run.currentRun,
        ),
      );
    }

    return ChangeNotifierProvider<RunController>.value(
      value: run,
      child: switch (_tab) {
        DriverTab.trip => RunPage(
          key: ValueKey('trip-${leading.id}'),
          run: leading,
          onScan: () => _select(DriverTab.scan, run.currentRun),
          onManifest: () => setState(() => _tab = DriverTab.manifest),
        ),
        DriverTab.scan => ScanPage(
          key: ValueKey('scan-${leading.id}'),
          runId: leading.id,
        ),
        _ => PageStorage(
          key: ObjectKey(_manifest),
          bucket: _manifest,
          child: const ManifestPage(key: PageStorageKey('passengers')),
        ),
      },
    );
  }
}

class _TabNotice extends StatelessWidget {
  const _TabNotice({
    required this.title,
    required this.detail,
    required this.action,
    required this.onPressed,
  });

  final String title;
  final String detail;
  final String action;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              title,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            Text(detail, textAlign: TextAlign.center),
            const SizedBox(height: 16),
            FilledButton(onPressed: onPressed, child: Text(action)),
          ],
        ),
      ),
    );
  }
}
