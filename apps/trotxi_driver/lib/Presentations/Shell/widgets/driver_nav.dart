import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';

/// The five places a driver can be.
enum DriverTab { today, trip, scan, manifest, me }

/// The floating bottom bar from the frames.
///
/// A bar rather than a stack of pushed screens, because Trip, Scan and Manifest
/// are not steps in a sequence: a driver moves between them repeatedly at a
/// single stop, and making that a back-button journey costs taps at exactly the
/// moment there is a queue at the door.
///
/// Trip and Manifest open as soon as the day has a run, started or not: a
/// driver checks who is booked before they pull out, and a manifest you cannot
/// read until you have already started is a manifest read too late.
///
/// Scan is the one that needs a run under way, because a boarding recorded
/// against a trip that never started leaves a run with no start time and no
/// GPS trace, which the lifecycle then refuses to complete.
///
/// Disabled tabs are drawn rather than hidden so the bar never changes shape
/// mid-shift, which is what lets a driver hit a target without looking.
class DriverNav extends StatelessWidget {
  const DriverNav({
    super.key,
    required this.current,
    required this.onSelect,
    this.hasRun = false,
    this.canScan = false,
    this.tripHasAlert = false,
  });

  final DriverTab current;
  final ValueChanged<DriverTab> onSelect;

  /// Whether the day has a run at all. Gates Trip and Manifest.
  final bool hasRun;

  /// Whether a run is actually under way. Gates Scan alone.
  final bool canScan;

  /// The blue dot the file keeps beside Trip for the whole of a live run, even
  /// while another destination is selected. Not an alert in the sense of
  /// something wrong — it is the bar's answer to "is a run still going".
  final bool tripHasAlert;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;

    return SafeArea(
      top: false,
      child: Center(
        // Scaffold gives bottomNavigationBar loose access to the full screen
        // height. Without a height factor Center expands into all of it and
        // vertically centres the bar, covering the page it is meant to sit
        // beneath. Shrink-wrap the vertical axis while retaining the tablet
        // width cap.
        heightFactor: 1,
        child: ConstrainedBox(
          // Page 21 keeps the mount navigation within easy reach instead of
          // stretching five targets across the full windscreen width.
          constraints: const BoxConstraints(maxWidth: 760),
          child: Container(
            margin: const EdgeInsets.fromLTRB(12, 4, 12, 8),
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.space8,
              vertical: AppSpacing.space8,
            ),
            decoration: BoxDecoration(
              // Surface plus a hairline, at radius 38 (Components / Driver phone
              // navigation). White with no border was the earlier build's guess and
              // left the bar floating with no edge against a near-white page.
              color: colors.surface,
              borderRadius: AppRadii.circular(40),
              border: Border.all(color: colors.border),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: .08),
                  blurRadius: 16,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                _Item(
                  tab: DriverTab.today,
                  icon: Icons.home_outlined,
                  label: 'Today',
                  current: current,
                  onSelect: onSelect,
                  colors: colors,
                ),
                _Item(
                  tab: DriverTab.trip,
                  icon: Icons.route_outlined,
                  label: 'Trip',
                  current: current,
                  onSelect: onSelect,
                  colors: colors,
                  enabled: hasRun,
                  alert: tripHasAlert,
                ),
                _Item(
                  tab: DriverTab.scan,
                  icon: Icons.qr_code_scanner_rounded,
                  label: 'Scan',
                  current: current,
                  onSelect: onSelect,
                  colors: colors,
                  enabled: canScan,
                ),
                _Item(
                  tab: DriverTab.manifest,
                  icon: Icons.format_list_bulleted_rounded,
                  label: 'Manifest',
                  current: current,
                  onSelect: onSelect,
                  colors: colors,
                  enabled: hasRun,
                ),
                _Item(
                  tab: DriverTab.me,
                  icon: Icons.person_rounded,
                  label: 'Me',
                  current: current,
                  onSelect: onSelect,
                  colors: colors,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Item extends StatelessWidget {
  const _Item({
    required this.tab,
    required this.icon,
    required this.label,
    required this.current,
    required this.onSelect,
    required this.colors,
    this.enabled = true,
    this.alert = false,
  });

  final DriverTab tab;
  final IconData icon;
  final String label;
  final DriverTab current;
  final ValueChanged<DriverTab> onSelect;
  final AppColors colors;
  final bool enabled;
  final bool alert;

  @override
  Widget build(BuildContext context) {
    final selected = tab == current;
    final tone = !enabled
        ? colors.textMuted
        : selected
        ? colors.action
        : colors.textSecondary;

    return Expanded(
      child: Semantics(
        selected: selected,
        button: true,
        enabled: enabled,
        child: InkWell(
          onTap: enabled ? () => onSelect(tab) : null,
          borderRadius: AppRadii.circular(AppRadii.full),
          child: Container(
            // 56dp-class target, per the file's "touch under motion" rule:
            // these are hit on a windscreen mount by someone not looking.
            constraints: const BoxConstraints(minHeight: 56),
            padding: const EdgeInsets.symmetric(vertical: AppSpacing.space8),
            decoration: BoxDecoration(
              // The heavier surface, so the selected pill reads against the
              // bar rather than disappearing into it.
              color: selected ? colors.surfaceStrong : Colors.transparent,
              borderRadius: AppRadii.circular(AppRadii.full),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Icon(icon, size: 20, color: tone),
                    if (alert && enabled)
                      Positioned(
                        right: -4,
                        top: -2,
                        child: Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            color: colors.info,
                            shape: BoxShape.circle,
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: AppSpacing.space4),
                Text(
                  label,
                  style: AppTypography.caption.copyWith(
                    color: tone,
                    fontSize: 10,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
