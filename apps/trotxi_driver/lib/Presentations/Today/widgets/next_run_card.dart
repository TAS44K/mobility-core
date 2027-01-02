import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/today_controller.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// The leading assignment. Its action opens pre-trip checks before any start.
class NextRunCard extends StatelessWidget {
  const NextRunCard({
    super.key,
    required this.run,
    required this.onPrimary,
    this.headline,
    this.isBusy = false,
    this.onTap,
  });
  final DriverRun run;
  final VoidCallback onPrimary;
  final RunHeadline? headline;
  final bool isBusy;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final counts = headline;
    final registration = run.vehicleRegistration;
    return Material(
      color: colors.action,
      borderRadius: BorderRadius.circular(24),
      child: InkWell(
        onTap: isBusy ? null : onTap,
        borderRadius: BorderRadius.circular(24),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                run.isActive ? 'TRIP IN PROGRESS' : 'NEXT TRIP · ${_timing(run)}',
                style: AppTypography.chipLabel.copyWith(color: colors.onAction),
              ),
              const SizedBox(height: 8),
              Text(
                '${CorridorTime.hhmm(run.scheduledAt)} ${run.routeName}',
                style: AppTypography.heading3.copyWith(color: colors.onAction),
              ),
              if (registration != null || run.wasRecentlyChanged) ...[
                const SizedBox(height: 4),
                Text(
                  [
                    if (run.wasRecentlyChanged) 'Assignment updated',
                    if (registration != null) registration,
                  ].join(' · '),
                  style: AppTypography.caption.copyWith(color: colors.onAction),
                ),
              ],
              if (counts != null) ...[
                const SizedBox(height: 8),
                Text(
                  [
                    '${counts.stops} ${counts.stops == 1 ? 'stop' : 'stops'}',
                    '${counts.riders} booked',
                    if (counts.standby > 0) '${counts.standby} from standby',
                  ].join(' · '),
                  style: AppTypography.bodySmall.copyWith(color: colors.onAction),
                ),
              ],
              const SizedBox(height: 12),
              FilledButton(
                onPressed: isBusy ? null : onPrimary,
                style: FilledButton.styleFrom(
                  backgroundColor: colors.page,
                  foregroundColor: colors.textPrimary,
                  shape: const StadiumBorder(),
                ),
                child: isBusy
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(run.isActive ? 'Continue trip' : 'Start trip'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  static String _timing(DriverRun run) {
    final minutes = run.scheduledAt.difference(DateTime.now()).inMinutes;
    if (minutes < -1) return 'DEPARTURE PASSED';
    if (minutes < 1) return 'DUE NOW';
    if (minutes < 60) return 'IN $minutes MIN';
    return 'IN ${minutes ~/ 60}H ${minutes % 60}M';
  }
}
