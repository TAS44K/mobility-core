import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';

/// The Figma Home hero, with live business state supplied by its parent.
/// It does not start timers, issue passes or infer an arrival from a schedule.
class HomeJourneyCard extends StatelessWidget {
  const HomeJourneyCard({
    super.key,
    required this.confirmed,
    required this.onAction,
    this.detail,
    this.seatAllocated = true,
    this.pickup,
    this.dropoff,
    this.route,
    this.departure,
  });
  final bool confirmed, seatAllocated;
  final wire.ReservationDetail? detail;
  final String? pickup, dropoff, route, departure;
  final VoidCallback onAction;

  TextStyle _type(
    double size,
    Color color, {
    FontWeight weight = FontWeight.w400,
  }) => TextStyle(
    fontFamily: 'Poppins',
    fontSize: size,
    height: 1.4,
    color: color,
    fontWeight: weight,
  );

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final day = detail?.reservation.travelDate.toDateTime();
    final utc = DateTime.now().toUtc();
    final today = DateTime(utc.year, utc.month, utc.day);
    final tomorrow = day != null && day == today.add(const Duration(days: 1));
    final direction = detail?.reservation.direction;
    final service = direction == wire.ReservationDirectionEnum.return_
        ? 'RETURN'
        : 'OUTBOUND';
    final time = detail?.trip?.scheduledAt == null
        ? departure
        : DateFormat('h:mm a').format(detail!.trip!.scheduledAt.toUtc());
    final pickupName = detail?.pickupStop?.name ?? pickup;
    final dropoffName = detail?.dropoffStop?.name ?? dropoff;
    final routeName = detail?.route?.name ?? route;
    Widget stop(String name, String label, bool first) => Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 5),
          child: Icon(
            Icons.circle,
            size: 8,
            color: first ? c.actionSecondary : c.onSurfaceStrong,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text.rich(
            TextSpan(
              text: '$label · ',
              style: _type(11, c.onSurfaceStrong.withValues(alpha: .8)),
              children: [
                TextSpan(
                  text: name,
                  style: _type(12, c.onSurfaceStrong, weight: FontWeight.w500),
                ),
              ],
            ),
          ),
        ),
      ],
    );
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: c.surfaceStrong,
        borderRadius: BorderRadius.circular(24),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 12,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              DecoratedBox(
                decoration: BoxDecoration(
                  color: c.actionPrimaryDefault.withValues(alpha: .3),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 5,
                  ),
                  child: Text(
                    confirmed
                        ? 'Your journey is confirmed'
                        : '${tomorrow
                              ? 'TOMORROW'
                              : day == null
                              ? 'YOUR JOURNEY'
                              : DateFormat('EEE, d MMM').format(day).toUpperCase()} · $service',
                    style: _type(
                      10,
                      c.onSurfaceStrong,
                      weight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
              if (!confirmed && time != null)
                Text(
                  time,
                  style: _type(11, c.onSurfaceStrong, weight: FontWeight.w600),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            confirmed
                ? time == null
                      ? 'Boarding pass ready'
                      : 'Departs $time'
                : tomorrow
                ? 'Confirm tomorrow’s ride'
                : 'Confirm your ride',
            style: _type(20, c.onSurfaceStrong, weight: FontWeight.w700),
          ),
          const SizedBox(height: 4),
          Text(
            confirmed
                ? day == null
                      ? 'Your boarding pass is ready.'
                      : DateFormat('EEEE · d MMM').format(day)
                : 'Review your journey and confirm you are travelling.',
            style: _type(11, c.onSurfaceStrong.withValues(alpha: .8)),
          ),
          const SizedBox(height: 12),
          if (routeName != null &&
              (pickupName != null || dropoffName != null)) ...[
            Text(
              routeName,
              style: _type(11, c.onSurfaceStrong, weight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
          ],
          if (pickupName != null || dropoffName != null) ...[
            if (pickupName != null) stop(pickupName, 'Pickup', true),
            if (pickupName != null && dropoffName != null)
              Padding(
                padding: const EdgeInsets.only(left: 3),
                child: SizedBox(
                  height: 14,
                  child: VerticalDivider(
                    width: 1,
                    thickness: 1,
                    color: c.onSurfaceStrong.withValues(alpha: .3),
                  ),
                ),
              ),
            if (dropoffName != null) stop(dropoffName, 'Drop-off', false),
          ] else if (routeName != null)
            Text(
              routeName,
              style: _type(13, c.onSurfaceStrong, weight: FontWeight.w600),
            ),
          if (confirmed && !seatAllocated) ...[
            const SizedBox(height: 12),
            Text(
              'Your boarding pass is ready; bus details will follow.',
              style: _type(11, c.onSurfaceStrong.withValues(alpha: .8)),
            ),
          ],
          const SizedBox(height: 16),
          if (confirmed)
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: onAction,
                icon: const Icon(Icons.qr_code_2_rounded, size: 20),
                label: const Text('Show boarding pass'),
                style: FilledButton.styleFrom(
                  minimumSize: const Size(48, 48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
              ),
            )
          else
            Align(
              alignment: Alignment.centerRight,
              child: FilledButton(
                onPressed: onAction,
                style: FilledButton.styleFrom(
                  minimumSize: const Size(80, 48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
                child: const Text('Review ride'),
              ),
            ),
        ],
      ),
    );
  }
}
