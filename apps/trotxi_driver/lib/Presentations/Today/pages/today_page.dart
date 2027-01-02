import 'package:trotxi_client/mobile_design.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Run/pages/run_page.dart';
import 'package:trotxi_driver/Presentations/Today/widgets/next_run_card.dart';
import 'package:trotxi_driver/Presentations/Today/widgets/run_card.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/loadable.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/core/state/today_controller.dart';
import 'package:trotxi_driver/core/state/driver_notifications.dart';
import 'package:trotxi_driver/Presentations/Run/widgets/run_map.dart';
import 'package:trotxi_driver/Presentations/Today/widgets/location_status.dart';
import 'package:trotxi_driver/data/route_map_repository.dart';
import 'package:trotxi_driver/core/widgets/sync_warning.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// Today (prototype frames 14 to 18).
///
/// Five states, and they are not interchangeable. Nothing assigned reads
/// completely differently from everything finished, and a driver at the start
/// of a shift needs to tell them apart at a glance.
class TodayPage extends StatefulWidget {
  const TodayPage({super.key, this.onOpenLeadingTrip});

  final VoidCallback? onOpenLeadingTrip;

  @override
  State<TodayPage> createState() => _TodayPageState();
}

class _TodayPageState extends State<TodayPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<TodayController>().load();
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final controller = context.watch<TodayController>();
    final alerts = context.watch<DriverNotifications?>();
    final board = controller.board;

    // No Scaffold and no AppBar: the shell owns the identity header and the tab
    // bar, and a second app bar here would push the screen's own title down
    // behind one that says the same thing.
    return RefreshIndicator(
      onRefresh: controller.load,
      child: Column(
        children: [
          if (alerts?.notice != null)
            MaterialBanner(
              content: Text(alerts!.notice!),
              actions: [
                TextButton(
                  onPressed: alerts.dismiss,
                  child: const Text('Dismiss'),
                ),
              ],
            ),
          Expanded(child: _body(context, controller, board, colors)),
        ],
      ),
    );
  }

  /// Open a run, giving it its own controller scoped to that route.
  ///
  /// Scoped rather than app-wide: a run's manifest belongs to that run, and a
  /// controller outliving the screen would serve the previous run's riders to
  /// the next one.
  ///
  /// @param context - the calling context.
  /// @param run - the run to open.
  void _openRun(BuildContext context, DriverRun run) {
    final board = context.read<TodayController>().board.valueOrNull;
    if (widget.onOpenLeadingTrip != null &&
        (board?.active ?? board?.next)?.id == run.id) {
      widget.onOpenLeadingTrip!();
      return;
    }
    final trips = context.read<TripsRepository>();
    Navigator.of(context)
        .push(
          MaterialPageRoute<void>(
            builder: (_) => ChangeNotifierProvider(
              create: (_) => RunController(trips: trips, run: run),
              child: Scaffold(
                appBar: AppBar(title: const Text('Trip')),
                body: SafeArea(child: RunPage(run: run)),
              ),
            ),
          ),
        )
        // The run's state may have moved while the driver was in there, so the
        // day is reloaded on the way back rather than showing a stale card.
        .then((_) {
          if (context.mounted) context.read<TodayController>().load();
        });
  }

  Widget _body(
    BuildContext context,
    TodayController controller,
    Loadable<TodayBoard> board,
    AppColors colors,
  ) {
    // Only a first load blanks the screen. A refresh keeps the day visible and
    // lets the indicator carry the news, because a driver mid-shift is reading
    // this to decide what to do next.
    if (board.isInitialLoad) {
      return const Center(child: CircularProgressIndicator());
    }

    final data = board.valueOrNull;
    if (data == null) {
      return _ScrollableMessage(
        title: 'Could not load your day',
        detail: board is Failure<TodayBoard>
            ? board.message
            : 'Pull down to try again.',
        colors: colors,
      );
    }

    final assigned = [
      if (data.active != null) data.active!,
      if (data.next != null) data.next!,
      ...data.later,
      ...data.completed,
    ].length;

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.phoneEdge,
        vertical: AppSpacing.space8,
      ),
      children: [
        Text(
          'Today',
          style: AppTypography.heading2.copyWith(
            color: colors.textPrimary,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: AppSpacing.space4),
        Text(
          // "Tuesday, 18 August · 3 trips assigned" in the frame. The count is
          // everything on the board, finished included: a driver reading "3
          // trips assigned" at 16:00 means the day they were given, not what is
          // left of it.
          // The corridor's day, not the device's. The board below is fetched
          // for the corridor day, and labelling it with a local date that has
          // not rolled over yet would date a driver's runs to yesterday.
          '${_longDate(CorridorTime.todayDate())} · ${assigned == 0
              ? 'no trips'
              : assigned == 1
              ? '1 trip'
              : '$assigned trips'} assigned',
          style: AppTypography.bodySmall.copyWith(
            color: colors.textSecondary,
            fontSize: 12,
          ),
        ),
        const SizedBox(height: AppSpacing.space16),
        if (board is Failure<TodayBoard>) ...[
          SyncWarning(
            title: 'Schedule sync failed',
            message: board.message,
            retry: controller.load,
          ),
          const SizedBox(height: AppSpacing.space16),
        ],
        if (data.isEmpty)
          const _NoAssignmentCard()
        else if (data.isDayDone)
          _DayDone(completed: data.completed.length, colors: colors)
        else ...[
          // One leading card, whether it is running or about to. The frame gives
          // the same treatment to both: it is the trip that dominates, and
          // which verb it takes is a detail inside it.
          if (data.active != null || data.next != null) ...[
            NextRunCard(
              run: (data.active ?? data.next)!,
              headline: data.headline,
              isBusy: controller.busyRunId == (data.active ?? data.next)!.id,
              // Starting belongs to pre-trip, including required location
              // checks and the publisher. Do not bypass it from the Today card.
              onPrimary: () => _openRun(context, (data.active ?? data.next)!),
              onTap: () => _openRun(context, (data.active ?? data.next)!),
            ),
            const SizedBox(height: AppSpacing.space12),
            if (context.read<RouteMapRepository?>() != null)
              _TodayMap(run: (data.active ?? data.next)!)
            else
              TodayLocationStatus(activeRun: data.active),
            const SizedBox(height: AppSpacing.space16),
          ],
          if (data.later.isNotEmpty) ...[
            _SectionLabel(text: 'Later today', colors: colors),
            const SizedBox(height: AppSpacing.space8),
            for (final run in data.later) ...[
              RunCard(
                run: run,
                onTap: () => _openRun(context, run),
              ),
              const SizedBox(height: AppSpacing.space8),
            ],
            const SizedBox(height: AppSpacing.space16),
          ],
          if (data.completed.isNotEmpty) ...[
            _SectionLabel(text: 'Completed', colors: colors),
            const SizedBox(height: AppSpacing.space8),
            for (final run in data.completed) ...[
              RunCard(run: run),
              const SizedBox(height: AppSpacing.space8),
            ],
          ],
        ],
        if (data.active == null && data.next == null)
          const TodayLocationStatus(),
        const SizedBox(height: 12),
      ],
    );
  }
}

class _TodayMap extends StatelessWidget {
  const _TodayMap({required this.run});

  final DriverRun run;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Material(
      color: colors.surface,
      borderRadius: AppRadii.circular(AppRadii.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  'Route map',
                  style: AppTypography.label.copyWith(color: colors.textPrimary),
                ),
                if (run.isActive)
                  TodayLocationStatus(activeRun: run, compact: true)
                else
                  Text(
                    'GPS off until trip starts',
                    style: AppTypography.caption.copyWith(color: colors.textSecondary),
                  ),
              ],
            ),
          ),
          RunMap(
            key: ValueKey(run.id),
            routeId: run.routeId,
            runId: run.id,
            isActive: run.isActive,
            height: 168,
            onExpand: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => Scaffold(
                  appBar: AppBar(title: Text(run.routeName)),
                  body: SafeArea(
                    child: RunMap(
                      routeId: run.routeId,
                      runId: run.id,
                      isActive: run.isActive,
                      interactive: true,
                      height: double.infinity,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _NoAssignmentCard extends StatelessWidget {
  const _NoAssignmentCard();

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Container(
      margin: const EdgeInsets.only(top: 16),
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surface,
        border: Border.all(color: colors.border),
        borderRadius: BorderRadius.circular(24),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Align(
            alignment: Alignment.centerRight,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 7),
              decoration: BoxDecoration(
                color: colors.surfaceStrong,
                borderRadius: BorderRadius.circular(24),
              ),
              child: Text(
                'AVAILABLE',
                style: AppTypography.chipLabel.copyWith(
                  color: colors.textPrimary,
                ),
              ),
            ),
          ),
          const SizedBox(height: 18),
          Text(
            'No trips assigned yet',
            style: AppTypography.heading3.copyWith(
              color: colors.textPrimary,
              fontSize: 22,
            ),
          ),
          const SizedBox(height: 14),
          Text(
            'New assignments will appear here when our team schedules your next trip.',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
              fontSize: 12,
            ),
          ),
          const SizedBox(height: 10),
          Text(
            'Check your schedule or pull down to refresh.',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textMuted,
              fontSize: 12,
            ),
          ),
        ],
      ),
    );
  }
}

/// "Tuesday, 18 August", as the frame writes it.
///
/// @param at - the day to render.
/// @returns the long-form date.
String _longDate(DateTime at) => DateFormat('EEEE, d MMMM').format(at);

class _SectionLabel extends StatelessWidget {
  const _SectionLabel({required this.text, required this.colors});

  final String text;
  final AppColors colors;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: AppTypography.title.copyWith(color: colors.textSecondary),
    );
  }
}

/// "You're done for today" (frame 17), which is a different message from having
/// nothing assigned and deserves its own shape.
class _DayDone extends StatelessWidget {
  const _DayDone({required this.completed, required this.colors});

  final int completed;
  final AppColors colors;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.space24),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: AppRadii.circular(AppRadii.lg),
        border: Border.all(color: colors.border),
      ),
      child: Column(
        children: [
          Icon(Icons.check_circle_outline, size: 48, color: colors.success),
          const SizedBox(height: AppSpacing.space16),
          Text(
            "You're done for today",
            style: AppTypography.heading3.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: AppSpacing.space8),
          Text(
            completed == 1 ? '1 trip completed' : '$completed trips completed',
            style: AppTypography.body.copyWith(color: colors.textSecondary),
          ),
        ],
      ),
    );
  }
}

/// A centred message that still scrolls, so pull-to-refresh works on it. A
/// non-scrolling empty state is an empty state you cannot retry from.
class _ScrollableMessage extends StatelessWidget {
  const _ScrollableMessage({
    required this.title,
    required this.detail,
    required this.colors,
  });

  final String title;
  final String detail;
  final AppColors colors;

  @override
  Widget build(BuildContext context) {
    final content = Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.space24,
        vertical: AppSpacing.space48,
      ),
      child: Column(
        children: [
          Text(
            title,
            textAlign: TextAlign.center,
            style: AppTypography.heading3.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: AppSpacing.space8),
          Text(
            detail,
            textAlign: TextAlign.center,
            style: AppTypography.body.copyWith(color: colors.textSecondary),
          ),
        ],
      ),
    );

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      children: [content],
    );
  }
}
