import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'dart:async';
import '../Tabs/trip_tracking_page.dart'
    show
        tripTrackingPollDelay,
        jitterTripTrackingDelay,
        TripMapBuilder,
        buildTripMap;
import 'package:flutter/material.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_client/commuter_trip_tracking.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_map/trotxi_map.dart';

class SharedTripPage extends StatefulWidget {
  const SharedTripPage({
    super.key,
    required this.client,
    required this.accessId,
    this.mapBuilder = buildTripMap,
  });
  final CommuterApi client;
  final String accessId;
  final TripMapBuilder mapBuilder;
  @override
  State<SharedTripPage> createState() => _SharedTripPageState();
}

class _SharedTripPageState extends State<SharedTripPage>
    with WidgetsBindingObserver {
  SharedTrip? _trip;
  Geometry? _geometry;
  bool _loading = false,
      _inFlight = false,
      _foreground = true,
      _routeCurrent = true;
  Timer? _poll;
  bool get _visible => _foreground && _routeCurrent;
  String? _error;
  int _revision = 0;
  Stopwatch _age = Stopwatch();
  late final int _generation = widget.client.sessionGeneration;
  bool get _current =>
      mounted && widget.client.sessionGeneration == _generation;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    _revision++;
    _poll?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final current =
        (ModalRoute.isCurrentOf(context) ?? true) &&
        (CommuterShellScope.of(context)?.visible ?? true);
    if (current == _routeCurrent) return;
    _routeCurrent = current;
    _revision++;
    _poll?.cancel();
    _trip = null;
    if (_visible) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_current) _load();
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    _revision++;
    _poll?.cancel();
    setState(() {
      _trip = null;
      _loading = false;
    });
    if (_visible) _load();
  }

  Future<void> _load({bool automatic = false}) async {
    if (!_current || !_visible || _inFlight) return;
    _poll?.cancel();
    _inFlight = true;
    final revision = ++_revision;
    final age = Stopwatch()..start();
    setState(() {
      _loading = !automatic;
      _error = null;
    });
    Duration? delay;
    var notBefore = false;
    try {
      final trip = await widget.client.sharedTrip(widget.accessId);
      if (!_current || !_visible || revision != _revision) return;
      Geometry? geometry;
      final geometryId = trip.journey?.live.geometryId;
      if (trip.state == SharedTripStateEnum.approved && geometryId != null) {
        try {
          geometry = await widget.client.geometry(geometryId);
        } catch (error) {
          if (error is UnauthorizedException ||
              error is UpgradeRequiredException) {
            rethrow;
          }
        }
      }
      if (!_current || !_visible || revision != _revision) return;
      if (trip.state == SharedTripStateEnum.approved && trip.journey != null) {
        delay = tripTrackingPollDelay(
          trip.journey!.live.state,
          const Duration(seconds: 15),
        );
      }
      setState(() {
        _trip = trip;
        _age = age;
        _geometry = geometry;
      });
    } catch (error) {
      if (!_current || !_visible || revision != _revision) return;
      setState(() {
        _trip = null;
        _error = 'Could not verify access. Refresh to try again.';
      });
      if (error is RateLimitException) {
        delay = error.retryAfter;
        notBefore = true;
      }
    } finally {
      _inFlight = false;
      if (_current && _visible && revision == _revision) {
        setState(() => _loading = false);
        if (delay != null) {
          _poll = Timer(
            jitterTripTrackingDelay(delay, notBefore: notBefore),
            () => _load(automatic: true),
          );
        }
      } else if (_current && _visible) {
        unawaited(_load());
      }
    }
  }

  Future<void> _withdraw() async {
    if (_inFlight || _loading || !_current || !_visible) return;
    _poll?.cancel();
    _inFlight = true;
    final revision = ++_revision;
    setState(() {
      _loading = true;
      _trip = null;
    });
    try {
      final trip = await widget.client.withdrawSharedTrip(widget.accessId);
      if (_current && _visible && revision == _revision) {
        setState(() => _trip = trip);
      }
    } catch (_) {
      if (_current && _visible && revision == _revision) {
        setState(() => _error = 'Could not remove your access. Try again.');
      }
    } finally {
      _inFlight = false;
      if (_current && _visible) {
        if (revision == _revision) {
          setState(() => _loading = false);
        } else {
          unawaited(_load());
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final trip = _trip, journey = trip?.journey;
    final live = journey?.live;
    final tiles = widget.client.configuration?.mapTiles;
    final snapshot = live == null
        ? null
        : CommuterTripSnapshot(
            trip: live.trip,
            live: live,
            elapsed: () => _age.elapsed,
            routeName: journey?.routeName,
            geometry: _geometry,
          );
    final state = trip?.state;
    final title = switch (state) {
      SharedTripStateEnum.pending => 'Waiting for approval',
      SharedTripStateEnum.approved => 'You can follow this journey',
      SharedTripStateEnum.declined => 'Request declined',
      SharedTripStateEnum.revoked => 'Access removed',
      SharedTripStateEnum.withdrawn => 'You stopped following',
      SharedTripStateEnum.ended => 'Journey ended',
      SharedTripStateEnum.expired => 'Invitation expired',
      _ => 'Shared journey unavailable',
    };
    return Scaffold(
      appBar: CommuterDetailBar(title: const Text('Shared journey')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const AppPageInsets(top: 24, bottom: 24),
          children: [
            Text(title, style: AppTypography.pageHeading),
            const SizedBox(height: 12),
            if (state == SharedTripStateEnum.pending)
              const Text(
                'The rider must approve your account before any journey or location details appear.',
              ),
            if (journey != null && snapshot != null) ...[
              Text(
                '${journey.ownerName} · ${journey.routeName}',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 16),
              Text(
                live!.state == LiveTripStateEnum.notStarted
                    ? 'Trip has not started.'
                    : snapshot.fresh
                    ? 'Bus location at last update'
                    : 'No fresh bus location. Refresh for the latest status.',
              ),
              if (snapshot.pickupEta case final eta?)
                Text(
                  'Pickup estimate: ${(eta.durationSeconds / 60).ceil()} min',
                ),
              if (snapshot.hasPosition || _geometry != null)
                SizedBox(
                  height: 320,
                  child: widget.mapBuilder(
                    snapshot,
                    TrotxiMapStyle(
                      lightUrl: tiles?.styleUrl,
                      darkUrl: tiles?.darkStyleUrl,
                      attribution:
                          tiles?.attribution ?? TrotxiMapStyle.none.attribution,
                    ),
                  ),
                ),
              const SizedBox(height: 12),
              Text(
                journey.vehiclePlate == null
                    ? 'Bus details will follow.'
                    : 'Bus: ${journey.vehiclePlate}',
              ),
              if (journey.pickupStop != null)
                Text('Pickup: ${journey.pickupStop!.name}'),
              if (journey.dropoffStop != null)
                Text('Drop-off: ${journey.dropoffStop!.name}'),
              const SizedBox(height: 12),
              const Text(
                'Only the bus location is shared. Updates refresh while this active journey is open.',
              ),
            ],
            if (_error != null) Text(_error!),
            const SizedBox(height: 24),
            FilledButton.icon(
              onPressed: _loading ? null : _load,
              icon: const Icon(Icons.refresh),
              label: Text(_loading ? 'Checking…' : 'Check status'),
            ),
            if (state == SharedTripStateEnum.pending ||
                state == SharedTripStateEnum.approved)
              TextButton(
                onPressed: _loading ? null : _withdraw,
                child: Text(
                  state == SharedTripStateEnum.pending
                      ? 'Cancel request'
                      : 'Stop following',
                ),
              ),
          ],
        ),
      ),
    );
  }
}
