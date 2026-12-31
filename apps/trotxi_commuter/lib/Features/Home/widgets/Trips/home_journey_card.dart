import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/figma_commuter_icon.dart';
import 'home_journey_presentation.dart';

class HomeJourneyCard extends StatelessWidget {
  const HomeJourneyCard({
    super.key,
    required this.confirmed,
    required this.onAction,
    this.onDetails,
    this.detail,
    this.seatAllocated = true,
    this.pickup,
    this.dropoff,
    this.route,
    this.departure,
    this.isActive = true,
    this.now = DateTime.now,
  });
  final bool confirmed, seatAllocated, isActive;
  final wire.ReservationDetail? detail;
  final String? pickup, dropoff, route, departure;
  final VoidCallback onAction;
  final VoidCallback? onDetails;
  final DateTime Function() now;

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final day = detail?.reservation.travelDate.toDateTime();
    final utc = now().toUtc();
    final tomorrow =
        day != null && day == DateTime(utc.year, utc.month, utc.day + 1);
    final trip = detail?.trip;
    // A cancelled run's clock no longer describes the replacement bus.
    final reallocating =
        confirmed &&
        !seatAllocated &&
        trip?.status == wire.ReservationDetailTripStatusEnum.cancelled;
    final scheduled = reallocating ? null : trip?.scheduledAt.toUtc();
    final waiting =
        reallocating ||
        confirmed &&
            trip?.status == wire.ReservationDetailTripStatusEnum.scheduled &&
            scheduled != null &&
            !scheduled.isAfter(utc);
    final time = scheduled == null
        ? departure
        : DateFormat('h:mm a').format(scheduled);
    final reserved =
        seatAllocated &&
        detail?.reservation.status == wire.ReservationStatusEnum.reserved &&
        detail?.trip?.status != wire.ReservationDetailTripStatusEnum.cancelled;
    final vehicle = [
      detail?.trip?.vehicleLabel,
      detail?.trip?.vehiclePlate,
    ].whereType<String>().where((s) => s.trim().isNotEmpty).toSet().join(' · ');
    final name = detail?.route?.name ?? route;
    final stops = JourneyStops(
      pickup: detail?.pickupStop?.name ?? pickup,
      dropoff: detail?.dropoffStop?.name ?? dropoff,
      pickupNote: !confirmed || waiting
          ? null
          : scheduled != null && detail?.pickupStop?.ordinal == 0
          ? 'Report by ${DateFormat('h:mm a').format(scheduled.subtract(const Duration(minutes: 10)))}'
          : 'Be ready 10 minutes early',
    );
    final titleStyle = AppTypography.title.copyWith(
      fontSize: 24,
      fontWeight: FontWeight.w700,
      color: c.onSurfaceStrong,
    );
    Widget title() => waiting
        ? Text(
            seatAllocated ? 'Awaiting departure' : 'Awaiting a bus',
            style: titleStyle,
          )
        : confirmed && scheduled != null
        ? DepartureCountdown(
            scheduledAt: scheduled,
            style: titleStyle,
            isActive: isActive,
            now: now,
          )
        : Text(
            confirmed
                ? 'Boarding pass ready'
                : tomorrow
                ? 'Confirm tomorrow’s ride'
                : 'Confirm your ride',
            style: titleStyle,
          );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: c.surfaceStrong,
            borderRadius: BorderRadius.circular(24),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              JourneyStatusChip(
                key: const ValueKey('home-journey-status'),
                label: confirmed
                    ? 'RIDE CONFIRMED'
                    : tomorrow
                    ? 'TOMORROW · ${detail?.reservation.direction == wire.ReservationDirectionEnum.return_ ? 'RETURN' : 'OUTBOUND'}'
                    : 'CONFIRM YOUR JOURNEY',
                confirmed: confirmed,
              ),
              const SizedBox(height: 16),
              LayoutBuilder(
                builder: (context, constraints) {
                  final seat = reserved ? const SeatReservedBadge() : null;
                  if (MediaQuery.textScalerOf(context).scale(12) > 18) {
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        title(),
                        if (seat != null) ...[const SizedBox(height: 10), seat],
                      ],
                    );
                  }
                  return Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(child: title()),
                      if (seat != null) ...[const SizedBox(width: 10), seat],
                    ],
                  );
                },
              ),
              const SizedBox(height: 4),
              Text(
                confirmed
                    ? scheduled != null
                          ? 'Route departure · ${DateFormat('EEEE · h:mm a').format(scheduled)}'
                          : day != null
                          ? DateFormat('EEEE · d MMM').format(day)
                          : 'Your boarding pass is ready.'
                    : 'Review your journey and confirm you are travelling.',
                style: AppTypography.caption.copyWith(
                  fontSize: 11,
                  color: c.onSurfaceStrong.withValues(alpha: .8),
                ),
              ),
              if (!confirmed && time != null) ...[
                const SizedBox(height: 6),
                Text(
                  'Route departure · $time',
                  style: AppTypography.caption.copyWith(
                    color: c.onSurfaceStrong,
                  ),
                ),
              ],
              const SizedBox(height: 20),
              LayoutBuilder(
                builder: (context, constraints) {
                  final action = FilledButton(
                    onPressed: confirmed ? onDetails ?? onAction : onAction,
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(80, 44),
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      shape: const StadiumBorder(),
                    ),
                    child: Text(
                      confirmed ? 'View trip' : 'Review ride',
                      style: const TextStyle(fontSize: 12),
                    ),
                  );
                  final itinerary =
                      stops.pickup != null || stops.dropoff != null
                      ? stops
                      : Text(
                          name ?? 'Your journey',
                          style: AppTypography.label.copyWith(
                            color: c.onSurfaceStrong,
                          ),
                        );
                  if (MediaQuery.textScalerOf(context).scale(12) > 18) {
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        itinerary,
                        const SizedBox(height: 12),
                        Align(alignment: Alignment.centerRight, child: action),
                      ],
                    );
                  }
                  return Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Expanded(child: itinerary),
                      const SizedBox(width: 12),
                      action,
                    ],
                  );
                },
              ),
              if (confirmed) ...[
                const SizedBox(height: 12),
                Text(
                  reserved && vehicle.isNotEmpty
                      ? vehicle
                      : 'Your journey is confirmed. Bus details will follow.',
                  style: AppTypography.caption.copyWith(
                    fontSize: 11,
                    color: c.onSurfaceStrong.withValues(alpha: .8),
                  ),
                ),
              ],
            ],
          ),
        ),
        if (confirmed) ...[
          const SizedBox(height: 12),
          JourneyBoardingReminder(onBoardingPass: onAction, waiting: waiting),
        ],
      ],
    );
  }
}

class JourneyStatusChip extends StatelessWidget {
  const JourneyStatusChip({
    super.key,
    required this.label,
    this.confirmed = false,
  });
  final String label;
  final bool confirmed;
  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: c.actionPrimaryDefault.withValues(alpha: .45),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (confirmed) ...[
              Icon(Icons.check, size: 10, color: c.onSurfaceStrong),
              const SizedBox(width: 4),
            ],
            Flexible(
              child: Text(
                label,
                style: AppTypography.caption.copyWith(
                  fontSize: 9,
                  fontWeight: FontWeight.w600,
                  color: c.onSurfaceStrong,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class SeatReservedBadge extends StatelessWidget {
  const SeatReservedBadge({super.key});
  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    return Container(
      key: const ValueKey('seat-reserved'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: c.actionPrimaryDefault.withValues(alpha: .3),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            'Seat',
            style: AppTypography.caption.copyWith(
              fontSize: 9,
              color: c.onSurfaceStrong.withValues(alpha: .8),
            ),
          ),
          Text(
            'Held',
            style: AppTypography.label.copyWith(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: c.onSurfaceStrong,
            ),
          ),
        ],
      ),
    );
  }
}

class JourneyStops extends StatelessWidget {
  const JourneyStops({
    super.key,
    this.pickup,
    this.dropoff,
    this.pickupNote,
    this.dropoffNote,
  });
  final String? pickup, dropoff, pickupNote, dropoffNote;
  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    Widget stop(String name, String label, String? note, bool first) => Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 5),
          child: Icon(
            Icons.circle,
            size: 9,
            color: first ? c.actionSecondary : c.onSurfaceStrong,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '$label · $name',
                style: AppTypography.label.copyWith(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: c.onSurfaceStrong,
                ),
              ),
              if (note != null) ...[
                const SizedBox(height: 3),
                Text(
                  note,
                  style: AppTypography.caption.copyWith(
                    fontSize: 10,
                    color: c.onSurfaceStrong.withValues(alpha: .8),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (pickup != null) stop(pickup!, 'Pickup', pickupNote, true),
        if (pickup != null && dropoff != null)
          Padding(
            padding: const EdgeInsets.only(left: 4),
            child: Container(
              height: 22,
              width: 1,
              color: c.onSurfaceStrong.withValues(alpha: .35),
            ),
          ),
        if (dropoff != null) stop(dropoff!, 'Drop-off', dropoffNote, false),
      ],
    );
  }
}

class JourneyBoardingReminder extends StatelessWidget {
  const JourneyBoardingReminder({
    super.key,
    required this.onBoardingPass,
    this.ready = false,
    this.approaching = false,
    this.waiting = false,
  });
  final VoidCallback onBoardingPass;
  final bool ready, approaching, waiting;
  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final copy = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          ready
              ? 'Boarding verification'
              : approaching
              ? 'Be ready at your pickup point'
              : 'Boarding reminder',
          style: AppTypography.label.copyWith(
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          ready
              ? 'Code is valid for this trip only.'
              : approaching
              ? 'Your van is close. Keep your boarding pass ready.'
              : waiting
              ? 'Keep your boarding pass ready.'
              : 'Be at your pickup point 10 minutes early.',
          style: AppTypography.caption.copyWith(
            fontSize: 10,
            color: c.textSecondary,
          ),
        ),
      ],
    );
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(ready || approaching ? 18 : 36),
      side: BorderSide(color: c.borderSubtle),
    );
    return Semantics(
      button: true,
      child: Material(
        color: c.surfaceElevated,
        shape: shape,
        child: InkWell(
          customBorder: shape,
          onTap: onBoardingPass,
          child: Tooltip(
            message: 'Show boarding pass',
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 15,
                    backgroundColor: c.backgroundSubtle,
                    child: Icon(
                      ready || approaching ? Icons.check : Icons.timer_outlined,
                      size: 16,
                      color: c.actionSecondary,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(child: copy),
                  if (!approaching) ...[
                    const SizedBox(width: 8),
                    FigmaCommuterIcon(
                      CommuterIcon.boardingCode,
                      color: c.actionSecondary,
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
