import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/state/foreground_refresh.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/Presentations/Readiness/pages/device_readiness_page.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/board_by_code_page.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/scan_page.dart';
import 'package:trotxi_driver/Presentations/Completion/pages/end_run_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/manifest_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/location_connectivity_page.dart';
import 'package:trotxi_driver/Presentations/Run/widgets/pre_trip.dart';
import 'package:trotxi_driver/Presentations/Run/widgets/run_map.dart';
import 'package:trotxi_driver/core/widgets/driver_chip.dart';
import 'package:trotxi_driver/core/widgets/driver_tiles.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/loadable.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/data/route_map_repository.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:trotxi_driver/data/position_publisher.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// A run's screen (prototype frames 19 to 24).
///
/// One screen across the run's whole life rather than one per state. The
/// prototype draws pre-trip, active, arrived and ready-to-depart as separate
/// frames, but they are the same layout with a different call to action, and
/// splitting them would mean a driver navigating between screens to do the one
/// thing the run needs next.
class RunPage extends StatefulWidget {
  const RunPage({super.key, required this.run, this.onScan, this.onManifest});

  final DriverRun run;
  final VoidCallback? onScan;
  final VoidCallback? onManifest;

  @override
  State<RunPage> createState() => _RunPageState();
}

class _RunPageState extends State<RunPage> {
  /// The API's distance and ETA to each stop still ahead (design page 10).
  /// Null until the run reports a position, which is most of a run's first
  /// minutes and every run in a dead zone.
  final _liveFix = ValueNotifier<VehicleFix?>(null);
  VehicleFix? get _fix => _liveFix.value;
  MaterialPageRoute<void>? _mapRoute;
  int _fixRevision = 0;
  bool _active = false;

  /// The corridor's stops with their coordinates, for handing one to the
  /// phone's navigation app. Cached for the session by the repository.
  final _shape = ValueNotifier<RouteShape?>(null);
  ForegroundRefresh? _refresh;

  @override
  void initState() {
    super.initState();
    _refresh = ForegroundRefresh(
      _loadFix,
      shouldRefresh: () =>
          mounted &&
          (_mapRoute?.isCurrent == true ||
              ((ModalRoute.of(context)?.isCurrent ?? true) &&
                  TickerMode.getValuesNotifier(context).value.enabled)) &&
          context.read<RunController>().currentRun.isActive,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted) return;
      await context.read<RunController>().open();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Starting a trip reuses this page. Make directions available immediately
    // on that transition as well as on a cold open.
    final active =
        Provider.of<RunController>(context).detail.valueOrNull?.run.isActive ==
        true;
    if (active && !_active) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _loadFix());
    }
    _active = active;
  }

  @override
  void dispose() {
    _refresh?.dispose();
    _liveFix.dispose();
    _shape.dispose();
    super.dispose();
  }

  /// Read the vehicle's position for its stop ETAs.
  ///
  /// This is the screen's only live read. The map uses the phone's existing
  /// GPS stream, while stop ETAs retain the server's route-based calculation.
  Future<void> _loadFix() async {
    if (!mounted) return;
    final revision = ++_fixRevision;
    final run = context.read<RunController>().detail.valueOrNull?.run;
    if (run == null || !run.isActive) {
      if (_fix != null) setState(() => _liveFix.value = null);
      return;
    }
    final maps = context.read<RouteMapRepository>();
    bool current() =>
        mounted &&
        revision == _fixRevision &&
        context.read<RunController>().currentRun.id == run.id &&
        context.read<RunController>().currentRun.isActive;

    // The stop coordinates belong to this trip's fixed pattern. A slow or
    // unavailable GPS feed must not prevent the driver opening directions.
    Future<void> loadStops() async {
      if (_shape.value != null) return;
      try {
        final shape = await maps.shapeFor(run.id);
        if (current()) setState(() => _shape.value = shape);
      } on TrotxiException {
        // Never substitute coordinates from another journey. Retry on refresh.
      }
    }

    Future<void> loadPosition() async {
      VehicleFix? fix;
      try {
        fix = await maps.vehicleOn(run.id);
      } on TrotxiException {
        // Clear an estimate we can no longer verify.
      }
      if (current()) setState(() => _liveFix.value = fix);
    }

    await Future.wait([loadStops(), loadPosition()]);
  }

  MappedStop? _mappedStop(int seq) =>
      _shape.value?.stops.where((stop) => stop.seq == seq).firstOrNull;

  Future<void> _navigateTo(BuildContext context, MappedStop stop) async {
    final coordinates = '${stop.position.latitude},${stop.position.longitude}';
    final apple = Theme.of(context).platform == TargetPlatform.iOS;
    final destinations = apple
        ? [
            Uri.parse('maps://?daddr=$coordinates&dirflg=d'),
            Uri.https('maps.apple.com', '/', {
              'daddr': coordinates,
              'dirflg': 'd',
            }),
          ]
        : [
            Uri.parse(
              'geo:$coordinates?q=$coordinates(${Uri.encodeComponent(stop.name)})',
            ),
            Uri.https('www.google.com', '/maps/dir/', {
              'api': '1',
              'destination': coordinates,
              'travelmode': 'driving',
            }),
          ];
    // Android package visibility can hide an installed handler from a preflight.
    for (final target in destinations) {
      if (!mounted || !context.mounted) return;
      try {
        if (await launchUrl(target, mode: LaunchMode.externalApplication)) {
          return;
        }
      } on Exception {
        // A missing or unavailable handler can throw instead of returning false.
      }
    }
    if (!mounted || !context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          'Could not open maps for ${stop.name}. Search for the stop in your maps app.',
        ),
      ),
    );
  }

  /// Explicit retry after readiness or pull-to-refresh. The session/trip
  /// controller owns startup and shutdown, not this page's dispose callback.
  Future<void> _syncPublishing() async {
    final run = context.read<RunController>().detail.valueOrNull?.run;
    if (run == null || !run.isActive) return;
    final positions = context.read<PositionPublisher>();
    if (positions.runId == run.id) {
      await positions.start(run.id);
    }
  }

  /// Push a screen that normally lives as a shell tab.
  ///
  /// The Scaffold is not decoration. Manifest and Scan are written as tabs —
  /// bare ListViews, because the shell owns the header and nav bar — so pushed
  /// as a plain route they have no Material ancestor, and the manifest's search
  /// field threw "No Material widget found" the moment it built. That made the
  /// Manifest button on this screen a crash rather than a screen.
  ///
  /// [title] is null for a page that brings its own Scaffold, so it does not
  /// end up with two app bars, and empty for one that prints its own heading —
  /// the manifest says "Passenger manifest" in the body already, and repeating
  /// it in the bar is a stutter that costs a line of a small screen.
  ///
  /// @param context - the navigator's context.
  /// @param controller - the run, provided to the pushed page.
  /// @param page - the screen to open.
  /// @param title - app-bar title; empty for chrome only, null for a page that
  ///   already has its own Scaffold.
  void _open(
    BuildContext context,
    RunController controller,
    Widget page, {
    String? title,
  }) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChangeNotifierProvider.value(
          value: controller,
          child: title == null
              ? page
              : Scaffold(
                  appBar: AppBar(title: title.isEmpty ? null : Text(title)),
                  body: SafeArea(child: page),
                ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final controller = context.watch<RunController>();
    final detail = controller.detail;

    // A tab on the shell, which already owns the header and the nav bar.
    return RefreshIndicator(
      onRefresh: () async {
        await controller.load();
        if (!mounted) return;
        await _syncPublishing();
        if (!mounted) return;
        await _loadFix();
      },
      child: detail.isInitialLoad
          ? const Center(child: CircularProgressIndicator())
          : _body(context, controller, detail, colors),
    );
  }

  Widget _body(
    BuildContext context,
    RunController controller,
    Loadable<RunDetail> detail,
    AppColors colors,
  ) {
    final data = detail.valueOrNull;
    if (data == null) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.space24),
        children: [
          Text(
            detail is Failure<RunDetail>
                ? detail.message
                : 'Could not load this trip.',
            textAlign: TextAlign.center,
            style: AppTypography.body.copyWith(color: colors.textSecondary),
          ),
        ],
      );
    }

    final run = data.run;
    final nextSeq = data.nextArrival?.seq;
    return ListView(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.space16,
        vertical: AppSpacing.space8,
      ),
      children: [
        if (detail is Failure<RunDetail>) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.space12),
            decoration: BoxDecoration(
              color: colors.surface,
              borderRadius: AppRadii.circular(AppRadii.md),
              border: Border.all(color: colors.warning),
            ),
            child: Text(
              detail.message,
              style: AppTypography.bodySmall.copyWith(
                color: colors.textSecondary,
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.space16),
        ],

        // Before departure the screen is page 08, not a quieter page 09.
        // The driver is confirming an assignment they have not started, so the
        // run leads as a filled summary and the check under it says what that
        // confirmation rests on. Once the run is active the same space has to
        // carry what is happening now, and the hero takes over.
        if (!run.isActive) ...[
          Text(
            'Pre-trip check',
            style: AppTypography.heading2.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: AppSpacing.space2),
          Text(
            'Confirm the trip is ready before departure',
            style: AppTypography.screenContext.copyWith(
              color: colors.textSecondary,
            ),
          ),
          const SizedBox(height: AppSpacing.space12),
          TripSummary(data: data),
          const SizedBox(height: AppSpacing.space12),
          ReadinessCard(data: data),
          const SizedBox(height: AppSpacing.space12),
          Text(
            'Location is checked before starting. Sharing begins with the trip.',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
        ] else ...[
          Text(
            'Active trip',
            style: AppTypography.title.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: AppSpacing.space12),
          // The Active Trip Hero (Components / Active Trip Hero): one dominant
          // operating surface that answers what the driver must do next. The
          // earlier build spread these parts down a flat list, which is the same
          // information and a different screen.
          Container(
            padding: const EdgeInsets.all(AppSpacing.space16),
            decoration: BoxDecoration(
              color: colors.surface,
              borderRadius: AppRadii.circular(AppRadii.hero),
              border: Border.all(color: colors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${CorridorTime.hhmm(run.scheduledAt)} ${run.routeName}',
                            style: AppTypography.runTitle.copyWith(
                              color: colors.textPrimary,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.space4),
                          Text(
                            // "GT 4821-22 · ACTIVE RUN" in the file. The plate is
                            // dropped rather than invented when no vehicle is
                            // assigned yet.
                            [
                              if (data.vehicleRegistration != null)
                                data.vehicleRegistration!,
                              _runState(run),
                            ].join(' · '),
                            style: AppTypography.caption.copyWith(
                              color: colors.textSecondary,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: AppSpacing.space8),
                    DriverChip(
                      // Short in the chip, long in the caption — which is how the
                      // file has it: "ACTIVE" beside "GT 4821-22 · ACTIVE RUN".
                      label: _chipLabel(run),
                      status: switch (run.status) {
                        RunStatus.active => DriverStatus.active,
                        RunStatus.completed => DriverStatus.boarded,
                        RunStatus.cancelled => DriverStatus.error,
                        RunStatus.scheduled => DriverStatus.neutral,
                      },
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _RunPair(
                  minimumWidth: MediaQuery.textScalerOf(context).scale(28) * 8,
                  first: DriverStatTile(
                    label: 'Boarded',
                    value: '${data.boarded} / ${data.ceiling}',
                    caption: data.hasCapacity
                        ? '${data.waiting.length} remaining · seats'
                        : '${data.waiting.length} remaining',
                    tone: data.boarded >= data.ceiling && data.ceiling > 0
                        ? colors.success
                        : null,
                  ),
                  second: DriverStatTile(
                    label: 'Stop',
                    value:
                        '${data.currentStopNumber ?? 0} of ${data.stops.length}',
                    caption: _stopCaption(data),
                  ),
                ),

                if (run.isActive && data.stops.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.space12),
                  _nextStopCard(context, controller, data),
                ],

                // Boarding is only offered on a run actually under way. Scanning
                // riders onto a trip nobody has started produces boardings
                // against a run with no GPS trace and no start time, which is the
                // state the lifecycle refuses to complete.
                if (run.isActive) ...[
                  const SizedBox(height: AppSpacing.space12),
                  _RunPair(
                    minimumWidth:
                        MediaQuery.textScalerOf(context).scale(16) * 17,
                    first: FilledButton(
                      onPressed:
                          widget.onScan ??
                          () => _open(
                            context,
                            controller,
                            ScanPage(runId: run.id),
                            title: 'Scan a pass',
                          ),
                      style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(53),
                        shape: RoundedRectangleBorder(
                          borderRadius: AppRadii.circular(AppRadii.full),
                        ),
                      ),
                      child: const Text('SCAN RIDER'),
                    ),
                    second: OutlinedButton(
                      onPressed:
                          widget.onManifest ??
                          () => _open(
                            context,
                            controller,
                            const ManifestPage(),
                            title: '',
                          ),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size.fromHeight(53),
                        shape: RoundedRectangleBorder(
                          borderRadius: AppRadii.circular(AppRadii.full),
                        ),
                      ),
                      child: const Text('RIDERS'),
                    ),
                  ),
                ] else ...[
                  const SizedBox(height: AppSpacing.space12),
                  OutlinedButton.icon(
                    onPressed: () => _open(
                      context,
                      controller,
                      const ManifestPage(),
                      title: '',
                    ),
                    icon: const Icon(Icons.people_outline),
                    label: Text('Riders (${data.waiting.length} waiting)'),
                  ),
                ],

                if (run.isActive) ...[
                  const SizedBox(height: 8),
                  LayoutBuilder(
                    builder: (context, constraints) {
                      final code = TextButton.icon(
                        onPressed: () => _open(
                          context,
                          controller,
                          BoardByCodePage(runId: run.id),
                        ),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                          minimumSize: const Size(0, 48),
                          textStyle: AppTypography.label.copyWith(fontSize: 13),
                        ),
                        icon: const Icon(Icons.dialpad, size: 18),
                        label: const Text('Board by code'),
                      );
                      final gps = Consumer<PositionPublisher>(
                        builder: (_, positions, _) => Semantics(
                          button: true,
                          label: 'Open location and connectivity details',
                          child: InkWell(
                            borderRadius: AppRadii.circular(AppRadii.indicator),
                            onTap: () => Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) =>
                                    LocationConnectivityPage(run: run),
                              ),
                            ),
                            child: GpsIndicator(
                              compact: true,
                              state: _gpsState(positions),
                              detail: _gpsDetail(positions),
                            ),
                          ),
                        ),
                      );
                      if (constraints.maxWidth < 300 ||
                          MediaQuery.textScalerOf(context).scale(14) > 18) {
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [code, gps],
                        );
                      }
                      return Row(
                        children: [
                          Expanded(child: code),
                          const SizedBox(width: 8),
                          Expanded(child: gps),
                        ],
                      );
                    },
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.space12),
          OverflowBar(
            alignment: MainAxisAlignment.spaceBetween,
            overflowAlignment: OverflowBarAlignment.start,
            children: [
              Text(
                'Live route map',
                style: AppTypography.label.copyWith(color: colors.textPrimary),
              ),
              TextButton(
                onPressed: () => _openMap(context, run),
                child: const Text('Tap to expand'),
              ),
            ],
          ),
          RunMap(
            routeId: run.routeId,
            runId: run.id,
            isActive: true,
            height: 180,
            onExpand: () => _openMap(context, run),
          ),
        ],

        const SizedBox(height: AppSpacing.space16),

        _PrimaryAction(
          controller: controller,
          run: run,
          onChanged: _syncPublishing,
        ),

        const SizedBox(height: AppSpacing.space16),
        // The file's stop-sequence card (design page 10): the whole corridor in
        // one panel rather than a bare list under a caption, so the three
        // states read as one thing a driver scans down.
        Container(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.space8,
            AppSpacing.space16,
            AppSpacing.space8,
            AppSpacing.space8,
          ),
          decoration: BoxDecoration(
            color: colors.field,
            borderRadius: AppRadii.circular(AppRadii.xl),
            border: Border.all(color: colors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.space10,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Stop sequence',
                      style: AppTypography.label.copyWith(
                        fontSize: 15,
                        color: colors.textPrimary,
                      ),
                    ),
                    if (run.isActive && data.stops.isNotEmpty)
                      Text(
                        data.currentStopName == null
                            ? 'Tap one when you reach it'
                            : 'At ${data.currentStopName}',
                        style: AppTypography.tileCaption.copyWith(
                          fontSize: 12,
                          color: colors.textSecondary,
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.space8),
              if (data.stops.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(AppSpacing.space10),
                  child: Text(
                    'Stops have not been added to this route yet.',
                    style: AppTypography.bodySmall.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
                )
              else
                for (final (index, stop) in data.stops.indexed)
                  _StopRow(
                    seq: index + 1,
                    name: stop.name,
                    eta: _etaFor(stop.seq),
                    people: data.peopleAt(stop),
                    // Passed rather than "done": the driver said they reached
                    // stop 4, which means 1 to 3 are behind them.
                    passed:
                        data.currentStopNumber != null &&
                        index + 1 < data.currentStopNumber!,
                    current: data.currentStopSeq == stop.seq,
                    next: nextSeq == stop.seq,
                    // Only on a run that is under way. Reporting arrivals on a
                    // trip nobody has started would record progress along a
                    // route the van is not on.
                    onArrive: run.isActive && !controller.isTransitioning
                        ? () => _arrive(context, controller, stop.seq)
                        : null,
                    colors: colors,
                  ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.space24),
      ],
    );
  }

  /// This stop's figure from the API, or null when it is behind the van or the
  /// run has reported nothing.
  ///
  /// @param seq - the stop's one-based position.
  /// @returns the ETA, or null.
  StopEta? _etaFor(int seq) {
    for (final eta in _fix?.etas ?? const <StopEta>[]) {
      if (eta.seq == seq) return eta;
    }
    return null;
  }

  /// The run's state in the words the file uses on the hero's second line.
  ///
  /// @param run - the run.
  /// @returns the state label.
  static String _runState(DriverRun run) => switch (run.status) {
    RunStatus.active => 'Active trip',
    RunStatus.completed => 'Completed',
    RunStatus.cancelled => 'Cancelled',
    RunStatus.scheduled => 'Scheduled',
  };

  /// Translate measured sharing state into the existing telemetry component.
  /// Do not label failed uploads queued or infer signal accuracy from permission.
  ///
  /// @param positions - acknowledged sharing state, not just permission state.
  /// @returns the state to draw.
  static GpsState _gpsState(PositionPublisher positions) =>
      switch (positions.state) {
        PositionSharing.live => GpsState.live,
        PositionSharing.weak => GpsState.weak,
        PositionSharing.checking || PositionSharing.waiting => GpsState.waiting,
        PositionSharing.stale => GpsState.stale,
        PositionSharing.failed => GpsState.failed,
        PositionSharing.idle || PositionSharing.blocked => GpsState.disabled,
      };

  /// The second line under the state.
  ///
  /// @param positions - the publisher's current state and any permission block.
  /// @returns what to say about it.
  static String _gpsDetail(
    PositionPublisher positions,
  ) => switch (positions.state) {
    PositionSharing.live => 'Your latest location was received',
    PositionSharing.weak =>
      'Approximate location received${positions.lastAccuracyMeters == null ? '' : ' · ±${positions.lastAccuracyMeters!.round()}m'}',
    PositionSharing.checking => 'Checking location access',
    PositionSharing.waiting => 'Waiting for the first confirmed position',
    PositionSharing.stale =>
      'No recent position confirmed. Riders may see an older location',
    PositionSharing.failed =>
      'Update not confirmed. Retrying with the next location',
    PositionSharing.idle => 'No position is being shared',
    PositionSharing.blocked => switch (positions.block) {
      PositionBlock.servicesOff => 'Location is off for the whole device',
      PositionBlock.deniedForever => 'Turn it on in device settings',
      PositionBlock.denied => 'Access was declined',
      PositionBlock.notRequested => 'Not asked for yet',
      PositionBlock.unavailable ||
      null => 'Location could not be checked. Try again',
    },
  };

  /// The one word inside the chip.
  ///
  /// @param run - the run.
  /// @returns the chip label.
  static String _chipLabel(DriverRun run) => switch (run.status) {
    RunStatus.active => 'Active',
    RunStatus.completed => 'Done',
    RunStatus.cancelled => 'Cancelled',
    RunStatus.scheduled => 'Scheduled',
  };

  /// What the stop counter's caption says.
  ///
  /// The file writes "Shiashie next" here, but in the file the next-stop card
  /// is a separate frame; on a 402pt phone the card sits directly beneath this
  /// tile and already names the stop. Repeating it in a caption
  /// only truncated it — "Circle Interchange fi…" — so the caption counts what
  /// is left instead, which the card does not say.
  ///
  /// @param data - the loaded run.
  /// @returns the caption.
  static String _stopCaption(RunDetail data) {
    if (data.stops.isEmpty) return 'No stops recorded';
    final seq = data.currentStopNumber;
    if (seq == null) return '${data.stops.length} to go';
    final left = data.stops.length - seq;
    if (left <= 0) return 'Last stop';
    return left == 1 ? '1 to go' : '$left to go';
  }

  Widget _nextStopCard(
    BuildContext context,
    RunController controller,
    RunDetail data,
  ) {
    // GPS predictions can omit a stop as the driver reaches it. Arrival
    // reporting follows recorded progress and only shows an ETA for that stop.
    final stop = data.nextArrival;
    if (!data.run.isActive || stop == null) {
      return NextStopCard(
        label: data.run.isActive ? 'Last reported stop' : 'Trip status',
        stop: data.run.isActive
            ? data.currentStopName ?? 'No stops recorded'
            : _runState(data.run),
        detail: data.run.isActive && data.currentStopName != null
            ? 'All stops reported.'
            : null,
      );
    }
    final directions = _mappedStop(stop.seq);
    final detail = [?_etaFor(stop.seq)?.summary, ?data.peopleAt(stop)];
    return NextStopCard(
      label: 'Next stop',
      stop: stop.name,
      // Counts only. The list may be older than the last booking, so this never
      // says a stop is empty and worth driving past.
      detail: detail.isEmpty ? null : detail.join(' · '),
      onNavigate: directions == null
          ? null
          : () => _navigateTo(context, directions),
      arrivalAction: FilledButton.tonal(
        onPressed: controller.isTransitioning
            ? null
            : () => _arrive(context, controller, stop.seq),
        child: const Text('Mark arrived'),
      ),
    );
  }

  void _openMap(BuildContext context, DriverRun run) {
    if (_mapRoute != null) return;
    final controller = context.read<RunController>();
    final route = MaterialPageRoute<void>(
      builder: (context) => Scaffold(
        appBar: AppBar(title: Text(run.routeName)),
        body: SafeArea(
          minimum: const EdgeInsets.all(AppSpacing.space12),
          child: LayoutBuilder(
            builder: (context, constraints) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: RunMap(
                    routeId: run.routeId,
                    runId: run.id,
                    isActive: run.isActive,
                    height: double.infinity,
                    interactive: true,
                  ),
                ),
                const SizedBox(height: AppSpacing.space8),
                ConstrainedBox(
                  constraints: BoxConstraints(
                    maxHeight: constraints.maxHeight * .55,
                  ),
                  child: SingleChildScrollView(
                    child: ListenableBuilder(
                      listenable: Listenable.merge([
                        controller,
                        _liveFix,
                        _shape,
                      ]),
                      builder: (context, _) {
                        final detail = controller.detail.valueOrNull;
                        if (detail == null || detail.run.id != run.id) {
                          return const SizedBox.shrink();
                        }
                        return _nextStopCard(context, controller, detail);
                      },
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    _mapRoute = route;
    Navigator.of(context).push(route).whenComplete(() => _mapRoute = null);
  }

  /// Report reaching a stop (#230).
  ///
  /// @param context - for the failure message.
  /// @param controller - the run.
  /// @param seq - the stop reached.
  Future<void> _arrive(
    BuildContext context,
    RunController controller,
    int seq,
  ) async {
    if (!controller.currentRun.isActive || controller.isTransitioning) return;
    final messenger = ScaffoldMessenger.of(context);
    final previous = controller.currentRun.currentStopSeq;
    final correction = previous != null && seq < previous;
    final detail = controller.detail.valueOrNull;
    if (detail == null) return;
    // Sequences need not be consecutive. Count actual stops, not ID gaps.
    final skipped = detail.stops
        .where((s) => (previous == null || s.seq > previous) && s.seq < seq)
        .length;
    if (correction || skipped > 0) {
      final target = detail.stops.where((s) => s.seq == seq).firstOrNull;
      if (target == null) return;
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(
            correction
                ? 'Correct the last arrival?'
                : 'Skip $skipped ${skipped == 1 ? 'stop' : 'stops'}?',
          ),
          content: Text(
            correction
                ? 'This moves recorded progress back to an earlier stop. Continue only to correct a mistaken arrival.'
                : 'Mark arrival at ${target.name}? ${skipped == 1 ? 'The skipped stop' : 'Skipped stops'} will be shown as passed.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: Text(
                correction ? 'Correct arrival' : 'Skip and mark arrived',
              ),
            ),
          ],
        ),
      );
      if (confirmed != true ||
          !mounted ||
          !context.mounted ||
          !controller.currentRun.isActive ||
          controller.currentRun.id != detail.run.id ||
          controller.currentRun.currentStopSeq != previous ||
          controller.currentRun.assignmentChangedAt !=
              detail.run.assignmentChangedAt) {
        return;
      }
    }
    await controller.arriveAtStop(seq, correction: correction);
    final result = controller.detail;
    if (mounted && result is Failure<RunDetail>) {
      messenger.showSnackBar(SnackBar(content: Text(result.message)));
    }
  }
}

/// Give each counter or action a whole line when its label would split.
class _RunPair extends StatelessWidget {
  const _RunPair({
    required this.minimumWidth,
    required this.first,
    required this.second,
  });

  final double minimumWidth;
  final Widget first;
  final Widget second;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) {
      if (constraints.maxWidth < minimumWidth) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            first,
            const SizedBox(height: AppSpacing.space12),
            second,
          ],
        );
      }
      return Row(
        children: [
          Expanded(child: first),
          const SizedBox(width: AppSpacing.space12),
          Expanded(child: second),
        ],
      );
    },
  );
}

/// One stop on the corridor, and the control that advances the counter.
///
/// Tappable on an active run, because the API takes any stop on the route
/// rather than only the next one: a driver who missed a tap two stops back
/// should be able to put the counter right instead of living with it wrong.
/// Only the immediate stop is NEXT. Marking a LATER stop skips at least one.
class _StopRow extends StatelessWidget {
  const _StopRow({
    required this.seq,
    required this.name,
    required this.passed,
    required this.current,
    required this.next,
    required this.onArrive,
    required this.colors,
    this.eta,
    this.people,
  });

  final int seq;
  final String name;
  final bool passed;
  final bool current;
  final bool next;
  final VoidCallback? onArrive;
  final AppColors colors;

  /// The API's figure for this stop, when the run has reported a position.
  final StopEta? eta;

  /// Who boards and leaves here, when anyone does.
  final String? people;

  @override
  Widget build(BuildContext context) {
    final (badge, tone) = passed
        ? ('DONE', colors.success)
        : current
        ? ('CURRENT', colors.surfaceStrong)
        : (next ? 'NEXT' : 'LATER', colors.page);

    // A rider still waiting behind the bus is worth showing on a passed stop.
    final sub = [
      if (passed)
        'Reported'
      else
        eta?.summary ?? (current ? 'Working this stop' : 'Ahead'),
      ?people,
    ].join(' · ');

    return Semantics(
      container: true,
      excludeSemantics: true,
      button: onArrive != null,
      label: 'Stop $seq, $name, ${badge.toLowerCase()}, $sub',
      hint: onArrive == null
          ? null
          : passed
          ? 'Correct arrival'
          : next || current
          ? 'Mark arrived'
          : 'Review skipped stops before marking arrival',
      onTap: onArrive,
      child: Padding(
        padding: const EdgeInsets.only(bottom: AppSpacing.space8),
        child: InkWell(
          onTap: onArrive,
          borderRadius: AppRadii.circular(AppRadii.field),
          child: Container(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.space14,
              vertical: AppSpacing.space10,
            ),
            decoration: BoxDecoration(
              color: current ? colors.surface : Colors.transparent,
              borderRadius: AppRadii.circular(AppRadii.field),
              border: Border.all(
                color: current ? colors.border : Colors.transparent,
              ),
            ),
            child: Row(
              children: [
                Container(
                  width: 34,
                  height: 34,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: passed
                        ? colors.success
                        : (current ? colors.surfaceStrong : colors.page),
                    shape: BoxShape.circle,
                  ),
                  child: Text(
                    '$seq',
                    style: AppTypography.screenContext.copyWith(
                      fontWeight: FontWeight.w600,
                      color: passed ? colors.textInverse : colors.textPrimary,
                    ),
                  ),
                ),
                const SizedBox(width: AppSpacing.space12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        name,
                        style: AppTypography.fieldLabel.copyWith(
                          fontSize: 13,
                          color: colors.textPrimary,
                        ),
                      ),
                      Text(
                        sub,
                        style: AppTypography.tileCaption.copyWith(
                          fontSize: 12,
                          color: colors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: AppSpacing.space8),
                Container(
                  constraints: const BoxConstraints(minHeight: 27),
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.space10,
                  ),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: tone,
                    borderRadius: AppRadii.circular(AppRadii.full),
                    border: Border.all(color: passed ? tone : colors.border),
                  ),
                  child: Text(
                    badge,
                    style: AppTypography.tileLabel.copyWith(
                      color: passed ? colors.textInverse : colors.textPrimary,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The one thing this run needs next, which is entirely a function of its state.
class _PrimaryAction extends StatelessWidget {
  const _PrimaryAction({
    required this.controller,
    required this.run,
    required this.onChanged,
  });

  final RunController controller;
  final DriverRun run;

  /// Called after the run's state moves, so location publishing can follow it.
  final Future<void> Function() onChanged;

  @override
  Widget build(BuildContext context) {
    if (run.isFinished) {
      return Text(
        'This trip is finished.',
        textAlign: TextAlign.center,
        style: AppTypography.bodySmall.copyWith(
          color: context.driverColors.textSecondary,
        ),
      );
    }

    final busy = controller.isTransitioning;
    return ElevatedButton(
      onPressed: busy
          ? null
          : () async {
              // Ending goes through confirmation; starting reviews device access.
              // Completing is the one irreversible action here, and a stray tap
              // at the kerb should not close a run with riders still aboard.
              if (run.isActive) {
                await Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => ChangeNotifierProvider.value(
                      value: controller,
                      child: const EndRunPage(),
                    ),
                  ),
                );
              } else {
                final acknowledged = await Navigator.of(context).push<bool>(
                  MaterialPageRoute(
                    builder: (_) => const DeviceReadinessPage(beforeTrip: true),
                  ),
                );
                if (acknowledged != true || !context.mounted) return;
                await controller.start();
              }
              await onChanged();
            },
      child: busy
          ? const SizedBox(
              height: 20,
              width: 20,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
          : Text(run.isActive ? 'End trip' : 'Start trip'),
    );
  }
}
