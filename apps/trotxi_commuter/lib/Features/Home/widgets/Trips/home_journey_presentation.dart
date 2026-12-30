import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:trotxi_client/commuter_trip_tracking.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;

String departureHeadline(DateTime scheduled, DateTime now) {
  final remaining = scheduled.toUtc().difference(now.toUtc());
  if (remaining <= Duration.zero) return 'Departure time passed';
  if (remaining < const Duration(minutes: 1)) return 'Departs in <1 min';
  final minutes = (remaining.inMilliseconds / 60000).ceil();
  final days = minutes ~/ 1440;
  final hours = (minutes % 1440) ~/ 60;
  final rest = minutes % 60;
  if (days > 0) return 'Departs in ${days}d ${hours}h';
  if (hours > 0) return 'Departs in ${hours}h ${rest}m';
  return 'Departs in $rest min';
}

/// Updates only its own text at a countdown boundary. No API reads are made.
class DepartureCountdown extends StatefulWidget {
  const DepartureCountdown({
    super.key,
    required this.scheduledAt,
    required this.style,
    this.isActive = true,
    this.now = DateTime.now,
  });
  final DateTime scheduledAt;
  final TextStyle style;
  final bool isActive;
  final DateTime Function() now;

  @override
  State<DepartureCountdown> createState() => _DepartureCountdownState();
}

class _DepartureCountdownState extends State<DepartureCountdown>
    with WidgetsBindingObserver {
  Timer? _timer;
  bool _foreground = true;
  bool _routeCurrent = true;
  @override
  void initState() {
    super.initState();
    _foreground =
        WidgetsBinding.instance.lifecycleState == null ||
        WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
    WidgetsBinding.instance.addObserver(this);
    _schedule();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _routeCurrent = ModalRoute.of(context)?.isCurrent ?? true;
    _schedule();
  }

  @override
  void didUpdateWidget(covariant DepartureCountdown oldWidget) {
    super.didUpdateWidget(oldWidget);
    _schedule();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (_foreground && mounted) setState(() {});
    _schedule();
  }

  void _schedule() {
    _timer?.cancel();
    if (!_foreground || !_routeCurrent || !widget.isActive) return;
    final left = widget.scheduledAt.difference(widget.now());
    if (left <= Duration.zero) return;
    final milliseconds = left.inMilliseconds;
    // One refresh at each displayed minute boundary, and at departure itself.
    final next = milliseconds < 60000
        ? milliseconds
        : (milliseconds % 60000 == 0 ? 60000 : milliseconds % 60000);
    _timer = Timer(Duration(milliseconds: math.max(1, next)), () {
      if (!mounted) return;
      setState(() {});
      _schedule();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Text(
    departureHeadline(widget.scheduledAt, widget.now()),
    style: widget.style,
  );
}

enum PickupPhase { unavailable, stale, approaching, arrived, boarded, ended }

PickupPhase pickupPhase(
  CommuterTripSnapshot? snapshot,
  wire.ReservationDetail? detail,
) {
  if (snapshot == null) return PickupPhase.unavailable;
  final live = snapshot.live;
  if (live.state == wire.LiveTripStateEnum.ended) return PickupPhase.ended;
  if (snapshot.trip.status != wire.TripStatusEnum.active ||
      (detail != null &&
          (detail.reservation.tripId != snapshot.trip.id ||
              detail.trip?.id != snapshot.trip.id))) {
    return PickupPhase.unavailable;
  }
  if (detail?.reservation.status == wire.ReservationStatusEnum.boarded) {
    return PickupPhase.boarded;
  }
  if (!snapshot.fresh) {
    return snapshot.hasPosition ? PickupPhase.stale : PickupPhase.unavailable;
  }
  final pickup = live.riderPickupOccurrenceId;
  if (pickup == null ||
      (detail != null && detail.pickupStop?.occurrenceId != pickup)) {
    return PickupPhase.unavailable;
  }
  if (live.lastReachedStopOccurrenceId == pickup) {
    return _atPickup(snapshot, detail)
        ? PickupPhase.arrived
        : PickupPhase.unavailable;
  }
  return snapshot.pickupEta == null
      ? PickupPhase.unavailable
      : PickupPhase.approaching;
}

bool boardingReady(
  CommuterTripSnapshot? snapshot,
  wire.ReservationDetail? detail,
) => pickupPhase(snapshot, detail) == PickupPhase.arrived;

/// An ETA of zero, a missing ETA, or a last-reached stop alone cannot prove
/// boarding readiness. Require recorded arrival plus a fresh nearby fix.
bool _atPickup(CommuterTripSnapshot? snapshot, wire.ReservationDetail? detail) {
  if (snapshot == null ||
      !snapshot.fresh ||
      snapshot.trip.status != wire.TripStatusEnum.active ||
      detail?.reservation.status != wire.ReservationStatusEnum.reserved) {
    return false;
  }
  if (detail?.reservation.tripId != snapshot.trip.id ||
      detail?.trip?.id != snapshot.trip.id ||
      detail?.trip?.status != wire.ReservationDetailTripStatusEnum.active) {
    return false;
  }
  final pickup = detail?.pickupStop;
  if (pickup == null ||
      snapshot.live.riderPickupOccurrenceId != pickup.occurrenceId ||
      snapshot.live.lastReachedStopOccurrenceId != pickup.occurrenceId) {
    return false;
  }
  final location = snapshot.live.position!.location;
  const radians = math.pi / 180;
  final dLat = (location.latitude - pickup.location.latitude) * radians;
  final dLon = (location.longitude - pickup.location.longitude) * radians;
  final a =
      math.pow(math.sin(dLat / 2), 2) +
      math.cos(location.latitude * radians) *
          math.cos(pickup.location.latitude * radians) *
          math.pow(math.sin(dLon / 2), 2);
  final metres = 6371000 * 2 * math.asin(math.sqrt(a.clamp(0, 1)));
  return metres <= 75;
}

List<wire.StopOccurrence> riderJourneyStops(
  CommuterTripSnapshot snapshot,
  wire.ReservationDetail? detail,
) {
  final stops = snapshot.stops;
  final pickup = stops.indexWhere(
    (s) => s.id == detail?.pickupStop?.occurrenceId,
  );
  final dropoff = stops.indexWhere(
    (s) => s.id == detail?.dropoffStop?.occurrenceId,
  );
  return pickup >= 0 && dropoff > pickup
      ? stops.sublist(pickup, dropoff + 1)
      : stops;
}
