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
    this.driverName,
    this.isBusy = false,
    this.onTap,
  });
  final DriverRun run;
  final VoidCallback onPrimary;
  final RunHeadline? headline;
  final String? driverName;
  final bool isBusy;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final identity = [
      driverName,
      run.vehicleRegistration,
    ].whereType<String>().join(' · ');
    return Material(
      color: colors.action,
      borderRadius: BorderRadius.circular(24),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(24),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                '${CorridorTime.hhmm(run.scheduledAt)} ${run.routeName}',
                style: AppTypography.heading3.copyWith(color: colors.onAction),
              ),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: colors.page,
                  borderRadius: BorderRadius.circular(28),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            run.isActive
                                ? 'TRIP IN PROGRESS'
                                : 'NEXT · ${_timing(run)}',
                            style: AppTypography.chipLabel.copyWith(
                              color: colors.textPrimary,
                              fontSize: 10,
                              letterSpacing: 0,
                            ),
                          ),
                          if (identity.isNotEmpty)
                            Text(
                              identity,
                              style: AppTypography.bodySmall.copyWith(
                                color: colors.textSecondary,
                                fontSize: 11,
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (headline != null) ...[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 7,
                        ),
                        decoration: BoxDecoration(
                          color: colors.surfaceStrong,
                          borderRadius: BorderRadius.circular(24),
                        ),
                        child: Text(
                          '${headline!.riders} ${headline!.riders == 1 ? 'rider' : 'riders'}',
                          style: AppTypography.label.copyWith(
                            color: colors.textPrimary,
                            fontSize: 10,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (run.wasRecentlyChanged) ...[
                const SizedBox(height: 10),
                Text(
                  'Assignment updated',
                  style: AppTypography.caption.copyWith(color: colors.onAction),
                ),
              ],
              if (headline != null) ...[
                const SizedBox(height: 14),
                Text(
                  '${headline!.stops} ${headline!.stops == 1 ? 'stop' : 'stops'} · ${headline!.riders} booked',
                  style: AppTypography.bodySmall.copyWith(
                    color: colors.onAction,
                    fontSize: 12,
                  ),
                ),
              ],
              const SizedBox(height: 16),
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
