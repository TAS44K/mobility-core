import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/widgets/sync_warning.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/board_by_code_page.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/scan_page.dart';
import 'package:trotxi_driver/Presentations/Run/widgets/rider_row.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/loadable.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// The passenger manifest (prototype page 13).
///
/// One list in manifest order, not grouped into waiting and aboard. Grouping
/// was the earlier build's invention and it fights the way the screen is used:
/// a driver is looking for one named person at a door, and moving someone
/// between sections the moment they board makes the row they were just reading
/// jump somewhere else.
///
/// Search exists for the same reason. Eighteen rows is more than anyone scans
/// while a queue waits.
class ManifestPage extends StatefulWidget {
  const ManifestPage({super.key});

  @override
  State<ManifestPage> createState() => _ManifestPageState();
}

class _ManifestPageState extends State<ManifestPage> {
  final _searchController = TextEditingController();
  String get _query => _searchController.text;

  /// Show only the riders boarding at the current or next stop.
  bool _atStopOnly = false;

  @override
  void initState() {
    super.initState();
    _searchController.text =
        PageStorage.maybeOf(context)?.readState(context) as String? ?? '';
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final controller = context.watch<RunController>();
    final data = controller.detail.valueOrNull;

    if (data == null) {
      if (controller.detail case Failure<RunDetail>(:final message)) {
        return Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(message),
              TextButton(
                onPressed: controller.load,
                child: const Text('Try again'),
              ),
            ],
          ),
        );
      }
      return const Center(child: CircularProgressIndicator());
    }

    final stop = data.run.isActive ? data.boardingStop : null;
    final boardingHere = stop == null
        ? const <ManifestRider>[]
        : data.boardingAt(stop);
    final atStopOnly = _atStopOnly && boardingHere.isNotEmpty;
    final riders = _filter(atStopOnly ? boardingHere : data.riders, _query);

    return RefreshIndicator(
      onRefresh: controller.refreshManifest,
      child: ListView(
        key: const PageStorageKey('passenger-scroll'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.space16,
          vertical: AppSpacing.space12,
        ),
        children: [
          Text(
            'Rider list',
            style: AppTypography.heading2.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: AppSpacing.space4),
          Text(
            data.run.routeName,
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          const SizedBox(height: AppSpacing.space16),

          if (controller.detail case Failure<RunDetail>(:final message)) ...[
            SyncWarning(
              title: 'Rider list sync failed',
              message: message,
              retry: controller.load,
            ),
            const SizedBox(height: AppSpacing.space12),
          ],
          if (controller.currentRun.isActive) ...[
            LayoutBuilder(
              builder: (context, constraints) {
                final scan = FilledButton.icon(
                  onPressed: () => _openBoarding(context, controller, scan: true),
                  icon: const Icon(Icons.qr_code_scanner, size: 18),
                  label: const Text('Scan pass'),
                );
                final code = OutlinedButton.icon(
                  onPressed: () =>
                      _openBoarding(context, controller, scan: false),
                  icon: const Icon(Icons.dialpad, size: 18),
                  label: const Text('Enter code'),
                );
                if (constraints.maxWidth < 340 ||
                    MediaQuery.textScalerOf(context).scale(14) > 18) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [scan, const SizedBox(height: 8), code],
                  );
                }
                return Row(
                  children: [
                    Expanded(child: scan),
                    const SizedBox(width: 10),
                    Expanded(child: code),
                  ],
                );
              },
            ),
            const SizedBox(height: AppSpacing.space16),
          ] else
            const Padding(
              padding: EdgeInsets.only(bottom: 12),
              child: Text('Start the trip before scanning passes or entering codes.'),
            ),
          if (data.riders.isNotEmpty) ...[
            TextField(
              controller: _searchController,
              onChanged: (value) {
                PageStorage.maybeOf(context)?.writeState(context, value);
                setState(() {});
              },
              decoration: InputDecoration(
                hintText: 'Search by name or stop',
                prefixIcon: Icon(Icons.search, color: colors.textSecondary),
                filled: true,
                fillColor: colors.surface,
                border: OutlineInputBorder(
                  borderRadius: AppRadii.circular(AppRadii.full),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
            const SizedBox(height: AppSpacing.space12),

            if (stop != null && boardingHere.isNotEmpty) ...[
              Align(
                alignment: Alignment.centerLeft,
                child: FilterChip(
                  label: Text('${boardingHere.length} boarding at ${stop.name}'),
                  selected: atStopOnly,
                  backgroundColor: colors.surface,
                  selectedColor: colors.surfaceStrong,
                  checkmarkColor: colors.textPrimary,
                  side: BorderSide(color: colors.border),
                  labelStyle: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                  ),
                  onSelected: (value) => setState(() => _atStopOnly = value),
                ),
              ),
              const SizedBox(height: AppSpacing.space12),
            ],

            _Progress(
              boarded: data.boarded,
              expected: data.expected,
              standby: data.standby,
              colors: colors,
            ),
            const SizedBox(height: AppSpacing.space12),

          ],
          if (data.riders.isEmpty)
            _Empty(
              text: 'Nobody has confirmed a seat on this trip yet.',
              colors: colors,
            )
          else if (riders.isEmpty)
            _Empty(text: 'No passenger matches "$_query".', colors: colors)
          else
            // No wrapping card and no dividers: each row carries its own
            // surface and hairline (Components / Passenger / Manifest Row), so
            // boxing them again would draw a border inside a border.
            for (final rider in riders) ...[
              RiderRow(
                rider: rider,
                // Numbered against the FULL manifest, not the filtered view: a
                // rider who is "#3" must stay #3 when the driver types their
                // name into the search box.
                position: data.riders.indexOf(rider) + 1,
                total: data.riders.length,
                // Both open the detail sheet rather than boarding from the
                // list. The design puts BOARD PASSENGER on the detail frame for
                // a reason: the photo pass only works if the driver has looked
                // at the photo, and a pill that debits a ride off a 44-pixel
                // thumbnail defeats the point of it.
                onAction: rider.boarded
                    ? null
                    : () => _openRider(
                        context,
                        controller,
                        rider,
                        data.riders.indexOf(rider) + 1,
                        data.riders.length,
                      ),
                onTap: () => _openRider(
                  context,
                  controller,
                  rider,
                  data.riders.indexOf(rider) + 1,
                  data.riders.length,
                ),
              ),
              const SizedBox(height: AppSpacing.space8),
            ],
        ],
      ),
    );
  }

  void _openBoarding(
    BuildContext context,
    RunController controller, {
    required bool scan,
  }) {
    if (!controller.currentRun.isActive) return;
    final runId = controller.currentRun.id;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChangeNotifierProvider.value(
          value: controller,
          child: scan
              ? Scaffold(
                  appBar: AppBar(title: const Text('Board passengers')),
                  body: SafeArea(child: ScanPage(runId: runId)),
                )
              : BoardByCodePage(runId: runId),
        ),
      ),
    );
  }

  /// Open one rider, with the photo big enough to check a face against.
  ///
  /// @param context - for the sheet.
  /// @param controller - the run, for the actions.
  /// @param rider - the rider tapped.
  /// @param position - their place in the manifest, counting from one.
  /// @param total - how many riders the manifest holds.
  void _openRider(
    BuildContext context,
    RunController controller,
    ManifestRider rider,
    int position,
    int total,
  ) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => ChangeNotifierProvider.value(
        value: controller,
        child: _RiderSheet(rider: rider, position: position, total: total),
      ),
    );
  }

  /// Match on name or pickup stop, since those are what a driver has in front
  /// of them. Boarding codes are hashed server-side, so searching one is not
  /// possible and the hint promises only what the field can do.
  static List<ManifestRider> _filter(List<ManifestRider> riders, String query) {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return riders;
    return riders
        .where(
          (r) =>
              (r.name ?? '').toLowerCase().contains(q) ||
              (r.pickupStop ?? '').toLowerCase().contains(q),
        )
        .toList();
  }
}

/// "12 of 18 boarded · 6 remaining", with a bar behind it.
class _Progress extends StatelessWidget {
  const _Progress({
    required this.boarded,
    required this.expected,
    required this.standby,
    required this.colors,
  });

  final int boarded;
  final int expected;

  /// Seats filled from the standby pool (#230). Called out because a driver
  /// looking for a familiar face on a standby seat will not find one.
  final int standby;

  final AppColors colors;

  @override
  Widget build(BuildContext context) {
    final remaining = expected - boarded;
    final fraction = expected == 0 ? 0.0 : boarded / expected;

    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.space16,
        vertical: AppSpacing.space12,
      ),
      decoration: BoxDecoration(
        color: colors.surfaceSelected,
        borderRadius: AppRadii.circular(AppRadii.full),
      ),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '$boarded of $expected boarded',
                  style: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
              ),
              Text(
                [
                  if (remaining == 0) 'all aboard' else '$remaining remaining',
                  if (standby > 0) '$standby from the waitlist',
                ].join(' · '),
                style: AppTypography.caption.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.space8),
          ClipRRect(
            borderRadius: AppRadii.circular(AppRadii.full),
            child: LinearProgressIndicator(
              value: fraction,
              minHeight: 6,
              backgroundColor: colors.border,
              valueColor: AlwaysStoppedAnimation(colors.success),
            ),
          ),
        ],
      ),
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty({required this.text, required this.colors});

  final String text;
  final AppColors colors;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: AppSpacing.space48),
    child: Text(
      text,
      textAlign: TextAlign.center,
      style: AppTypography.body.copyWith(color: colors.textSecondary),
    ),
  );
}

/// One rider, opened from the manifest (prototype page 13, detail).
///
/// The photo is the point. It is the server's copy, never the rider's, so a
/// faker cannot supply their own face — and it is shown large because the whole
/// photo-pass fallback rests on the driver actually looking at it before
/// tapping BOARD PASSENGER.
class _RiderSheet extends StatefulWidget {
  const _RiderSheet({
    required this.rider,
    required this.position,
    required this.total,
  });

  final ManifestRider rider;

  /// Their place in the manifest. The design's "Seat · 12A" slot, filled with
  /// something true: trotros do not assign seats (#229).
  final int position;
  final int total;

  @override
  State<_RiderSheet> createState() => _RiderSheetState();
}

class _RiderSheetState extends State<_RiderSheet> {
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final rider = widget.rider;
    final name = rider.name?.trim().isNotEmpty == true
        ? rider.name!.trim()
        : 'Unnamed rider';

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.space24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (rider.avatarUrl != null)
              ClipRRect(
                borderRadius: AppRadii.circular(AppRadii.lg),
                child: Image.network(
                  rider.avatarUrl!,
                  width: 160,
                  height: 160,
                  fit: BoxFit.cover,
                  errorBuilder: (_, _, _) => _NoPhoto(colors: colors),
                ),
              )
            else
              _NoPhoto(colors: colors),
            const SizedBox(height: AppSpacing.space16),
            Text(
              name,
              style: AppTypography.heading2.copyWith(color: colors.textPrimary),
            ),
            const SizedBox(height: AppSpacing.space4),
            Text(
              [
                'No. ${widget.position} of ${widget.total}',
                rider.directionLabel,
                if (rider.isStandby) 'seat from the waitlist',
                if (rider.boarded) 'boarded',
                if (rider.noShow) 'marked no-show',
              ].join(' · '),
              style: AppTypography.bodySmall.copyWith(
                color: colors.textSecondary,
              ),
            ),
            if (rider.pickupStop != null || rider.dropoffStop != null) ...[
              const SizedBox(height: AppSpacing.space8),
              Text(
                [
                  if (rider.pickupStop != null) 'Boards at ${rider.pickupStop}',
                  if (rider.dropoffStop != null)
                    'Gets off at ${rider.dropoffStop}',
                ].join('\n'),
                textAlign: TextAlign.center,
                style: AppTypography.body.copyWith(color: colors.textPrimary),
              ),
            ],
            const SizedBox(height: AppSpacing.space24),

            if (rider.boarded)
              Text(
                'This rider is aboard. Nothing to do.',
                textAlign: TextAlign.center,
                style: AppTypography.body.copyWith(color: colors.success),
              )
            else ...[
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _busy ? null : _board,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(52),
                    shape: RoundedRectangleBorder(
                      borderRadius: AppRadii.circular(AppRadii.full),
                    ),
                  ),
                  child: const Text('BOARD PASSENGER'),
                ),
              ),
              const SizedBox(height: AppSpacing.space8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton(
                  onPressed: _busy ? null : _boardByCode,
                  child: const Text('Board by code'),
                ),
              ),
              if (!rider.noShow) ...[
                const SizedBox(height: AppSpacing.space8),
                SizedBox(
                  width: double.infinity,
                  child: TextButton(
                    onPressed: _busy ? null : _markNoShow,
                    style: TextButton.styleFrom(
                      foregroundColor: colors.danger,
                      minimumSize: const Size.fromHeight(44),
                    ),
                    child: const Text('MARK NO-SHOW'),
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.space8),
              Text(
                rider.noShow
                    ? 'You marked this rider as a no-show. Boarding them now '
                          'still works, and does not charge them twice.'
                    : 'A no-show uses the seat\'s ride. Boarding them later '
                          'still works if they catch up.',
                textAlign: TextAlign.center,
                style: AppTypography.caption.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Board from the photo, with no code (#227).
  Future<void> _board() async {
    setState(() => _busy = true);
    final controller = context.read<RunController>();
    final navigator = Navigator.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final result = await controller.boardFromManifest(
      widget.rider.reservationId,
    );
    if (!mounted) return;
    navigator.pop();
    messenger.showSnackBar(
      SnackBar(content: Text('${result.title}. ${result.detail}')),
    );
  }

  /// Mark them absent, after confirming — this debits the seat's ride.
  Future<void> _markNoShow() async {
    final name = widget.rider.name ?? 'this rider';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Mark no-show?'),
        content: Text(
          '$name did not board at their stop. This uses their ride now. If '
          'they catch up at a later stop you can still board them, and they '
          'will not be charged twice.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Mark no-show'),
          ),
        ],
      ),
    );
    if (!(confirmed ?? false) || !mounted) return;

    setState(() => _busy = true);
    final controller = context.read<RunController>();
    final navigator = Navigator.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final result = await controller.markNoShow(widget.rider.reservationId);
    if (!mounted) return;
    navigator.pop();
    messenger.showSnackBar(SnackBar(content: Text(result.message)));
  }

  /// Fall through to the code path, for when the face is not enough.
  void _boardByCode() {
    final controller = context.read<RunController>();
    Navigator.of(context)
      ..pop()
      ..push(
        MaterialPageRoute<void>(
          builder: (_) => ChangeNotifierProvider.value(
            value: controller,
            child: BoardByCodePage(
              runId: controller.detail.valueOrNull!.run.id,
            ),
          ),
        ),
      );
  }
}

class _NoPhoto extends StatelessWidget {
  const _NoPhoto({required this.colors});

  final AppColors colors;

  @override
  Widget build(BuildContext context) => Container(
    width: 160,
    height: 160,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: colors.surfaceSelected,
      borderRadius: AppRadii.circular(AppRadii.lg),
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.person_outline, size: 48, color: colors.textSecondary),
        const SizedBox(height: AppSpacing.space8),
        Text(
          'No photo',
          style: AppTypography.caption.copyWith(color: colors.textSecondary),
        ),
        Text(
          'Board by code',
          style: AppTypography.caption.copyWith(color: colors.textSecondary),
        ),
      ],
    ),
  );
}
