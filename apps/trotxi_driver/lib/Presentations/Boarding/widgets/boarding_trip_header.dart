import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

extension BoardingContext on RunController {
  RunDetail? boardingDetail(String runId) {
    final latest = detail.valueOrNull;
    if (currentRun.id != runId ||
        latest?.run.id != runId ||
        latest?.run.assignmentChangedAt != currentRun.assignmentChangedAt) {
      return null;
    }
    return latest;
  }
}

/// Never label an open scanner or keypad with a different assignment.
class BoardingTripHeader extends StatelessWidget {
  const BoardingTripHeader({
    super.key,
    required this.run,
    required this.detail,
  });
  final DriverRun run;
  final RunDetail? detail;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final vehicle = detail?.vehicleRegistration ?? run.vehicleRegistration;
    final stop = detail?.currentStopName;
    final number = detail?.currentStopNumber;
    final total = detail?.stops.length ?? 0;
    final contextStyle = AppTypography.screenContext.copyWith(
      color: colors.textSecondary,
      fontSize: 14,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          run.routeName,
          style: AppTypography.title.copyWith(color: colors.textPrimary),
        ),
        const SizedBox(height: AppSpacing.space4),
        Text(
          [
            CorridorTime.hhmm(run.scheduledAt),
            if (vehicle != null && vehicle.trim().isNotEmpty)
              vehicle
            else
              'Bus details pending',
          ].join(' · '),
          style: contextStyle,
        ),
        if (total > 0)
          Text(
            number == null || stop == null
                ? '$total ${total == 1 ? 'stop' : 'stops'} · none reported yet'
                : '$stop · Stop $number of $total',
            style: contextStyle,
          ),
      ],
    );
  }
}
