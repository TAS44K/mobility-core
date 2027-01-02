import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/core/state/driver_location_controller.dart';
import 'package:trotxi_driver/Presentations/Run/pages/location_connectivity_page.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/core/widgets/driver_tiles.dart';
import 'package:trotxi_driver/data/position_publisher.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// Reuses accepted GPS receipts. Opening Today never starts location capture.
class TodayLocationStatus extends StatelessWidget {
  const TodayLocationStatus({super.key, this.activeRun, this.compact = false});
  final bool compact;
  final DriverRun? activeRun;

  @override
  Widget build(BuildContext context) {
    final positions = context.watch<PositionPublisher?>();
    final active = activeRun?.isActive == true ? activeRun : null;
    final current = active != null && positions?.runId == active.id;
    if (active != null &&
        (!current || positions!.state == PositionSharing.idle)) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const GpsIndicator(
            state: GpsState.disabled,
            detail: 'Location is not being shared for this trip.',
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            icon: const Icon(Icons.location_searching),
            label: const Text('Retry location sharing'),
            onPressed: () async {
              // Never attach a stream using Today’s potentially stale trip.
              // The location controller checks the session and live roster.
              final location = context.read<DriverLocationController?>();
              await location?.refresh();
              if (!context.mounted) return;
              final publisher = context.read<PositionPublisher?>();
              if (publisher?.runId != active.id ||
                  publisher?.state == PositionSharing.idle) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text(
                      'Location is still off for this trip. Check your connection and refresh Today.',
                    ),
                  ),
                );
              }
            },
          ),
        ],
      );
    }
    final state = !current
        ? GpsState.inactive
        : switch (positions!.state) {
            PositionSharing.live => GpsState.live,
            PositionSharing.weak => GpsState.weak,
            PositionSharing.checking ||
            PositionSharing.waiting => GpsState.waiting,
            PositionSharing.stale => GpsState.stale,
            PositionSharing.failed => GpsState.failed,
            PositionSharing.blocked => GpsState.disabled,
            PositionSharing.idle => GpsState.inactive,
          };
    final detail = !current
        ? 'Location is shared only during an active trip.'
        : positions!.queuedFixes > 0
        ? '${positions.queuedFixes} positions saved, waiting to upload'
        : positions.lastAcknowledgedAt != null
        ? 'Last confirmed ${CorridorTime.hhmm(positions.lastAcknowledgedAt!)}'
        : 'No position has been confirmed yet';
    return InkWell(
      onTap: active == null || positions == null
          ? null
          : () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => LocationConnectivityPage(run: active),
              ),
            ),
      borderRadius: BorderRadius.circular(20),
      child: compact && state == GpsState.live
          ? ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 48),
              child: Wrap(
                spacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  DecoratedBox(
                    decoration: BoxDecoration(
                      color: context.driverColors.live.withValues(alpha: .16),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 5,
                      ),
                      child: Text(
                        'GPS LIVE',
                        style: Theme.of(context).textTheme.labelSmall,
                      ),
                    ),
                  ),
                  Text(detail, style: Theme.of(context).textTheme.labelSmall),
                ],
              ),
            )
          : GpsIndicator(state: state, detail: detail),
    );
  }
}
