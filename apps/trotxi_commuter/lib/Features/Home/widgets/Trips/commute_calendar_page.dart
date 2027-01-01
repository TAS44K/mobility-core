import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'trip_details_page.dart';
import 'trip_receipt_page.dart';
import 'trip_status.dart';

TripOutcome _outcome(wire.Reservation row) => tripOutcomeOf(
  row.status,
  tripStatus: row.tripStatus?.name,
  journeyConfirmed: row.journeyConfirmed == true,
);

/// Reads one explicit calendar month. It does not infer bookings, holidays or
/// leave days from missing records and never polls for scheduled journeys.
class CommuteCalendarPage extends StatefulWidget {
  const CommuteCalendarPage({
    super.key,
    required this.client,
    this.now = DateTime.now,
    this.onReservationChanged,
  });
  final CommuterApi client;
  final DateTime Function() now;
  final ValueChanged<wire.Reservation>? onReservationChanged;

  @override
  State<CommuteCalendarPage> createState() => _CommuteCalendarPageState();
}

class _CommuteCalendarPageState extends State<CommuteCalendarPage> {
  late final int _session = widget.client.sessionGeneration;
  late DateTime _month;
  late int _selected;
  List<wire.Reservation> _rows = const [];
  bool _loading = true;
  String? _error;
  int _revision = 0;

  @override
  void initState() {
    super.initState();
    final today = widget.now().toUtc();
    _month = DateTime.utc(today.year, today.month);
    _selected = today.day;
    widget.client.membershipRevision.addListener(_load);
    _load();
  }

  @override
  void dispose() {
    widget.client.membershipRevision.removeListener(_load);
    _revision++;
    super.dispose();
  }

  Future<void> _load() async {
    if (_session != widget.client.sessionGeneration) return;
    final revision = ++_revision;
    final month = _month;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final last = DateTime.utc(month.year, month.month + 1, 0);
      final rows = await widget.client.reservations(
        from: wire.Date(month.year, month.month, 1),
        to: wire.Date(last.year, last.month, last.day),
      );
      widget.client.ensureSession(_session);
      if (!mounted || revision != _revision) return;
      setState(
        () => _rows = List.unmodifiable(
          rows.where(
            (row) =>
                row.travelDate.year == month.year &&
                row.travelDate.month == month.month,
          ),
        ),
      );
    } catch (error) {
      if (!mounted ||
          revision != _revision ||
          _session != widget.client.sessionGeneration) {
        return;
      }
      setState(
        () => _error = error is wire.TrotxiException
            ? error.message
            : 'Could not load this month. Please try again.',
      );
    } finally {
      if (mounted &&
          revision == _revision &&
          _session == widget.client.sessionGeneration) {
        setState(() => _loading = false);
      }
    }
  }

  void _move(int amount) {
    setState(() {
      _month = DateTime.utc(_month.year, _month.month + amount);
      _selected = 1;
      _rows = const [];
    });
    _load();
  }

  void _replaceReservation(wire.Reservation row) {
    if (!mounted || _session != widget.client.sessionGeneration) return;
    setState(
      () => _rows = List.unmodifiable(
        _rows.map((previous) => previous.id == row.id ? row : previous),
      ),
    );
    widget.onReservationChanged?.call(row);
  }

  void _openReport() => Navigator.of(context).push<void>(
    MaterialPageRoute(
      builder: (_) => CommuteReportPage(
        client: widget.client,
        month: _month,
        reservations: _rows,
        onReservationChanged: _replaceReservation,
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final dayRows =
        _rows.where((row) => row.travelDate.day == _selected).toList()
          ..sort((a, b) => a.direction.name.compareTo(b.direction.name));
    return Scaffold(
      appBar: CommuterDetailBar(title: const Text('Commute calendar')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: ListView(
            padding: const AppPageInsets(top: 24, bottom: 24),
            children: [
              const AppPageHeading(
                title: 'Your commute activity',
                subtitle:
                    'Review your recorded journeys and upcoming confirmations.',
              ),
              const SizedBox(height: 20),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      DateFormat('MMMM yyyy').format(_month),
                      style: AppTypography.title,
                    ),
                  ),
                  IconButton(
                    tooltip: 'Previous month',
                    onPressed: () => _move(-1),
                    icon: const Icon(Icons.chevron_left),
                  ),
                  IconButton(
                    tooltip: 'Next month',
                    onPressed: () => _move(1),
                    icon: const Icon(Icons.chevron_right),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (_loading) const LinearProgressIndicator(),
              if (_error case final error?) ...[
                Text(error, style: TextStyle(color: c.error)),
                TextButton(onPressed: _load, child: const Text('Try again')),
              ],
              const SizedBox(height: 8),
              _calendar(context),
              const SizedBox(height: 16),
              Text(
                'A dot marks recorded journeys. Empty days are not leave days or service cancellations.',
                style: AppTypography.caption.copyWith(color: c.textSecondary),
              ),
              const SizedBox(height: 24),
              Text(
                DateFormat(
                  'EEE · d MMM',
                ).format(DateTime.utc(_month.year, _month.month, _selected)),
                style: AppTypography.label.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 12),
              if (!_loading && _error == null && dayRows.isEmpty)
                const AppSurface(
                  child: Text('No journeys recorded for this day.'),
                ),
              for (final row in dayRows)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _JourneyActivityRow(
                    client: widget.client,
                    row: row,
                    onChanged: _replaceReservation,
                  ),
                ),
              const SizedBox(height: 20),
              if (!_loading && _error == null) ...[
                AppSurface(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${DateFormat('MMMM').format(_month)} summary',
                        style: AppTypography.label.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        '${_rows.length} recorded ${_rows.length == 1 ? 'journey' : 'journeys'}',
                        style: AppTypography.caption.copyWith(
                          color: c.textSecondary,
                        ),
                      ),
                      const SizedBox(height: 8),
                      TextButton(
                        onPressed: _openReport,
                        child: const Text('View report'),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _calendar(BuildContext context) {
    final c = context.appColors;
    final offset = _month.weekday - 1;
    final days = DateTime.utc(_month.year, _month.month + 1, 0).day;
    final cells = ((offset + days) / 7).ceil() * 7;
    final scaler = MediaQuery.textScalerOf(context);
    final cellWidth = math.max(44.0, scaler.scale(14) * 2.2 + 12);
    final cellHeight = math.max(44.0, scaler.scale(20) + 12);
    return LayoutBuilder(
      builder: (context, constraints) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: SizedBox(
          width: math.max(cellWidth * 7, constraints.maxWidth),
          child: Column(
            children: [
              Row(
                children: [
                  for (final day in ['M', 'T', 'W', 'T', 'F', 'S', 'S'])
                    Expanded(
                      child: Center(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Text(
                            day,
                            style: AppTypography.caption.copyWith(
                              color: c.textSecondary,
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              for (int week = 0; week < cells ~/ 7; week++)
                Row(
                  children: [
                    for (int weekday = 0; weekday < 7; weekday++)
                      Expanded(
                        child: Builder(
                          builder: (_) {
                            final day = week * 7 + weekday - offset + 1;
                            if (day < 1 || day > days) {
                              return SizedBox(height: cellHeight);
                            }
                            final hasJourneys = _rows.any(
                              (row) => row.travelDate.day == day,
                            );
                            final selected = _selected == day;
                            return Semantics(
                              selected: selected,
                              label:
                                  '${DateFormat('d MMMM yyyy').format(DateTime.utc(_month.year, _month.month, day))}${hasJourneys ? ', journeys recorded' : ''}',
                              button: true,
                              excludeSemantics: true,
                              child: InkWell(
                                key: ValueKey('calendar-day-$day'),
                                borderRadius: BorderRadius.circular(12),
                                onTap: () => setState(() => _selected = day),
                                child: Container(
                                  height: cellHeight,
                                  decoration: BoxDecoration(
                                    color: selected
                                        ? c.actionPrimaryDefault
                                        : Colors.transparent,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Column(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      Text(
                                        '$day',
                                        style: AppTypography.bodySmall.copyWith(
                                          color: selected
                                              ? c.actionOnPrimary
                                              : c.textPrimary,
                                        ),
                                      ),
                                      const SizedBox(height: 3),
                                      Container(
                                        width: 4,
                                        height: 4,
                                        decoration: BoxDecoration(
                                          shape: BoxShape.circle,
                                          color: hasJourneys
                                              ? (selected
                                                    ? c.actionOnPrimary
                                                    : c.actionSecondary)
                                              : Colors.transparent,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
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

class CommuteReportPage extends StatefulWidget {
  CommuteReportPage({
    super.key,
    required this.client,
    required this.month,
    required List<wire.Reservation> reservations,
    this.onReservationChanged,
  }) : reservations = List.unmodifiable(reservations);
  final CommuterApi client;
  final DateTime month;
  final List<wire.Reservation> reservations;
  final ValueChanged<wire.Reservation>? onReservationChanged;

  @override
  State<CommuteReportPage> createState() => _CommuteReportPageState();
}

class _CommuteReportPageState extends State<CommuteReportPage> {
  late List<wire.Reservation> reservations = widget.reservations;
  late final int _session = widget.client.sessionGeneration;

  void _replaceReservation(wire.Reservation row) {
    if (!mounted || _session != widget.client.sessionGeneration) return;
    setState(
      () => reservations = List.unmodifiable(
        reservations.map((previous) => previous.id == row.id ? row : previous),
      ),
    );
    widget.onReservationChanged?.call(row);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final counts = <TripOutcome, int>{};
    for (final row in reservations) {
      final outcome = _outcome(row);
      counts.update(outcome, (count) => count + 1, ifAbsent: () => 1);
    }
    final rows = reservations.toList()
      ..sort((a, b) => b.travelDate.compareTo(a.travelDate));
    return Scaffold(
      appBar: CommuterDetailBar(
        title: Text('${DateFormat('MMMM').format(widget.month)} report'),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              AppPageHeading(
                title: 'Monthly outcomes',
                subtitle: DateFormat('MMMM yyyy').format(widget.month),
              ),
              const SizedBox(height: 20),
              if (rows.isEmpty)
                const AppSurface(
                  child: Text('No journeys recorded for this month.'),
                ),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  for (final outcome in TripOutcome.values)
                    if ((counts[outcome] ?? 0) > 0)
                      Container(
                        constraints: const BoxConstraints(minWidth: 130),
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: c.surfaceElevated,
                          border: Border.all(color: c.borderSubtle),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${counts[outcome]}',
                              style: AppTypography.heading2,
                            ),
                            Text(
                              tripOutcomeLabel(outcome),
                              style: AppTypography.caption.copyWith(
                                color: c.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                ],
              ),
              const SizedBox(height: 24),
              Text(
                'What this means',
                style: AppTypography.label.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Completed journeys require recorded boarding and a completed trip. The calendar shows missed trips, cancellations and journeys with no seat separately. This report is activity history, not a billing statement.',
                style: AppTypography.bodySmall.copyWith(color: c.textSecondary),
              ),
              const SizedBox(height: 24),
              Text(
                'Trip records',
                style: AppTypography.label.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 12),
              for (final row in rows)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _JourneyActivityRow(
                    client: widget.client,
                    row: row,
                    onChanged: _replaceReservation,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _JourneyActivityRow extends StatelessWidget {
  const _JourneyActivityRow({
    required this.client,
    required this.row,
    this.onChanged,
  });
  final CommuterApi client;
  final wire.Reservation row;
  final ValueChanged<wire.Reservation>? onChanged;

  @override
  Widget build(BuildContext context) {
    final outcome = _outcome(row);
    return AppSettingsGroup(
      children: [
        AppSettingsRow(
          icon: outcome == TripOutcome.completed
              ? Icons.check_circle_outline
              : Icons.event_note_outlined,
          title:
              '${DateFormat('d MMM').format(row.travelDate.toDateTime())} · ${directionLabel(row.direction)}',
          subtitle: tripOutcomeLabel(outcome),
          onTap: () => Navigator.of(context).push<void>(
            MaterialPageRoute(
              builder: (_) => TripDetailsPage(
                client: client,
                reservationId: row.id,
                onReservationChanged: onChanged,
                initialReservation: row,
              ),
            ),
          ),
        ),
        if (outcome == TripOutcome.completed)
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: () => Navigator.of(context).push<void>(
                MaterialPageRoute(
                  builder: (_) =>
                      TripReceiptPage(client: client, reservationId: row.id),
                ),
              ),
              child: const Text('Receipt'),
            ),
          ),
      ],
    );
  }
}
