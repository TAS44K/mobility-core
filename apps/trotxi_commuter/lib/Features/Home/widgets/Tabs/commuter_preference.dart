import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'commute_picker.dart';
import 'standby_page.dart';
import '../../../Search/journey_search_page.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/layout/responsive_layout.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/repositories/commute_repository.dart';

/// Requests ops review rather than silently editing a paid commute.
class CommutePreferencesPage extends StatefulWidget {
  const CommutePreferencesPage({super.key, required this.client});

  final CommuterApi client;

  @override
  State<CommutePreferencesPage> createState() => _CommutePreferencesPageState();
}

class _CommutePreferencesPageState extends State<CommutePreferencesPage> {
  CommuteRouteSelection? _routeSelection;
  bool _pauseIfWaitlisted = false;
  bool _busy = false;
  bool _loading = true;
  bool _editing = false;
  String? _error;
  List<CommuteRequest> _requests = [];
  wire.MembershipCommute? _currentCommute;
  bool _needsPlan = false;
  bool _currentCommuteUnavailable = false;
  DateTime _requestedDate = DateTime.now().toUtc();
  final _note = TextEditingController();
  late final _repository = CommuteRepository(widget.client);
  bool get _hasOpen => _requests.any((request) => request.isOpen);

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final requests = await _repository.list();
      if (mounted) setState(() => _requests = requests);
    } catch (error) {
      if (mounted) setState(() => _error = commuteError(error));
    }
    await _loadCurrentCommute();
    if (mounted) setState(() => _loading = false);
  }

  /// The commute the rider has paid for. A failure here must not block
  /// requesting a change, so it only hides the summary card.
  Future<void> _loadCurrentCommute() async {
    final meta = widget.client.metadata;
    try {
      final response = await widget.client.getRiderOwnApi().getMembership(
        xTrotxiClient: meta.app,
        xTrotxiBuild: meta.build,
        xTrotxiPlatform: meta.platform,
      );
      if (!mounted) return;
      setState(() {
        final plan = response.data?.data;
        _currentCommute = plan?.commute;
        _needsPlan =
            plan != null &&
            plan.membership == null &&
            plan.coverage == null &&
            plan.upcomingCoverage == null &&
            plan.commute == null;
        if (_needsPlan) _editing = false;
        _currentCommuteUnavailable = false;
      });
    } catch (_) {
      if (mounted) setState(() => _currentCommuteUnavailable = true);
    }
  }

  String _date(DateTime date) =>
      '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';

  Future<void> _withdraw(CommuteRequest request) async {
    final generation = widget.client.sessionGeneration;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Withdraw commute request?'),
        content: const Text(
          'Your current commute stays unchanged. Any held transfer slot will be released.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep request'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Withdraw'),
          ),
        ],
      ),
    );
    if (confirmed != true ||
        !mounted ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    setState(() => _busy = true);
    try {
      await _repository.withdraw(request.id);
      await _refresh();
    } catch (error) {
      if (mounted) setState(() => _error = commuteError(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // Once a draft exists, it owns both directions. Never restore an older
  // plan leg over an edit the rider has just made.
  CommuteJourney? _journey({required bool going}) {
    final draft = _routeSelection;
    if (draft != null) {
      return CommuteJourney.fromSelection(
        going ? draft.outbound : draft.returning,
      );
    }
    final plan = _currentCommute;
    if (plan == null || _currentCommuteUnavailable) return null;
    final direction = going
        ? wire.CommuteLegViewDirectionEnum.outbound
        : wire.CommuteLegViewDirectionEnum.return_;
    final match = plan.legs
        .where((leg) => leg.direction == direction)
        .singleOrNull;
    return match == null ? null : CommuteJourney.fromPlan(plan.routeId, match);
  }

  Future<void> _onChangeRoute({CommuteJourney? keep}) async {
    if (_busy || _loading) return;
    final generation = widget.client.sessionGeneration;
    final selection = await Navigator.of(context).push<CommuteRouteSelection>(
      MaterialPageRoute(
        builder: (context) =>
            CommutePickerPage(client: widget.client, keep: keep),
      ),
    );
    if (selection == null ||
        !mounted ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    setState(() => _routeSelection = selection);
  }

  Future<void> _onSavePreferences() async {
    final generation = widget.client.sessionGeneration;
    final route = _routeSelection;
    if (_busy || _hasOpen || route == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _repository.submit(
        route.request(
          wire.Date(
            _requestedDate.year,
            _requestedDate.month,
            _requestedDate.day,
          ),
          _pauseIfWaitlisted,
          _note.text.trim(),
        ),
      );
      if (!mounted || widget.client.sessionGeneration != generation) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Request sent to our team. Your commute has not changed yet.',
          ),
        ),
      );
      setState(() {
        _editing = false;
        _routeSelection = null;
        _pauseIfWaitlisted = false;
        _note.clear();
      });
      await _refresh();
    } catch (error) {
      if (!mounted || widget.client.sessionGeneration != generation) return;
      if (error is wire.ApiException && error.code == 'fresh_offer_required') {
        await _prepareOffer(route, generation);
      } else {
        setState(() => _error = commuteError(error));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // The server decides whether this plan needs a separately priced offer.
  // Never turn a commute edit into a new application without review.
  Future<void> _prepareOffer(
    CommuteRouteSelection route,
    int generation,
  ) async {
    final proceed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        scrollable: true,
        title: const Text('A new offer is needed'),
        content: const Text(
          'Your current plan has not changed. Keep both journeys and choose your travel days for a new offer. Your requested date, pause preference and note will not carry over.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Go back'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Prepare offer request'),
          ),
        ],
      ),
    );
    if (!mounted ||
        proceed != true ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) =>
            StandbyPage(client: widget.client, initialSelection: route),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final layout = ResponsiveLayoutInfo.of(context);
    final maxContentWidth = layout.select(
      phone: 520.0,
      tabletPortrait: 680.0,
      tabletLandscape: 960.0,
    );
    final horizontalPadding = layout.select(
      phone: AppSpacing.phoneEdge,
      tabletPortrait: 24.0,
      tabletLandscape: 32.0,
    );

    return Scaffold(
      backgroundColor: colors.backgroundDefault,
      appBar: CommuterDetailBar(title: const Text('My commute')),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: maxContentWidth),
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(
                horizontalPadding,
                12,
                horizontalPadding,
                32,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (!_needsPlan)
                    const AppPageHeading(
                      title: 'Your daily routine.',
                      subtitle:
                          'Manage where and when you travel. Your current commute stays in place until a change is approved.',
                    ),
                  const SizedBox(height: 8),
                  TextButton(
                    onPressed: _busy || _loading ? null : _refresh,
                    child: const Text('Refresh requests'),
                  ),
                  if (_loading) const LinearProgressIndicator(),
                  if (_error != null) Text(_error!, semanticsLabel: _error),
                  const SizedBox(height: 12),
                  _buildSectionTitle(context, 'My current commute'),
                  const SizedBox(height: 12),
                  _buildCurrentCommuteCard(context),
                  if (_requests.isNotEmpty) ...[
                    const SizedBox(height: 24),
                    _buildSectionTitle(context, 'Change requests'),
                    const SizedBox(height: 4),
                  ],
                  for (final request in _requests)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              request.routeName,
                              style: AppTypography.title.copyWith(
                                color: colors.textPrimary,
                              ),
                            ),
                            const SizedBox(height: 10),
                            AppStatusBadge(
                              label: switch (request.status) {
                                'submitted' => 'Request received',
                                'waitlisted' => 'Waiting for availability',
                                'approved' => 'Approved',
                                'applied' => 'Change complete',
                                'rejected' => 'Not available',
                                'withdrawn' || 'cancelled' => 'Withdrawn',
                                _ => 'Request updated',
                              },
                            ),
                            const SizedBox(height: 12),
                            Text(
                              'Requested start: ${DateFormat('d MMM y').format(DateTime.parse(request.requestedDate))}',
                              style: AppTypography.bodySmall,
                            ),
                            if (request.effectiveDate != null)
                              Text(
                                'Effective date: ${request.effectiveDate}. Our team applies the change when ready.',
                              ),
                            if (request.decisionNote != null)
                              Text(request.decisionNote!),
                            if (request.paused)
                              const Text(
                                'Subscription paused. Rides and remaining paid time are preserved. Contact our team to resume before withdrawing.',
                              ),
                            if (request.isOpen && !request.paused)
                              TextButton(
                                onPressed: _busy
                                    ? null
                                    : () => _withdraw(request),
                                child: const Text('Withdraw request'),
                              ),
                          ],
                        ),
                      ),
                    ),
                  if (_hasOpen)
                    const Text(
                      'Your request is with our team. Refresh here for the decision; your current route stays assigned until the change is applied.',
                    ),
                  if (!_hasOpen && _needsPlan) ...[
                    const SizedBox(height: 24),
                    FilledButton(
                      onPressed: () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) =>
                              JourneySearchPage(client: widget.client),
                        ),
                      ),
                      child: const Text('Find my commute'),
                    ),
                  ] else if (!_hasOpen && !_editing) ...[
                    const SizedBox(height: 24),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: _busy || _loading
                            ? null
                            : () => setState(() => _editing = true),
                        style: FilledButton.styleFrom(
                          backgroundColor: colors.actionPrimaryDefault,
                          padding: const EdgeInsets.symmetric(vertical: 16),
                        ),
                        child: Text(
                          'Request a commute change',
                          style: AppTypography.buttonAction.copyWith(
                            color: colors.actionOnPrimary,
                          ),
                        ),
                      ),
                    ),
                  ],
                  if (!_hasOpen && _editing) ...[
                    const SizedBox(height: 24),
                    _buildSectionTitle(context, 'Change your commute'),
                    const SizedBox(height: 12),
                    _buildRouteCard(context),
                    const SizedBox(height: 28),
                    _buildSectionTitle(context, 'Departure times'),
                    const SizedBox(height: 12),
                    _buildTimesCard(context),
                    const SizedBox(height: 28),
                    _buildSectionTitle(
                      context,
                      'When should the change start?',
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton(
                      onPressed: _busy
                          ? null
                          : () async {
                              final now = DateTime.now().toUtc();
                              final picked = await showDatePicker(
                                context: context,
                                initialDate: _requestedDate.isBefore(now)
                                    ? now
                                    : _requestedDate,
                                firstDate: now,
                                lastDate: DateTime(
                                  now.year + 1,
                                  now.month,
                                  now.day,
                                ),
                              );
                              if (picked != null && mounted) {
                                setState(() => _requestedDate = picked);
                              }
                            },
                      child: Text(_date(_requestedDate)),
                    ),
                    const SizedBox(height: AppSpacing.cardGap),
                    _RidePreferenceTile(
                      title: 'Allow a pause if waitlisted',
                      subtitle:
                          'Our team may pause my subscription while I wait. I cannot book rides while paused; unused rides and paid time are preserved.',
                      value: _pauseIfWaitlisted,
                      onChanged: (value) =>
                          setState(() => _pauseIfWaitlisted = value),
                    ),
                    const SizedBox(height: AppSpacing.cardGap),
                    TextField(
                      controller: _note,
                      maxLength: 1000,
                      maxLines: 3,
                      decoration: const InputDecoration(
                        labelText: 'Note for our team (optional)',
                      ),
                    ),
                    const SizedBox(height: 28),
                    SizedBox(
                      width: double.infinity,
                      child: Material(
                        color: colors.actionPrimaryDefault,
                        borderRadius: BorderRadius.circular(30),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(30),
                          onTap:
                              _busy ||
                                  _loading ||
                                  _error != null ||
                                  _routeSelection == null
                              ? null
                              : _onSavePreferences,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 16),
                            child: Center(
                              child: Text(
                                _busy ? 'Sending…' : 'Send request to our team',
                                style: AppTypography.buttonAction.copyWith(
                                  color: colors.actionOnPrimary,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.cardGap),
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                              _editing = false;
                              _routeSelection = null;
                            }),
                      child: const Text('Cancel'),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  String _day(wire.Date date) => DateFormat(
    'd MMM yyyy',
  ).format(DateTime(date.year, date.month, date.day));

  Widget _buildCurrentCommuteCard(BuildContext context) {
    final colors = context.appColors;
    final commute = _currentCommute;
    // Outbound before return, whatever order the API listed them in.
    final legs = <wire.CommuteLegView>[...?commute?.legs]
      ..sort((a, b) => a.direction.name.compareTo(b.direction.name));
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(12),
      ),
      child: commute == null
          ? Text(
              _loading
                  ? 'Loading your commute…'
                  : _currentCommuteUnavailable
                  ? "Couldn't load your current commute. Pull to refresh or try again."
                  : "Choose a route and request an offer to start a commute plan.",
              style: AppTypography.bodySmall.copyWith(
                color: colors.textSecondary,
              ),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  commute.routeName,
                  style: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 8),
                for (final leg in legs)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      '${leg.direction == wire.CommuteLegViewDirectionEnum.outbound ? 'Going' : 'Coming back'}'
                      ' · ${commuteTime(leg.localDeparture)}\n'
                      '${leg.pickupName} to ${leg.dropoffName}',
                      style: AppTypography.caption.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                  ),
                const SizedBox(height: 8),
                Text(
                  commute.effectiveTo == null
                      ? 'Since ${_day(commute.effectiveFrom)}'
                      : '${_day(commute.effectiveFrom)} – ${_day(commute.effectiveTo!)}',
                  style: AppTypography.caption.copyWith(
                    color: colors.textTertiary,
                  ),
                ),
              ],
            ),
    );
  }

  Widget _buildSectionTitle(BuildContext context, String title) {
    final colors = context.appColors;
    return Text(
      title,
      style: AppTypography.label.copyWith(
        color: colors.textPrimary,
        fontWeight: FontWeight.w600,
      ),
    );
  }

  Widget _buildRouteCard(BuildContext context) {
    final colors = context.appColors;
    final name =
        _routeSelection?.routeName ??
        (_currentCommuteUnavailable ? null : _currentCommute?.routeName);
    return Material(
      color: colors.surfaceElevated,
      shape: RoundedRectangleBorder(
        side: BorderSide(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(12),
      ),
      child: ListTile(
        title: Text(
          name ?? 'Choose route',
          style: AppTypography.label.copyWith(color: colors.textPrimary),
        ),
        subtitle: name == null
            ? null
            : Text(
                'Change route',
                style: AppTypography.bodySmall.copyWith(
                  color: colors.actionSecondary,
                ),
              ),
        trailing: const Icon(Icons.chevron_right_rounded),
        onTap: _busy || _loading ? null : () => _onChangeRoute(),
      ),
    );
  }

  Widget _buildTimesCard(BuildContext context) {
    final colors = context.appColors;
    final going = _journey(going: true);
    final comingBack = _journey(going: false);
    return Material(
      color: colors.surfaceElevated,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        side: BorderSide(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        children: [
          _TimeRow(
            label: 'Going',
            journey: going,
            onTap: _busy || _loading
                ? null
                : () => _onChangeRoute(keep: comingBack),
          ),
          Divider(height: 1, color: colors.borderSubtle, indent: 16),
          _TimeRow(
            label: 'Coming back',
            journey: comingBack,
            onTap: _busy || _loading ? null : () => _onChangeRoute(keep: going),
          ),
        ],
      ),
    );
  }
}

/// A complete direction, with its own departure and stops.
class _TimeRow extends StatelessWidget {
  const _TimeRow({
    required this.label,
    required this.journey,
    required this.onTap,
  });

  final String label;
  final CommuteJourney? journey;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final leg = journey;
    return ListTile(
      title: Wrap(
        alignment: WrapAlignment.spaceBetween,
        spacing: 12,
        children: [
          Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          Text(
            leg == null ? 'Choose departure' : commuteTime(leg.departure),
            style: AppTypography.label.copyWith(color: colors.textPrimary),
          ),
        ],
      ),
      subtitle: leg == null
          ? null
          : Text(
              '${leg.pickup} to ${leg.dropoff}',
              style: AppTypography.bodySmall.copyWith(
                color: colors.textSecondary,
              ),
            ),
      trailing: Icon(Icons.chevron_right_rounded, color: colors.iconSubtle),
      onTap: onTap,
    );
  }
}

class _RidePreferenceTile extends StatelessWidget {
  const _RidePreferenceTile({
    required this.title,
    required this.subtitle,
    required this.value,
    required this.onChanged,
  });

  final String title;
  final String subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: AppTypography.caption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
              ],
            ),
          ),
          Switch(
            value: value,
            onChanged: onChanged,
            activeThumbColor: colors.actionPrimaryDefault,
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------
