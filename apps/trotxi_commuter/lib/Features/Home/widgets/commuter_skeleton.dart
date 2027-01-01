import 'package:flutter/material.dart';
import 'package:trotxi_client/mobile_design.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';

/// Static, decorative shapes. Announce each pending read once, without
/// mounting a ticker on a tab that might be off screen.
class CommuterSkeleton extends StatelessWidget {
  const CommuterSkeleton.home({super.key})
    : label = 'Loading Home',
      children = const [
        _Bar(.58, 20),
        SizedBox(height: 10),
        _Bar(.48, 12),
        SizedBox(height: 20),
        _Journey(),
        SizedBox(height: AppSpacing.sectionGap),
        _Bar(.32, 16),
        SizedBox(height: 16),
        _Summary(),
      ];

  const CommuterSkeleton.journey({super.key})
    : label = 'Loading your journey',
      children = const [_Journey()];

  const CommuterSkeleton.summary(this.label, {super.key})
    : children = const [_Summary()];

  const CommuterSkeleton.trips({super.key})
    : label = 'Loading trips',
      children = const [
        _Bar(.28, 16),
        SizedBox(height: 16),
        _Journey(),
        SizedBox(height: AppSpacing.sectionGap),
        _Bar(.42, 16),
        SizedBox(height: 16),
        _Summary(),
        SizedBox(height: AppSpacing.cardGap),
        _Summary(),
      ];

  const CommuterSkeleton.wallet({super.key})
    : label = 'Loading Wallet',
      children = const [
        _Bar(.4, 16),
        SizedBox(height: 12),
        AppSurface(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _Bar(.4, 12),
              SizedBox(height: 16),
              _Bar(.66, 28),
              SizedBox(height: 16),
              _Bar(.8, 12),
            ],
          ),
        ),
        SizedBox(height: AppSpacing.cardGap),
        _Summary(),
        SizedBox(height: AppSpacing.sectionGap),
        _Bar(.5, 16),
        SizedBox(height: 12),
        _Summary(),
      ];

  final String label;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    container: true,
    liveRegion: true,
    excludeSemantics: true,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: children,
    ),
  );
}

class _Journey extends StatelessWidget {
  const _Journey();

  @override
  Widget build(BuildContext context) => const AppSurface(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _Bar(.32, 16),
        SizedBox(height: 18),
        _Bar(.72, 22),
        SizedBox(height: 10),
        _Bar(.5, 12),
        SizedBox(height: 24),
        _Bar(.65, 12),
        SizedBox(height: 14),
        _Bar(.54, 12),
      ],
    ),
  );
}

class _Summary extends StatelessWidget {
  const _Summary();

  @override
  Widget build(BuildContext context) => const AppSurface(
    padding: EdgeInsets.all(16),
    child: Row(
      children: [
        SizedBox(width: 40, child: _Bar(1, 40)),
        SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [_Bar(.66, 14), SizedBox(height: 8), _Bar(.44, 11)],
          ),
        ),
      ],
    ),
  );
}

class _Bar extends StatelessWidget {
  const _Bar(this.fraction, this.height);

  final double fraction;
  final double height;

  @override
  Widget build(BuildContext context) => FractionallySizedBox(
    widthFactor: fraction,
    alignment: Alignment.centerLeft,
    child: Container(
      height: height,
      decoration: BoxDecoration(
        color: context.appColors.textPrimary.withValues(alpha: .10),
        borderRadius: BorderRadius.circular(8),
      ),
    ),
  );
}
