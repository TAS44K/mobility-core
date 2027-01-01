import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// One rider on the manifest.
///
/// The pill on the right is an ACTION, not a label. That is the file's rule
/// made concrete: "status and next action must remain glanceable". A driver
/// scanning the list is looking for who still needs boarding, and a row that
/// only reports state makes them find the person, then find the button.
class RiderRow extends StatelessWidget {
  const RiderRow({
    super.key,
    required this.rider,
    required this.position,
    required this.total,
    this.onAction,
    this.onTap,
  });

  final ManifestRider rider;

  /// This rider's place in the manifest, counting from one.
  ///
  /// The design's trip table shows "Seat · 12A" here. Trotros do not assign
  /// seats (#229), so there is no seat number to print and inventing one would
  /// be worse than leaving it out — a driver reading "12A" aloud sends a rider
  /// hunting for a seat that does not exist.
  ///
  /// The line number is announced to screen readers without claiming a seat assignment.
  final int position;

  /// How many riders the manifest holds. Always the FULL manifest, never the
  /// filtered view — a rider's number must not change when the driver types in
  /// the search box.
  ///
  /// Kept for the semantics label, where a screen reader has no progress line to read it from.
  final int total;

  /// Fired by the pill. Null renders it as a plain state chip, which is what a
  /// boarded rider gets: there is nothing left to do to them.
  final VoidCallback? onAction;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final name = rider.name?.trim().isNotEmpty == true
        ? rider.name!.trim()
        : 'Unnamed rider';

    // Each rider is its own bounded row (Components / Passenger / Manifest
    // Row): surface at radius 14 with a hairline, 14/12 of padding, a 44px
    // avatar. The earlier build ran them together inside one card separated by
    // dividers, which reads as a table rather than as a list of people.
    return Semantics(
      label: 'Number $position of $total',
      child: Material(
        color: colors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: AppRadii.circular(AppRadii.button),
          side: BorderSide(color: colors.border),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.space14,
              vertical: AppSpacing.space12,
            ),
            child: LayoutBuilder(
              builder: (context, constraints) {
                final stacked =
                    constraints.maxWidth < 290 ||
                    MediaQuery.textScalerOf(context).scale(14) > 18;
                final details = Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      name,
                      style: AppTypography.label.copyWith(
                        color: colors.textPrimary,
                      ),
                    ),
                    if (rider.stopLabel case final stop?) ...[
                      const SizedBox(height: 2),
                      Text(
                        stop,
                        style: AppTypography.caption.copyWith(
                          color: colors.textPrimary,
                        ),
                      ),
                    ],
                    const SizedBox(height: 2),
                    Text(
                      _subtitle(rider),
                      style: AppTypography.caption.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                    if (stacked) ...[
                      const SizedBox(height: 10),
                      Align(
                        alignment: Alignment.centerLeft,
                        child: _ActionPill(
                          rider: rider,
                          onAction: onAction,
                          colors: colors,
                        ),
                      ),
                    ],
                  ],
                );
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    _Avatar(url: rider.avatarUrl, name: name, colors: colors),
                    const SizedBox(width: AppSpacing.space10),
                    Expanded(child: details),
                    if (!stacked) ...[
                      const SizedBox(width: 10),
                      _ActionPill(
                        rider: rider,
                        onAction: onAction,
                        colors: colors,
                      ),
                    ],
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }

  /// "Morning · boarded" or "Morning · reserved", as the frame writes it, with
  /// a missing photo called out because that is what sends a driver to the
  /// code instead of the face.
  static String _subtitle(ManifestRider rider) {
    final when = rider.directionLabel;
    // Standby is worth saying before anything else on an unboarded row: the
    // seat was filled from the pool rather than by the rider confirming, so a
    // driver expecting a familiar face gets told why they will not see one.
    final how = rider.isStandby ? '$when · waitlist' : when;
    if (rider.boarded) return '$how · boarded';
    if (rider.noShow) return '$how · marked no-show';
    if (rider.avatarUrl == null) return '$how · no photo';
    return '$how · reserved';
  }
}

class _ActionPill extends StatelessWidget {
  const _ActionPill({
    required this.rider,
    required this.onAction,
    required this.colors,
  });

  final ManifestRider rider;
  final VoidCallback? onAction;
  final AppColors colors;

  @override
  Widget build(BuildContext context) {
    final boarded = rider.boarded;
    // A no-show still offers BOARD: the mark is reversible on purpose, because
    // a rider who catches up at the next stop should not be stuck for it, and
    // the shared ledger key means boarding them costs nothing extra.
    final background = boarded
        ? colors.success
        : (rider.noShow ? colors.warning : colors.action);
    final label = boarded ? 'BOARDED' : 'BOARD';

    // 67 wide in the file (pad 8/12 on a 44 height), not the 84 the earlier
    // build used. The difference is 17 points of name, and on this row the name
    // is the thing being matched to a face — "Akosua Frimpong-Boateng" was
    // losing its surname to the pill.
    final pill = Container(
      constraints: const BoxConstraints(minWidth: 67, minHeight: 44),
      alignment: Alignment.center,
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.space12,
        vertical: AppSpacing.space8,
      ),
      decoration: BoxDecoration(
        color: background,
        borderRadius: AppRadii.circular(AppRadii.full),
      ),
      child: Text(
        label,
        style: AppTypography.caption.copyWith(color: colors.onAction),
      ),
    );

    if (boarded || onAction == null) {
      return Semantics(label: '$label, no action available', child: pill);
    }
    return Semantics(
      button: true,
      label: 'Board ${rider.name ?? 'rider'}',
      child: InkWell(
        onTap: onAction,
        borderRadius: AppRadii.circular(AppRadii.full),
        child: pill,
      ),
    );
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({required this.url, required this.name, required this.colors});

  final String? url;
  final String name;
  final AppColors colors;

  /// A stable colour per person, so the same rider keeps the same disc all
  /// shift and a driver can find them by shape before reading the name.
  Color get _tint {
    const palette = [
      AppPrimitiveColors.successLight,
      AppPrimitiveColors.infoLight,
      AppPrimitiveColors.warningLight,
      AppPrimitiveColors.errorLight,
      AppPrimitiveColors.action,
    ];
    return palette[name.hashCode.abs() % palette.length];
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 44,
      height: 44,
      clipBehavior: Clip.antiAlias,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: _tint, shape: BoxShape.circle),
      child: url == null
          ? Text(
              _initials(name),
              style: AppTypography.label.copyWith(color: Colors.white),
            )
          : Image.network(
              url!,
              width: 44,
              height: 44,
              fit: BoxFit.cover,
              // A photo that will not load must not blank the row: the seat is
              // still taken and the driver still has to account for it.
              errorBuilder: (_, _, _) => Text(
                _initials(name),
                style: AppTypography.label.copyWith(color: Colors.white),
              ),
            ),
    );
  }

  static String _initials(String name) {
    final parts = name
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    if (parts.isEmpty) return '?';
    if (parts.length == 1) return parts.first.characters.first.toUpperCase();
    return (parts.first.characters.first + parts.last.characters.first)
        .toUpperCase();
  }
}
