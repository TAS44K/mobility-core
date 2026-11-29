import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Run/pages/location_connectivity_page.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/core/widgets/driver_tiles.dart';
import 'package:trotxi_driver/data/position_publisher.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// Reuses accepted GPS receipts. Opening Today never starts location capture.
class TodayLocationStatus extends StatelessWidget {
  const TodayLocationStatus({super.key, this.activeRun});
  final DriverRun? activeRun;

  @override
  Widget build(BuildContext context) {
    final positions = context.watch<PositionPublisher?>();
    final active = activeRun;
    final current = active != null && positions?.runId == active.id;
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
        ? 'Last confirmed ${CorridorTime.hhmm(positions.lastAcknowledgedAt!)} GMT'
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
      child: GpsIndicator(state: state, detail: detail),
    );
  }
}
