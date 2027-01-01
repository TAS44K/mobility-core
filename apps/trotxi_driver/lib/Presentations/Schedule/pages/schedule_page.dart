import 'package:trotxi_client/mobile_design.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Run/pages/run_page.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/core/state/today_controller.dart';
import 'package:trotxi_driver/core/widgets/driver_chip.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// Session-only calendar selection shared by Profile and Notifications.
/// Reopening always reads the assigned trips again.
class ScheduleSelection {
  DateTime? month;
  DateTime? day;

  void clear() {
    month = null;
    day = null;
  }
}

/// Schedule and future trips (prototype page 18).
///
/// One paged month read, not thirty-one individual day reads.
/// The grid marks the days that carry work and the agenda below shows the day
/// the driver tapped, both off the same fetch.
///
/// "Planning principle: show only driver-assigned duties" — not a roster of
/// everything the depot runs, only what this driver has been given.
class SchedulePage extends StatefulWidget {
  const SchedulePage({super.key, this.showHeading = true});

  /// False when the navigation bar already provides the page title.
  final bool showHeading;

  @override
  State<SchedulePage> createState() => _SchedulePageState();
}

class _SchedulePageState extends State<SchedulePage> {
  // Both in the corridor's clock, not the device's. West of UTC in the evening
  // the corridor has already rolled over, so opening on the local date would
  // land the driver on a day with no work while their real next run sits on the
  // cell beside it.
  late final ScheduleSelection _selection;
  late DateTime _month;
  late DateTime _selected;

  /// The month's runs, grouped by corridor day. Empty until the first fetch
  /// lands, which is why the grid marks nothing rather than marking wrongly.
  Map<String, List<DriverRun>> _byDay = {};
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _selection = context.read<ScheduleSelection?>() ?? ScheduleSelection();
    final today = CorridorTime.todayDate();
    _month = _selection.month ?? DateTime(today.year, today.month);
    _selected = _selection.day ?? today;
    _load();
  }

  /// Fetch the visible month in one request.
  ///
  /// The range covers the whole month rather than only the cells drawn, which
  /// keeps the grid and the agenda reading from the same set — a day agenda
  /// that disagreed with its own dot is worse than either being absent.
  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    final trips = context.read<TripsRepository>();
    final first = DateTime(_month.year, _month.month);
    final last = DateTime(_month.year, _month.month + 1, 0);

    try {
      final runs = await trips.myRuns(
        from: CorridorTime.calendarDay(first),
        to: CorridorTime.calendarDay(last),
      );
      final grouped = <String, List<DriverRun>>{};
      for (final run in runs) {
        // The stored service day survives a departure delayed past midnight.
        // Do not derive business identity from the editable operational time.
        grouped
            .putIfAbsent(
              run.serviceDate ?? CorridorTime.day(run.scheduledAt),
              () => [],
            )
            .add(run);
      }
      if (mounted) {
        setState(() {
          _byDay = grouped;
          _loading = false;
        });
      }
    } on TrotxiException catch (err) {
      if (mounted) {
        setState(() {
          _error = err.message;
          _loading = false;
        });
      }
    } on Object {
      if (mounted) {
        setState(() {
          _error = 'Could not load your schedule.';
          _loading = false;
        });
      }
    }
  }

  /// Step a month and refetch.
  ///
  /// @param delta - months to move, negative for back.
  void _stepMonth(int delta) {
    setState(() {
      _month = DateTime(_month.year, _month.month + delta);
      final today = CorridorTime.todayDate();
      _selected = today.year == _month.year && today.month == _month.month
          ? today
          : _month;
      _selection
        ..month = _month
        ..day = _selected;
      _byDay = {};
    });
    _load();
  }

  Future<void> _openRun(DriverRun run) async {
    final trips = context.read<TripsRepository>();
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => ChangeNotifierProvider(
          create: (_) => RunController(trips: trips, run: run),
          child: Scaffold(
            appBar: AppBar(title: const Text('Trip')),
            body: SafeArea(child: RunPage(run: run)),
          ),
        ),
      ),
    );
    if (!mounted) return;
    context.read<TodayController?>()?.load();
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final selectedRuns =
        _byDay[CorridorTime.calendarDay(_selected)] ?? const [];

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.phoneEdge,
          vertical: AppSpacing.space20,
        ),
        children: [
          if (widget.showHeading) ...[
            Text(
              'Schedule',
              style: AppTypography.heading2.copyWith(color: colors.textPrimary),
            ),
            const SizedBox(height: AppSpacing.space4),
          ],
          Text(
            'Only the trips assigned to you.',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          const SizedBox(height: AppSpacing.space16),

          Container(
            padding: const EdgeInsets.all(AppSpacing.space12),
            decoration: BoxDecoration(
              color: colors.surface,
              borderRadius: AppRadii.circular(AppRadii.lg),
              border: Border.all(color: colors.border),
            ),
            child: Column(
              children: [
                Row(
                  children: [
                    IconButton(
                      tooltip: 'Previous month',
                      onPressed: _loading ? null : () => _stepMonth(-1),
                      icon: const Icon(Icons.chevron_left),
                    ),
                    Expanded(
                      child: Text(
                        DateFormat('MMMM yyyy').format(_month),
                        textAlign: TextAlign.center,
                        style: AppTypography.label.copyWith(
                          color: colors.textPrimary,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Next month',
                      onPressed: _loading ? null : () => _stepMonth(1),
                      icon: const Icon(Icons.chevron_right),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.space8),
                _MonthGrid(
                  month: _month,
                  selected: _selected,
                  byDay: _byDay,
                  colors: colors,
                  availability: _loading
                      ? 'Loading trips'
                      : _error != null
                      ? 'Trips unavailable'
                      : null,
                  onSelect: (day) => setState(() {
                    _selection.month = _month;
                    _selection.day = _selected = day;
                  }),
                ),
                if (_byDay.values
                    .expand((runs) => runs)
                    .any((run) => run.wasRecentlyChanged))
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Row(
                      children: [
                        Icon(
                          Icons.change_circle_outlined,
                          color: colors.warning,
                          size: 18,
                        ),
                        const SizedBox(width: 6),
                        const Flexible(child: Text('Assignment changed')),
                      ],
                    ),
                  ),
                if (_loading && selectedRuns.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.space8),
                  const LinearProgressIndicator(minHeight: 2),
                ],
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.sectionGap),

          if (_error != null) ...[
            MobileLoadCard.error(message: _error!, retry: _load),
            const SizedBox(height: AppSpacing.cardGap),
          ],
          Text(
            DateFormat('EEEE, d MMMM').format(_selected).toUpperCase(),
            style: AppTypography.caption.copyWith(color: colors.textSecondary),
          ),
          const SizedBox(height: AppSpacing.space8),

          if (_loading && selectedRuns.isEmpty)
            const MobileLoadCard.loading(message: 'Loading schedule…')
          else if (selectedRuns.isEmpty && _error == null)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AppSpacing.space24),
              decoration: BoxDecoration(
                color: colors.surface,
                borderRadius: AppRadii.circular(AppRadii.lg),
                border: Border.all(color: colors.border),
              ),
              child: Text(
                'Nothing assigned on this day.',
                textAlign: TextAlign.center,
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            )
          else
            for (final run in selectedRuns) ...[
              _AgendaRow(run: run, colors: colors, onTap: () => _openRun(run)),
              const SizedBox(height: AppSpacing.cardGap),
            ],
          const SizedBox(height: AppSpacing.space24),
        ],
      ),
    );
  }
}

/// One run in the day agenda.
class _AgendaRow extends StatelessWidget {
  const _AgendaRow({
    required this.run,
    required this.colors,
    required this.onTap,
  });

  final DriverRun run;
  final AppColors colors;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: AppRadii.circular(AppRadii.lg),
        child: Container(
          padding: const EdgeInsets.all(AppSpacing.space16),
          decoration: BoxDecoration(
            color: colors.surface,
            borderRadius: AppRadii.circular(AppRadii.lg),
            border: Border.all(color: colors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      CorridorTime.hhmm(run.scheduledAt),
                      style: AppTypography.title.copyWith(
                        color: colors.textPrimary,
                      ),
                    ),
                  ),
                  const Icon(Icons.chevron_right),
                ],
              ),
              const SizedBox(height: AppSpacing.space8),
              Text(
                run.routeName,
                style: AppTypography.body.copyWith(color: colors.textPrimary),
              ),
              const SizedBox(height: AppSpacing.space4),
              Wrap(
                spacing: AppSpacing.space8,
                runSpacing: AppSpacing.space4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    switch (run.status) {
                      RunStatus.active => 'Running now',
                      RunStatus.completed => 'Finished',
                      RunStatus.cancelled => 'Cancelled',
                      RunStatus.scheduled => 'Scheduled',
                    },
                    style: AppTypography.caption.copyWith(
                      color: run.status == RunStatus.cancelled
                          ? colors.danger
                          : colors.textSecondary,
                    ),
                  ),
                  if (run.wasRecentlyChanged)
                    const DriverChip(
                      label: 'Changed',
                      status: DriverStatus.warning,
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A month laid out Sunday-first, matching the frame's SUN..SAT header.
class _MonthGrid extends StatelessWidget {
  const _MonthGrid({
    required this.month,
    required this.selected,
    required this.byDay,
    required this.availability,
    required this.colors,
    required this.onSelect,
  });

  final DateTime month;
  final DateTime selected;
  final String? availability;

  /// Runs keyed by corridor day. A day with an entry gets a dot.
  final Map<String, List<DriverRun>> byDay;

  final AppColors colors;
  final ValueChanged<DateTime> onSelect;

  @override
  Widget build(BuildContext context) {
    final first = DateTime(month.year, month.month);
    final daysInMonth = DateTime(month.year, month.month + 1, 0).day;
    // weekday is 1=Mon..7=Sun; the grid starts on Sunday, so Sunday is 0.
    final leading = first.weekday % 7;
    final today = CorridorTime.todayDate();

    return Column(
      children: [
        Row(
          children: [
            for (final label in [
              'SUN',
              'MON',
              'TUE',
              'WED',
              'THU',
              'FRI',
              'SAT',
            ])
              Expanded(
                child: Text(
                  label,
                  textAlign: TextAlign.center,
                  style: AppTypography.caption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: AppSpacing.space8),
        GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 7,
            mainAxisExtent: 32 + MediaQuery.textScalerOf(context).scale(20),
          ),
          itemCount: leading + daysInMonth,
          itemBuilder: (context, index) {
            if (index < leading) return const SizedBox.shrink();
            final day = DateTime(month.year, month.month, index - leading + 1);
            final isSelected = _sameDay(day, selected);
            final isToday = _sameDay(day, today);
            final runs = byDay[CorridorTime.calendarDay(day)] ?? const [];
            final changed = runs.any((run) => run.wasRecentlyChanged);

            final date = DateFormat('EEEE, d MMMM y').format(day);
            final count = runs.length == 1 ? '1 trip' : '${runs.length} trips';
            final summary =
                availability ?? '$count, ${changed ? 'changed' : 'unchanged'}';
            return Semantics(
              container: true,
              button: true,
              selected: isSelected,
              excludeSemantics: true,
              label: '$date, $summary',
              onTap: () => onSelect(day),
              child: InkWell(
                onTap: () => onSelect(day),
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  margin: const EdgeInsets.all(2),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: isSelected ? colors.action : Colors.transparent,
                    borderRadius: BorderRadius.circular(12),
                    border: isToday && !isSelected
                        ? Border.all(color: colors.action)
                        : null,
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          '${day.day}',
                          maxLines: 1,
                          style: AppTypography.bodySmall.copyWith(
                            color: isSelected
                                ? colors.onAction
                                : colors.textPrimary,
                          ),
                        ),
                      ),
                      const SizedBox(height: 2),
                      SizedBox(
                        height: 14,
                        child: runs.isEmpty
                            ? null
                            : Icon(
                                changed
                                    ? Icons.change_circle_outlined
                                    : Icons.circle,
                                size: changed ? 14 : 5,
                                color: isSelected
                                    ? colors.onAction
                                    : changed
                                    ? colors.warning
                                    : colors.action,
                              ),
                      ),
                    ],
                  ),
                ),
              ),
            );
          },
        ),
      ],
    );
  }

  static bool _sameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;
}
