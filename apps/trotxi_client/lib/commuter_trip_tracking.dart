import 'commuter_data_client.dart';
import 'trotxi_client.dart';

/// Age comes from the server plus monotonic elapsed time, never the rider's
/// wall clock. Count request latency conservatively rather than extending TTL.
class CommuterTripSnapshot {
  CommuterTripSnapshot({
    required this.trip,
    required this.live,
    required this.elapsed,
    this.geometry,
    this.stops = const [],
    this.routeName,
    this.mapWarning,
  });
  final Trip trip;
  final LiveTrip live;
  final Duration Function() elapsed;
  final Geometry? geometry;
  final List<StopOccurrence> stops;
  final String? routeName, mapWarning;
  bool get hasPosition =>
      live.position != null &&
      (live.state == LiveTripStateEnum.live ||
          live.state == LiveTripStateEnum.stale);
  Duration? get age => !hasPosition
      ? null
      : Duration(seconds: live.position!.ageSeconds) + elapsed();
  bool get fresh =>
      hasPosition &&
      live.state == LiveTripStateEnum.live &&
      age! <= const Duration(seconds: 30);
  List<StopEta> get etas => hasPosition && age! <= const Duration(seconds: 120)
      ? live.etas.toList()
      : const [];
  StopEta? get pickupEta {
    for (final eta in etas) {
      if (eta.stopOccurrenceId == live.riderPickupOccurrenceId) return eta;
    }
    return null; // A reached/absent pickup is not the next stop or zero minutes.
  }

  String stopName(String occurrenceId) {
    for (final stop in stops) {
      if (stop.id == occurrenceId) return stop.name;
    }
    return occurrenceId == live.riderPickupOccurrenceId
        ? 'Your pickup'
        : 'Stop details unavailable';
  }
}

/// No location cache. Static geometry/stops can be reused only AFTER a fresh
/// live read succeeds. An inaccessible historical version never becomes the
/// latest revision, a straight-line ETA, or a reason to guess stop identity.
class CommuterTripTracking {
  CommuterTripTracking(this.data, this.tripId)
      : generation = data.sessionGeneration;
  final CommuterDataClient data;
  final String tripId;
  final int generation;
  Geometry? _geometry;
  List<StopOccurrence>? _stops;
  String? _versionId, _routeName;
  String? _mapWarning, _warningGeometryId;
  bool _disposed = false;
  int _revision = 0;
  void invalidate() {
    _revision++;
  }

  void dispose() {
    _disposed = true;
    _geometry = null;
    _stops = null;
  }

  void _check() {
    data.ensureSession(generation);
    if (_disposed) throw const UnauthorizedException();
  }

  Future<CommuterTripSnapshot> load(
      {void Function(CommuterTripSnapshot)? onPosition}) async {
    final revision = _revision;
    void check() {
      _check();
      if (revision != _revision) throw const UnauthorizedException();
    }

    check();
    final watch = Stopwatch()..start();
    final live = await data.liveTrip(tripId);
    check();
    final trip = live.trip;
    if (live.tripId != tripId ||
        trip.id != tripId ||
        live.patternVersionId != trip.patternVersionId) {
      throw const ApiException(
        502,
        'The live position did not match this trip.',
      );
    }
    if (_versionId != trip.patternVersionId) {
      _versionId = trip.patternVersionId;
      _geometry = null;
      _stops = null;
      _routeName = null;
      _mapWarning = null;
    }
    if (_geometry?.id != live.geometryId) _geometry = null;
    String? warning = _warningGeometryId == live.geometryId ? _mapWarning : null;
    CommuterTripSnapshot snapshot() => CommuterTripSnapshot(
          trip: trip,
          live: live,
          elapsed: () => watch.elapsed,
          geometry: _geometry,
          stops: _stops ?? const [],
          routeName: _routeName,
          mapWarning: warning,
        );

    final needGeometry = live.geometryId != null && _geometry == null;
    final needStops = _stops == null;
    if ((needGeometry || needStops) && onPosition != null) {
      final first = snapshot();
      if (first.hasPosition) onPosition(first);
      check();
    }

    // Clear the old warning only when publishing a completed snapshot.
    warning = null;
    // Keep optional failures local. Access failures must win even when a
    // different lookup failed first or is still pending.
    Future<void> optional(Future<void> Function() read) async {
      try {
        await read();
      } on TrotxiException catch (e) {
        check();
        if (e is UnauthorizedException ||
            e is UpgradeRequiredException ||
            e is RateLimitException ||
            e is ApiException && e.statusCode == 403) rethrow;
      }
    }

    Geometry? line;
    Pattern? pattern;
    PatternVersion? version;
    Route? route;
    await Future.wait<void>([
      if (needGeometry)
        optional(() async {
          line = await data.geometry(live.geometryId!);
        }),
      if (needStops) ...[
        optional(() async {
          pattern = await data.pattern(trip.patternId);
        }),
        optional(() async {
          version =
              await data.patternVersion(trip.patternId, trip.patternVersionId);
        }),
        optional(() async {
          route = await data.route(trip.routeId);
        }),
      ],
    ], eagerError: true);
    check();
    if (needGeometry) {
      if (line?.id == live.geometryId &&
          line?.patternVersionId == trip.patternVersionId) {
        _geometry = line;
      } else {
        warning = 'Route line unavailable; no substitute route is drawn.';
      }
    }
    if (needStops) {
      if (pattern?.id == trip.patternId &&
          pattern?.routeId == trip.routeId &&
          pattern?.direction.name == trip.direction.name &&
          version?.id == trip.patternVersionId &&
          version?.patternId == trip.patternId) {
        _stops = List.unmodifiable(version!.stops.toList()
          ..sort((a, b) => a.ordinal.compareTo(b.ordinal)));
        if (route?.id == trip.routeId) _routeName = route?.name;
      } else {
        warning ??=
            'Stop details unavailable. Live access is checked separately.';
      }
    }
    _mapWarning = warning;
    _warningGeometryId = live.geometryId;
    return snapshot();
  }
}
