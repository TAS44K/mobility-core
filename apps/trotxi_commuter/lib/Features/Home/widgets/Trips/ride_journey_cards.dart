import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/commuter_trip_tracking.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'package:trotxi_commuter/core/widgets/figma_commuter_icon.dart';
import 'home_journey_card.dart';
import 'ride_actions.dart';
import 'home_journey_presentation.dart';

String rideJourneyName(wire.ReservationDetail? detail) =>
    detail?.pickupStop != null && detail?.dropoffStop != null
    ? '${detail!.pickupStop!.name} → ${detail.dropoffStop!.name}'
    : detail?.route?.name ?? 'Your commute';

/// Figma 2444:1115. Only completed, boarded reservations reach this card.
/// The receipt records when the vehicle run ended.
class CompletedRideSummary extends StatelessWidget {
  const CompletedRideSummary({
    super.key,
    required this.detail,
    required this.onDetails,
    this.onReceipt,
    this.remainingRides,
  });
  final wire.ReservationDetail? detail;
  final VoidCallback onDetails;
  final VoidCallback? onReceipt;
  final int? remainingRides;

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final completedAt = detail?.receipt?.tripCompletedAt.toUtc();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _RideHero(
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 15,
                  backgroundColor: c.actionPrimaryDefault,
                  child: Icon(
                    Icons.check_rounded,
                    color: c.actionOnPrimary,
                    size: 18,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    'TRIP COMPLETED',
                    style: AppTypography.caption.copyWith(
                      color: c.onSurfaceStrong,
                      fontSize: 10,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 22),
            Text(
              rideJourneyName(detail),
              style: AppTypography.title.copyWith(
                color: c.onSurfaceStrong,
                fontSize: 20,
                fontWeight: FontWeight.w700,
                fontFamilyFallback: const ['Inter'],
              ),
            ),
            const SizedBox(height: 6),
            Text(
              completedAt != null
                  ? 'Trip ended ${DateFormat('EEE, d MMM · h:mm a').format(completedAt)}'
                  : detail == null
                  ? 'Thank you for riding with Trotxi.'
                  : DateFormat(
                      'EEE, d MMM',
                    ).format(detail!.reservation.travelDate.toDateTime()),
              style: AppTypography.caption.copyWith(
                color: c.onSurfaceStrong.withValues(alpha: .8),
              ),
            ),
            if (detail?.pickupStop != null && detail?.dropoffStop != null) ...[
              const SizedBox(height: 24),
              Row(
                children: [
                  _StopDot(color: c.actionSecondary),
                  Expanded(
                    child: Container(
                      height: 2,
                      color: c.actionSecondary.withValues(alpha: .5),
                    ),
                  ),
                  _StopDot(color: c.actionSecondary),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Text(
                      detail!.pickupStop!.name,
                      style: AppTypography.caption.copyWith(
                        color: c.onSurfaceStrong,
                      ),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Text(
                      detail!.dropoffStop!.name,
                      textAlign: TextAlign.right,
                      style: AppTypography.caption.copyWith(
                        color: c.onSurfaceStrong,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
        const SizedBox(height: 16),
        AppSurface(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Your ride',
                style: AppTypography.label.copyWith(fontSize: 13),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 24,
                runSpacing: 12,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  _RideStat('Status', 'Completed'),
                  if (detail?.receipt case final receipt?)
                    _RideStat('Rides used', '${receipt.ridesUsed}'),
                  if (remainingRides != null)
                    _RideStat('Remaining', '$remainingRides rides'),
                  TextButton(
                    onPressed: onReceipt ?? onDetails,
                    child: Text(
                      onReceipt == null ? 'View trip' : 'View receipt',
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Figma 2444:836 and 2444:1014 with real, access-checked tracking data.
/// ETA zero/absence never means arrived. Missing ETAs never imply stops passed.
class LiveRideJourney extends StatelessWidget {
  const LiveRideJourney({
    super.key,
    required this.boarded,
    required this.detail,
    required this.snapshot,
    required this.map,
    required this.onBoardingPass,
    required this.onExpand,
    this.onDetails,
    this.quickActions,
    this.boardingCodeTile,
    this.error,
    this.loading = false,
  });
  final bool boarded, loading;
  final wire.ReservationDetail? detail;
  final CommuterTripSnapshot? snapshot;
  final Widget? map;
  final String? error;
  final VoidCallback onBoardingPass, onExpand;
  final VoidCallback? onDetails;
  final Widget? quickActions, boardingCodeTile;

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final live = snapshot;
    final ended = live?.live.state == wire.LiveTripStateEnum.ended;
    final phase = pickupPhase(live, detail);
    final pickupEta = phase == PickupPhase.approaching ? live?.pickupEta : null;
    final ready = !boarded && phase == PickupPhase.arrived;
    final approaching = !boarded && !ready && pickupEta != null && !ended;
    final destination = detail?.dropoffStop?.occurrenceId;
    final destinationEta = live?.fresh == true
        ? live?.etas.where((e) => e.stopOccurrenceId == destination).firstOrNull
        : null;
    final etas = live?.fresh == true
        ? (live!.etas.toList()
            ..sort((a, b) => a.durationSeconds.compareTo(b.durationSeconds)))
        : <wire.StopEta>[];
    final nextEta = etas.firstOrNull;
    final vehicle =
        detail?.trip?.vehiclePlate ??
        detail?.trip?.vehicleLabel ??
        live?.trip.vehicleLabel;
    String? estimatedTime(wire.StopEta? eta) => eta == null || live == null
        ? null
        : 'Est. ${DateFormat('h:mm a').format(live.live.serverTime.toUtc().add(Duration(seconds: eta.durationSeconds)))}';
    final mapEta = boarded ? destinationEta : pickupEta;
    final mapStop = boarded
        ? detail?.dropoffStop?.name
        : detail?.pickupStop?.name;
    final mapPanel = map == null
        ? null
        : ClipRRect(
            borderRadius: BorderRadius.circular(24),
            child: SizedBox(
              height: boarded ? 250 : 180,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  map!,
                  IgnorePointer(
                    child: Align(
                      alignment: Alignment.topCenter,
                      child: Container(
                        height: 110,
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            colors: [
                              c.surfaceElevated.withValues(alpha: .95),
                              c.surfaceElevated.withValues(alpha: 0),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    left: 16,
                    right: 16,
                    top: 16,
                    child: IgnorePointer(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  mapEta != null
                                      ? mapEta.durationSeconds < 60
                                            ? '<1 min'
                                            : '~${(mapEta.durationSeconds / 60).ceil()} min'
                                      : live?.fresh == true
                                      ? 'Live bus'
                                      : live?.hasPosition == true
                                      ? 'Last known position'
                                      : 'Route overview',
                                  style: AppTypography.title.copyWith(
                                    fontSize: boarded && mapEta != null
                                        ? 26
                                        : 16,
                                    fontWeight: FontWeight.w700,
                                    color: c.textPrimary,
                                  ),
                                ),
                                if (mapEta != null)
                                  Text(
                                    approaching
                                        ? 'LIVE · Bus on the way'
                                        : estimatedTime(mapEta)!,
                                    style: AppTypography.caption.copyWith(
                                      fontSize: 10,
                                      color: c.textSecondary,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          if (mapStop != null) ...[
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(
                                    mapStop,
                                    textAlign: TextAlign.right,
                                    style: AppTypography.caption.copyWith(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      color: c.textPrimary,
                                    ),
                                  ),
                                  if (boarded && mapEta != null)
                                    Text(
                                      mapEta.distanceMeters >= 1000
                                          ? '${(mapEta.distanceMeters / 1000).toStringAsFixed(1)} km'
                                          : '${mapEta.distanceMeters.round()} m',
                                      style: AppTypography.caption.copyWith(
                                        fontSize: 10,
                                        color: c.textSecondary,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  if (approaching && detail?.trip?.vehiclePlate != null)
                    Positioned(
                      right: 62,
                      bottom: 26,
                      left: 56,
                      child: Align(
                        alignment: Alignment.centerRight,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            color: c.surfaceElevated,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 3,
                            ),
                            child: Text(
                              detail!.trip!.vehiclePlate!,
                              style: AppTypography.caption.copyWith(
                                color: c.textPrimary,
                                fontSize: 10,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  Positioned(
                    right: 8,
                    bottom: 24,
                    child: IconButton.filledTonal(
                      tooltip: 'Expand map',
                      onPressed: onExpand,
                      style: IconButton.styleFrom(
                        backgroundColor: c.surfaceElevated,
                        foregroundColor: c.textPrimary,
                      ),
                      icon: const Icon(Icons.open_in_full_rounded, size: 20),
                    ),
                  ),
                ],
              ),
            ),
          );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (ready)
          _ReadyHero(
            pickup: detail?.pickupStop?.name,
            vehicle: vehicle,
            vehicleLabel: detail?.trip?.vehicleLabel,
            codeTile: boardingCodeTile,
            onPass: onBoardingPass,
          )
        else if (!boarded || mapPanel == null)
          _RideHero(
            children: [
              JourneyStatusChip(
                label: ended
                    ? 'TRIP ENDED'
                    : approaching
                    ? 'BUS APPROACHING'
                    : boarded
                    ? 'ON BOARD'
                    : 'RIDE CONFIRMED',
                confirmed: !ended && !approaching,
              ),
              const SizedBox(height: 16),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          ended
                              ? 'Updating your trip'
                              : approaching
                              ? pickupEta.durationSeconds < 60
                                    ? 'Less than 1 min away'
                                    : '~${(pickupEta.durationSeconds / 60).ceil()} min away'
                              : boarded
                              ? 'Enjoy your ride'
                              : 'Your seat is reserved',
                          style: AppTypography.title.copyWith(
                            color: c.onSurfaceStrong,
                            fontSize: 24,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          approaching
                              ? 'Arriving at ${detail?.pickupStop?.name ?? 'your pickup'} around ${DateFormat('h:mm a').format(live!.live.serverTime.toUtc().add(Duration(seconds: pickupEta.durationSeconds)))}'
                              : rideJourneyName(detail),
                          style: AppTypography.caption.copyWith(
                            fontSize: 11,
                            color: c.onSurfaceStrong.withValues(alpha: .8),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (!boarded &&
                      detail?.reservation.status ==
                          wire.ReservationStatusEnum.reserved &&
                      MediaQuery.textScalerOf(context).scale(12) <= 18) ...[
                    const SizedBox(width: 10),
                    const SeatReservedBadge(),
                  ],
                ],
              ),
              const SizedBox(height: 18),
              if (approaching)
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (vehicle != null)
                            Text(
                              vehicle,
                              style: AppTypography.label.copyWith(
                                color: c.onSurfaceStrong,
                                fontSize: 13,
                              ),
                            ),
                          if (detail?.trip?.vehicleLabel != null &&
                              detail?.trip?.vehicleLabel != vehicle)
                            Text(
                              detail!.trip!.vehicleLabel!,
                              style: AppTypography.caption.copyWith(
                                color: c.onSurfaceStrong,
                                fontSize: 11,
                              ),
                            ),
                        ],
                      ),
                    ),
                    IconButton.filled(
                      tooltip: RideActions.showPass,
                      onPressed: onBoardingPass,
                      style: IconButton.styleFrom(
                        minimumSize: const Size(48, 48),
                        backgroundColor: c.actionPrimaryDefault,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                      icon: FigmaCommuterIcon(
                        CommuterIcon.boardingCode,
                        color: c.actionOnPrimary,
                      ),
                    ),
                  ],
                ),
              if (!approaching && vehicle != null)
                Text(
                  vehicle,
                  style: AppTypography.label.copyWith(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: c.onSurfaceStrong,
                  ),
                ),
              if (!approaching &&
                  vehicle != null &&
                  detail?.trip?.vehicleLabel != null &&
                  detail?.trip?.vehicleLabel != vehicle) ...[
                const SizedBox(height: 3),
                Text(
                  detail!.trip!.vehicleLabel!,
                  style: AppTypography.caption.copyWith(
                    fontSize: 10,
                    color: c.onSurfaceStrong.withValues(alpha: .8),
                  ),
                ),
              ],
              if (!approaching &&
                  (detail?.pickupStop != null ||
                      detail?.dropoffStop != null)) ...[
                const SizedBox(height: 16),
                JourneyStops(
                  pickup: detail?.pickupStop?.name,
                  dropoff: detail?.dropoffStop?.name,
                  pickupNote: estimatedTime(pickupEta),
                  dropoffNote: estimatedTime(destinationEta),
                ),
              ],
              if (!approaching) const SizedBox(height: 8),
              if (!approaching)
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: onDetails ?? onExpand,
                    child: Text(
                      'View trip',
                      style: TextStyle(color: c.onSurfaceStrong, fontSize: 12),
                    ),
                  ),
                ),
            ],
          ),
        if (loading && live == null)
          const Padding(
            padding: EdgeInsets.only(top: 12),
            child: LinearProgressIndicator(),
          ),
        if (error != null || live?.fresh != true) ...[
          const SizedBox(height: 12),
          Text(
            error ??
                (live?.hasPosition == true
                    ? 'Location updates are delayed. Arrival times may change.'
                    : 'Waiting for a live location update.'),
            style: AppTypography.caption.copyWith(color: c.textSecondary),
          ),
        ],
        if (!boarded && !ended) ...[
          const SizedBox(height: 12),
          JourneyBoardingReminder(
            onBoardingPass: onBoardingPass,
            ready: ready,
            approaching: approaching,
          ),
        ],
        if (!boarded && quickActions != null) ...[
          const SizedBox(height: 20),
          quickActions!,
        ],
        if (mapPanel != null && !ready) ...[
          if (!boarded) const SizedBox(height: 16),
          mapPanel,
        ],
        if (ready) ...[
          const SizedBox(height: 14),
          AppSurface(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Before you board',
                  style: AppTypography.label.copyWith(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 8),
                for (final tip in [
                  'Match the registration number',
                  'Confirm the driver and route',
                  'Use any available seat',
                ])
                  Text(
                    '• $tip',
                    style: AppTypography.caption.copyWith(
                      color: c.textSecondary,
                    ),
                  ),
              ],
            ),
          ),
        ],
        if (boarded && live != null && live.stops.isNotEmpty) ...[
          const SizedBox(height: 16),
          JourneyProgress(snapshot: live, detail: detail),
        ],
        if (boarded && nextEta != null) ...[
          const SizedBox(height: 12),
          AppSurface(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Next estimated stop',
                  style: AppTypography.caption.copyWith(color: c.textSecondary),
                ),
                const SizedBox(height: 6),
                Text(
                  '${live!.stopName(nextEta.stopOccurrenceId)} · ~${(nextEta.durationSeconds / 60).ceil()} min',
                  style: AppTypography.label,
                ),
              ],
            ),
          ),
        ],
        if (boarded && quickActions != null) ...[
          const SizedBox(height: 20),
          quickActions!,
        ],
      ],
    );
  }
}

class _ReadyHero extends StatelessWidget {
  const _ReadyHero({
    required this.pickup,
    required this.vehicle,
    required this.vehicleLabel,
    required this.codeTile,
    required this.onPass,
  });
  final String? pickup, vehicle, vehicleLabel;
  final Widget? codeTile;
  final VoidCallback onPass;

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final code =
        codeTile ??
        TextButton(onPressed: onPass, child: const Text(RideActions.showPass));
    final vehicleTile = Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: c.actionPrimaryDefault.withValues(alpha: .4),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            vehicle ?? 'Bus details unavailable',
            textAlign: TextAlign.center,
            style: AppTypography.label.copyWith(
              color: c.onSurfaceStrong,
              fontSize: 14,
            ),
          ),
          if (vehicleLabel != null && vehicle != vehicleLabel) ...[
            const SizedBox(height: 6),
            Text(
              vehicleLabel!,
              textAlign: TextAlign.center,
              style: AppTypography.caption.copyWith(
                color: c.onSurfaceStrong,
                fontSize: 11,
              ),
            ),
          ],
        ],
      ),
    );
    return _RideHero(
      color: Theme.of(context).brightness == Brightness.dark
          ? const Color(0xff131e18)
          : null,
      children: [
        Text(
          'READY TO BOARD',
          style: AppTypography.label.copyWith(
            color: AppSemanticColors.dark.actionSecondary,
            fontSize: 10,
          ),
        ),
        const SizedBox(height: 14),
        Text(
          'Show your boarding code',
          style: AppTypography.title.copyWith(
            fontSize: 24,
            fontWeight: FontWeight.w700,
            color: c.onSurfaceStrong,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          'Present this code to the driver before entering.',
          style: AppTypography.caption.copyWith(color: c.onSurfaceStrong),
        ),
        const SizedBox(height: 16),
        if (MediaQuery.textScalerOf(context).scale(12) > 18)
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [code, const SizedBox(height: 8), vehicleTile],
          )
        else
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(flex: 4, child: code),
                const SizedBox(width: 10),
                Expanded(flex: 3, child: vehicleTile),
              ],
            ),
          ),
        const SizedBox(height: 16),
        Text(
          pickup ?? 'Your pickup point',
          style: AppTypography.label.copyWith(
            fontSize: 13,
            color: c.onSurfaceStrong,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          'The bus is waiting at your pickup point',
          style: AppTypography.caption.copyWith(
            fontSize: 11,
            color: c.onSurfaceStrong,
          ),
        ),
      ],
    );
  }
}

class JourneyProgress extends StatelessWidget {
  const JourneyProgress({
    super.key,
    required this.snapshot,
    required this.detail,
  });
  final CommuterTripSnapshot snapshot;
  final wire.ReservationDetail? detail;
  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final routeStops = snapshot.stops;
    final stops = riderJourneyStops(snapshot, detail);
    final arrival = routeStops.indexWhere(
      (s) => s.id == snapshot.live.lastReachedStopOccurrenceId,
    );
    final first = stops.isEmpty
        ? -1
        : routeStops.indexWhere((s) => s.id == stops.first.id);
    final last = stops.isEmpty
        ? -1
        : routeStops.indexWhere((s) => s.id == stops.last.id);
    // Arrivals belong to the full route. Keep the rider's leg complete as
    // the bus continues beyond their drop-off, without advancing before pickup.
    final reached = arrival < 0 || first < 0
        ? -1
        : (arrival - first).clamp(-1, stops.length - 1);
    final beyondDropoff = last >= 0 && arrival > last;
    return AppSurface(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Journey progress',
            style: AppTypography.label.copyWith(
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            reached < 0
                ? 'Waiting for a recorded stop arrival.'
                : beyondDropoff
                ? 'Bus passed your drop-off · ${stops.last.name} · Stop ${reached + 1} of ${stops.length}'
                : 'Last arrival · ${routeStops[arrival].name} · Stop ${reached + 1} of ${stops.length}',
            style: AppTypography.caption.copyWith(
              fontSize: 10,
              color: c.textSecondary,
            ),
          ),
          const SizedBox(height: 16),
          LayoutBuilder(
            builder: (context, constraints) {
              final unit = MediaQuery.textScalerOf(context).scale(10) > 15
                  ? 110.0
                  : 72.0;
              final width = stops.length * unit > constraints.maxWidth
                  ? stops.length * unit
                  : constraints.maxWidth;
              return SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: SizedBox(
                  width: width,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (int i = 0; i < stops.length; i++)
                        Expanded(
                          child: Column(
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Container(
                                      height: 2,
                                      color: i == 0
                                          ? Colors.transparent
                                          : i <= reached
                                          ? c.actionSecondary
                                          : c.borderSubtle,
                                    ),
                                  ),
                                  Container(
                                    width: 9,
                                    height: 9,
                                    decoration: BoxDecoration(
                                      color: i <= reached
                                          ? c.actionSecondary
                                          : c.surfaceElevated,
                                      shape: BoxShape.circle,
                                      border: Border.all(
                                        color: i <= reached
                                            ? c.actionSecondary
                                            : c.textSecondary,
                                      ),
                                    ),
                                  ),
                                  Expanded(
                                    child: Container(
                                      height: 2,
                                      color: i == stops.length - 1
                                          ? Colors.transparent
                                          : i < reached
                                          ? c.actionSecondary
                                          : c.borderSubtle,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Text(
                                stops[i].name,
                                textAlign: TextAlign.center,
                                style: AppTypography.caption.copyWith(
                                  fontSize: 10,
                                  color: i <= reached
                                      ? c.textPrimary
                                      : c.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}

class _RideHero extends StatelessWidget {
  const _RideHero({required this.children, this.color});
  final Color? color;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      color: color ?? context.appColors.surfaceStrong,
      borderRadius: BorderRadius.circular(24),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: children,
    ),
  );
}

class _StopDot extends StatelessWidget {
  const _StopDot({required this.color});
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    width: 10,
    height: 10,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
  );
}

class _RideStat extends StatelessWidget {
  const _RideStat(this.label, this.value);
  final String label, value;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        label,
        style: AppTypography.caption.copyWith(
          color: context.appColors.textSecondary,
        ),
      ),
      const SizedBox(height: 6),
      Text(
        value,
        style: AppTypography.label.copyWith(
          color: context.appColors.textPrimary,
        ),
      ),
    ],
  );
}
