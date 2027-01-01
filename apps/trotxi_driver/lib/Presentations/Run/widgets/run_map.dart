import 'dart:async';
import 'package:trotxi_driver/core/state/foreground_refresh.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/config_controller.dart';
import 'package:trotxi_driver/data/route_map_repository.dart';
import 'package:trotxi_driver/data/position_publisher.dart';
import 'package:trotxi_map/trotxi_map.dart';

/// The corridor, drawn (#237, active trip / page 09).
///
/// Three things on one surface, and they fail independently by design (#180):
/// the basemap, the route line with its stops, and the vehicle. A corridor with
/// no learned path still gets its stops joined up; a vehicle that has not
/// reported yet leaves the line alone; tiles that will not load leave both.
///
/// The vehicle's age is always shown. A stale fix presented as current is worse
/// than no fix, because the map looks equally confident either way.
class RunMap extends StatefulWidget {
  const RunMap({
    super.key,
    required this.routeId,
    required this.runId,
    required this.isActive,
    this.height = 220,
    this.onExpand,
    this.interactive = false,
  });

  final String routeId;
  final String runId;

  /// Only active runs show this device's position. Upload health is separate.
  final bool isActive;

  final double height;
  final bool interactive;

  /// The design makes the active-trip map expandable. Null hides the control.
  final VoidCallback? onExpand;

  @override
  State<RunMap> createState() => _RunMapState();
}

class _RunMapState extends State<RunMap> {
  MapLibreMapController? _controller;
  RouteShape? _shape;
  VehicleFix? _vehicle;
  bool _framed = false;
  bool _styleReady = false;
  bool _loadingShape = false;
  PositionPublisher? _positions;
  ForegroundRefresh? _refresh;
  int _revision = 0;
  bool _drawing = false;
  bool _redraw = false;
  int _mapEpoch = 0;
  int? _drawnRoute;
  late final VehicleMarker _marker = VehicleMarker(
    options: (point, fresh) {
      final colors = context.driverColors;
      return CircleOptions(
        geometry: point,
        circleRadius: 9,
        circleColor: _hex(fresh ? colors.live : colors.textSecondary),
        circleStrokeColor: _hex(colors.surface),
        circleStrokeWidth: 3,
      );
    },
  );

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    _refresh = ForegroundRefresh(
      () async {
        if (!mounted) return;
        // Age the marker even when stationary/offline. No position read-back.
        _updatePosition();
      },
      interval: const Duration(seconds: 5),
      jitter: false,
      shouldRefresh: () =>
          mounted &&
          widget.isActive &&
          (ModalRoute.of(context)?.isCurrent ?? true) &&
          TickerMode.getValuesNotifier(context).value.enabled,
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final positions = context.read<PositionPublisher>();
    if (!identical(_positions, positions)) {
      _positions?.removeListener(_updatePosition);
      _positions = positions;
      positions.addListener(_updatePosition);
      _updatePosition();
    }
  }

  void _updatePosition() {
    if (!mounted) return;
    if (!(ModalRoute.of(context)?.isCurrent ?? true) ||
        !TickerMode.getValuesNotifier(context).value.enabled) {
      return;
    }
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    if (lifecycle != null && lifecycle != AppLifecycleState.resumed) return;
    final publisher = _positions;
    final position = widget.isActive && publisher?.runId == widget.runId
        ? publisher?.localPosition
        : null;
    final vehicle = position == null
        ? null
        : VehicleFix(
            position: LatLng(position.latitude, position.longitude),
            recordedAt: position.timestamp,
          );
    setState(() => _vehicle = vehicle);
    if (vehicle == null) {
      _marker.clear();
    } else {
      _marker.accept(
        vehicle.position,
        vehicle.recordedAt,
        fresh:
            !vehicle.age.isNegative &&
            vehicle.age <= const Duration(seconds: 30),
      );
    }
  }

  @override
  void didUpdateWidget(RunMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.runId != widget.runId ||
        oldWidget.isActive != widget.isActive) {
      _vehicle = null;
      _marker.clear();
      if (oldWidget.runId != widget.runId) {
        _revision++;
        _loadingShape = false;
        _shape = null;
        _framed = false;
        _drawnRoute = null;
        unawaited(_load());
      } else {
        _updatePosition();
      }
    }
  }

  @override
  void dispose() {
    _revision++;
    _refresh?.dispose();
    _positions?.removeListener(_updatePosition);
    _marker.dispose();
    super.dispose();
  }

  /// Fetch the corridor. Vehicle position comes from the existing GPS stream.
  Future<void> _load() async {
    if (!mounted || _loadingShape) return;
    _loadingShape = true;
    final revision = ++_revision;
    _updatePosition();
    final maps = context.read<RouteMapRepository>();
    try {
      final shape = await maps.shapeFor(widget.runId);
      if (!mounted || revision != _revision) return;
      setState(() {
        _shape = shape;
      });
      _updatePosition();
      await _draw();
    } on TrotxiException {
      // Corridor availability does not govern this device's GPS. Keep the
      // marker and allow an explicit map retry without a background read loop.
    } finally {
      if (mounted && revision == _revision) {
        setState(() => _loadingShape = false);
      }
    }
  }

  /// Put the corridor and the vehicle on the map.
  ///
  /// Called after a load AND after every style reload, because MapLibre drops
  /// all annotations when the style changes — so a theme flip mid-run would
  /// otherwise leave an empty basemap.
  Future<void> _draw() async {
    if (_drawing) {
      _redraw = true;
      return;
    }
    _drawing = true;
    try {
      await _drawNow();
    } on PlatformException {
      // The native map can disappear during a theme change/navigation.
    } finally {
      _drawing = false;
      if (_redraw && mounted) {
        _redraw = false;
        unawaited(_draw());
      }
    }
  }

  Future<void> _drawNow() async {
    final controller = _controller;
    final shape = _shape;
    if (controller == null || !mounted || !_styleReady) return;
    if (shape == null) {
      _marker.attach(controller);
      return;
    }
    final signature = Object.hash(
      widget.runId,
      shape.source,
      Object.hashAll(
        shape.points.map((p) => Object.hash(p.latitude, p.longitude)),
      ),
      Object.hashAll(
        shape.stops.map(
          (s) => Object.hash(
            s.id,
            s.seq,
            s.position.latitude,
            s.position.longitude,
          ),
        ),
      ),
    );
    final epoch = _mapEpoch;

    bool current() => mounted && epoch == _mapEpoch && identical(shape, _shape);
    if (_drawnRoute != signature) {
      final colors = context.driverColors;
      await controller.clearLines();
      if (!current()) return;
      await controller.clearCircles();
      if (!current()) return;

      if (shape.points.length > 1) {
        await controller.addLine(
          LineOptions(
            geometry: shape.points,
            lineColor: _hex(colors.action),
            lineWidth: 5,
            lineOpacity: 0.9,
            // A guessed line is drawn dashed-thin rather than solid, so the map
            // does not present a straight hop between stops as the road.
            lineJoin: 'round',
          ),
        );
      }

      for (final stop in shape.stops) {
        if (!current()) return;
        await controller.addCircle(
          CircleOptions(
            geometry: stop.position,
            circleRadius: 5,
            circleColor: _hex(colors.surface),
            circleStrokeColor: _hex(colors.action),
            circleStrokeWidth: 2,
          ),
        );
      }

      if (!current()) return;
      _drawnRoute = signature;
      _marker.attach(controller);
    }

    if (_framed) return;
    final points = [
      ...shape.points,
      ...shape.stops.map((stop) => stop.position),
    ];
    if (points.isEmpty) return;
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted || !current()) return;
    final viewport = context.size;
    if (viewport == null || viewport.isEmpty) return;
    await controller.animateCamera(
      CameraUpdate.newCameraPosition(routeCamera(points, viewport)),
    );
    if (current()) _framed = true;
  }

  /// MapLibre takes colours as hex strings.
  ///
  /// @param color - the theme colour.
  /// @returns it as `#RRGGBB`.
  static String _hex(Color color) {
    final value = color.toARGB32() & 0xFFFFFF;
    return '#${value.toRadixString(16).padLeft(6, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final shape = _shape;
    final style = context.watch<ConfigController>().mapStyleFor([
      ...?shape?.points,
      ...?shape?.stops.map((stop) => stop.position),
    ]);

    final map = ClipRRect(
      borderRadius: AppRadii.circular(AppRadii.lg),
      child: SizedBox(
        height: widget.height,
        child: Stack(
          fit: StackFit.expand,
          children: [
            TrotxiMapView(
              style: style,
              // Opens on the first stop rather than on nothing, so the map does
              // not jump from null island once the corridor loads.
              initialCenter:
                  shape?.stops.firstOrNull?.position ??
                  const LatLng(5.6037, -0.187),
              interactive: widget.interactive,
              // A new native map resets its camera when the bundle becomes
              // ready or the theme changes. Frame the corridor again.
              onMapReady: (controller) {
                _framed = false;
                _styleReady = false;
                _drawnRoute = null;
                _mapEpoch++;
                _controller = controller;
              },
              onStyleReloaded: (controller) {
                _styleReady = true;
                _mapEpoch++;
                _controller = controller;
                _drawnRoute = null;
                unawaited(_draw());
              },
            ),
            if (shape == null || shape.source == RouteShapeSource.stops)
              Positioned(
                left: AppSpacing.space8,
                top: AppSpacing.space8,
                child: TextButton.icon(
                  onPressed: _loadingShape ? null : _load,
                  icon: const Icon(Icons.refresh, size: 16),
                  label: const Text('Reload map'),
                  style: TextButton.styleFrom(backgroundColor: colors.surface),
                ),
              ),

            if (widget.onExpand != null)
              Positioned(
                right: AppSpacing.space8,
                top: AppSpacing.space8,
                child: Material(
                  color: colors.surface,
                  shape: const CircleBorder(),
                  child: InkWell(
                    onTap: widget.onExpand,
                    customBorder: const CircleBorder(),
                    child: Padding(
                      padding: const EdgeInsets.all(AppSpacing.space8),
                      child: Icon(
                        Icons.open_in_full,
                        size: 18,
                        color: colors.textPrimary,
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
    // The map credit can occupy several lines. Keep GPS age and route
    // provenance outside that area, even when the text is enlarged.
    final notes = Wrap(
      spacing: 4,
      runSpacing: 4,
      children: [
        if (_vehicle != null)
          _MapNote(
            // Never a position without its age.
            text: 'Device GPS ${_ago(_vehicle!.age)}',
            colors: colors,
          ),
        // The line's provenance, where the corridor has not been
        // learned yet. The API returns `source` precisely so this can
        // be said out loud rather than the guess being passed off as
        // the road.
        if (shape != null && !shape.followsRoads && shape.points.length > 1)
          _MapNote(text: 'Straight line between stops', colors: colors),
      ],
    );
    return LayoutBuilder(
      builder: (context, constraints) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.height.isFinite) ...[
              map,
              notes,
            ] else ...[
              Expanded(child: map),
              if (notes.children.isNotEmpty)
                ConstrainedBox(
                  constraints: BoxConstraints(
                    maxHeight: constraints.maxHeight * .4,
                  ),
                  child: SingleChildScrollView(child: notes),
                ),
            ],
          ],
        );
      },
    );
  }

  /// How old a fix is, in words a driver reads at a glance.
  ///
  /// @param age - how long ago it was recorded.
  /// @returns the phrase.
  static String _ago(Duration age) {
    if (age.inSeconds < 20) return 'here now';
    if (age.inMinutes < 1) return '${age.inSeconds}s ago';
    if (age.inMinutes < 60) return '${age.inMinutes}m ago';
    return '${age.inHours}h ago';
  }
}

/// A small caption over the map.
class _MapNote extends StatelessWidget {
  const _MapNote({required this.text, required this.colors});

  final String text;
  final AppColors colors;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      color: colors.surface.withValues(alpha: 0.9),
      borderRadius: AppRadii.circular(AppRadii.full),
    ),
    child: Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.space8,
        vertical: AppSpacing.space4,
      ),
      child: Text(
        text,
        style: AppTypography.caption.copyWith(color: colors.textPrimary),
      ),
    ),
  );
}
