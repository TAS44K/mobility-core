import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';

String _day(wire.Date date) => DateFormat('d MMM y').format(date.toDateTime());
wire.Date _date(DateTime value) =>
    wire.Date(value.year, value.month, value.day);

class PlanPausePage extends StatefulWidget {
  const PlanPausePage({
    super.key,
    required this.client,
    this.now = DateTime.now,
  });
  final CommuterApi client;
  final DateTime Function() now;

  @override
  State<PlanPausePage> createState() => _PlanPausePageState();
}

class _PlanPausePageState extends State<PlanPausePage> {
  wire.Membership? _membership;
  wire.PersonalPause? _pause;
  wire.PersonalPausePreview? _preview;
  wire.Date? _start, _resume, _earlyResume;
  bool _loading = true, _busy = false;
  late final int _session = widget.client.sessionGeneration;
  String? _error, _message;
  int _loadRevision = 0;

  DateTime get _tomorrow {
    final utc = widget.now().toUtc();
    return DateTime(utc.year, utc.month, utc.day + 1);
  }

  bool get _open =>
      _pause?.status == wire.PersonalPauseStatusEnum.scheduled ||
      _pause?.status == wire.PersonalPauseStatusEnum.paused;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (_session != widget.client.sessionGeneration ||
        _loading && _loadRevision > 0) {
      return;
    }
    final revision = ++_loadRevision;
    final generation = _session;
    setState(() {
      _loading = true;
      _error = null;
      _preview = null;
      _earlyResume = null;
    });
    try {
      final result = await (
        widget.client.membership(),
        widget.client.personalPause(),
      ).wait;
      widget.client.ensureSession(generation);
      if (mounted && revision == _loadRevision) {
        setState(() {
          _membership = result.$1;
          _pause = result.$2;
        });
      }
    } catch (error) {
      if (mounted &&
          revision == _loadRevision &&
          generation == widget.client.sessionGeneration) {
        setState(() => _error = _errorText(error));
      }
    } finally {
      if (mounted &&
          revision == _loadRevision &&
          generation == widget.client.sessionGeneration) {
        setState(() => _loading = false);
      }
    }
  }

  String _errorText(Object error) => error is wire.TrotxiException
      ? error.message
      : 'Could not update your pause. Refresh before trying again.';

  Future<void> _pick({required bool start, bool earlier = false}) async {
    DateTime first = _tomorrow;
    DateTime last;
    wire.Date? current;
    if (earlier) {
      final afterStart = _pause!.startDate.toDateTime().add(
        const Duration(days: 1),
      );
      if (afterStart.isAfter(first)) first = afterStart;
      last = _pause!.resumeDate.toDateTime().subtract(const Duration(days: 1));
      current = _earlyResume;
    } else if (start) {
      final end = _membership!.coverage!.endsAt!.toUtc();
      last = DateTime(
        end.year,
        end.month,
        end.day,
      ).subtract(const Duration(days: 1));
      current = _start;
    } else {
      first = _start!.toDateTime().add(const Duration(days: 3));
      last = _start!.toDateTime().add(const Duration(days: 14));
      current = _resume;
    }
    if (last.isBefore(first)) {
      setState(
        () => _error =
            'There is no earlier date available. Your existing schedule stays in place.',
      );
      return;
    }
    final initial = current?.toDateTime() ?? first;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial.isBefore(first) || initial.isAfter(last)
          ? first
          : initial,
      firstDate: first,
      lastDate: last,
      helpText: earlier
          ? 'Resume on a travel day'
          : start
          ? 'Start on a travel day'
          : 'Resume on a travel day',
    );
    if (!mounted ||
        picked == null ||
        _session != widget.client.sessionGeneration) {
      return;
    }
    setState(() {
      _error = null;
      _message = null;
      _preview = null;
      if (earlier) {
        _earlyResume = _date(picked);
      } else if (start) {
        _start = _date(picked);
        _resume = null;
      } else {
        _resume = _date(picked);
      }
    });
  }

  Future<void> _submit() async {
    if (_busy || _session != widget.client.sessionGeneration) return;
    if (_session != widget.client.sessionGeneration) return;
    final generation = _session;
    setState(() {
      _busy = true;
      _error = null;
      _message = null;
    });
    try {
      if (_open) {
        await widget.client.resumePause(_pause!.id, _earlyResume!);
        widget.client.ensureSession(generation);
        if (mounted) {
          setState(() {
            _earlyResume = null;
            _message =
                'Your earlier return is scheduled. Confirm each journey again when you are ready.';
          });
        }
        if (mounted) await _load();
      } else if (_preview == null) {
        final preview = await widget.client.previewPause(_start!, _resume!);
        widget.client.ensureSession(generation);
        if (mounted) setState(() => _preview = preview);
      } else {
        final pause = await widget.client.createPause(
          _preview!.startDate,
          _preview!.resumeDate,
        );
        widget.client.ensureSession(generation);
        if (mounted) {
          setState(() {
            _pause = pause;
            _preview = null;
            _message =
                'Your pause is scheduled. Your plan resumes automatically on ${_day(pause.resumeDate)}.';
          });
        }
        if (mounted) await _load();
      }
    } catch (error) {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _error = _errorText(error));
      }
    } finally {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _busy = false);
      }
    }
  }

  Widget _row(String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: context.appColors.textSecondary,
            ),
          ),
        ),
        const SizedBox(width: 16),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: AppTypography.label,
          ),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final pause = _pause;
    final preview = _preview;
    final coverage = _membership?.coverage;
    final canCreate =
        coverage?.endsAt != null &&
        coverage?.state == wire.MembershipCoverageStateEnum.open &&
        _membership?.access.canReserve == true &&
        !_open;
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        appBar: CommuterDetailBar(title: const Text('Pause & resume')),
        body: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: ListView(
              padding: const AppPageInsets(top: 24, bottom: 24),
              children: [
                if (_loading) const LinearProgressIndicator(),
                const SizedBox(height: 12),
                Center(
                  child: CircleAvatar(
                    radius: 32,
                    backgroundColor: c.warning.withValues(alpha: .15),
                    child: Icon(
                      _open
                          ? Icons.pause_rounded
                          : Icons.pause_circle_outline_rounded,
                      color: c.warning,
                      size: 32,
                    ),
                  ),
                ),
                const SizedBox(height: 20),
                Text(
                  _open
                      ? 'Your break is planned.'
                      : 'Take a break from your plan.',
                  textAlign: TextAlign.center,
                  style: AppTypography.pageHeading,
                ),
                const SizedBox(height: 10),
                Text(
                  'Keep your unused rides and paid time. Dates follow Ghana time.',
                  textAlign: TextAlign.center,
                  style: AppTypography.bodySmall.copyWith(
                    color: c.textSecondary,
                  ),
                ),
                const SizedBox(height: 24),
                if (_open && pause != null) ...[
                  AppSurface(
                    child: Column(
                      children: [
                        _row(
                          'Status',
                          pause.status == wire.PersonalPauseStatusEnum.paused
                              ? 'Paused'
                              : 'Scheduled',
                        ),
                        _row('Pause starts', _day(pause.startDate)),
                        _row('Resumes automatically', _day(pause.resumeDate)),
                        if (pause.projectedEndsAt != null)
                          _row(
                            'Expected plan end',
                            DateFormat(
                              'd MMM y',
                            ).format(pause.projectedEndsAt!.toUtc()),
                          ),
                        _row('Unused rides', 'Preserved'),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  const Text(
                    'Need to return sooner? Choose an earlier future travel day. Cancelled journeys are not restored automatically.',
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: _busy
                        ? null
                        : () => _pick(start: false, earlier: true),
                    icon: const Icon(Icons.calendar_today_outlined),
                    label: Text(
                      _earlyResume == null
                          ? 'Choose earlier return'
                          : 'Return ${_day(_earlyResume!)}',
                    ),
                  ),
                ] else if (canCreate) ...[
                  const Text(
                    'One pause per paid period, for 3 to 14 calendar days. Start and return dates must be travel days. Choose a future start date before your plan ends.',
                  ),
                  const SizedBox(height: 16),
                  OutlinedButton.icon(
                    onPressed: _busy ? null : () => _pick(start: true),
                    icon: const Icon(Icons.calendar_today_outlined),
                    label: Text(
                      _start == null
                          ? 'Choose pause start'
                          : 'Starts ${_day(_start!)}',
                    ),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: _busy || _start == null
                        ? null
                        : () => _pick(start: false),
                    icon: const Icon(Icons.event_available_outlined),
                    label: Text(
                      _resume == null
                          ? 'Choose return date'
                          : 'Return ${_day(_resume!)}',
                    ),
                  ),
                  if (preview != null) ...[
                    const SizedBox(height: 20),
                    AppSurface(
                      child: Column(
                        children: [
                          _row('Pause starts', _day(preview.startDate)),
                          _row('Return date', _day(preview.resumeDate)),
                          _row(
                            'Journeys cancelled',
                            '${preview.cancelledReservationIds.length}',
                          ),
                          _row(
                            'Expected plan end',
                            DateFormat(
                              'd MMM y',
                            ).format(preview.projectedEndsAt.toUtc()),
                          ),
                          _row('Ride Credits', 'Stay in your wallet'),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Confirming releases the journeys shown above. Unused rides are preserved and your paid period is extended when the pause ends.',
                    ),
                  ],
                ] else if (!_loading)
                  const Text(
                    'A pause needs an active, unrestricted paid plan. If a route change, renewal or another pause is pending, contact our team before making changes.',
                  ),
                if (_error != null) ...[
                  const SizedBox(height: 16),
                  Text(_error!, style: TextStyle(color: c.error)),
                ],
                if (_message != null) ...[
                  const SizedBox(height: 16),
                  Text(_message!, style: TextStyle(color: c.actionSecondary)),
                ],
                const SizedBox(height: 24),
                if (_open || canCreate)
                  FilledButton(
                    onPressed:
                        _busy ||
                            _loading ||
                            (_open
                                ? _earlyResume == null
                                : _start == null || _resume == null)
                        ? null
                        : _submit,
                    child: Text(
                      _busy
                          ? 'Please wait…'
                          : _open
                          ? 'Confirm earlier return'
                          : preview == null
                          ? 'Review pause'
                          : 'Confirm pause',
                    ),
                  ),
                TextButton(
                  onPressed: _busy || _loading ? null : _load,
                  child: const Text('Refresh plan'),
                ),
                const SizedBox(height: 8),
                Text(
                  'Pausing does not issue a refund or add rides. Card-renewal settings are managed separately in Wallet.',
                  style: AppTypography.caption.copyWith(color: c.textSecondary),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
