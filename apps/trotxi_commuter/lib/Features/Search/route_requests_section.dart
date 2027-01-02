import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';

import '../Home/widgets/Tabs/phone_verification_page.dart';

/// The new-route part of My requests. The waitlist and its payment actions
/// remain available even if this request fails.
class RouteRequestsSection extends StatefulWidget {
  const RouteRequestsSection({
    super.key,
    required this.client,
    required this.initialRequest,
    required this.onChanged,
    required this.onRefresh,
  });

  final CommuterApi client;
  final ({String origin, String destination})? initialRequest;
  final void Function({required bool editing, required bool hasRequests})
  onChanged;
  final Future<void> Function() onRefresh;

  @override
  State<RouteRequestsSection> createState() => RouteRequestsSectionState();
}

class RouteRequestsSectionState extends State<RouteRequestsSection> {
  static const _limit = 5;
  static const _week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  static const _plans = {
    wire.RouteInterestInputPlanEnum.weekly: 'Weekly',
    wire.RouteInterestInputPlanEnum.biweekly: 'Every two weeks',
    wire.RouteInterestInputPlanEnum.monthly: 'Monthly',
  };
  late final _from = TextEditingController(text: widget.initialRequest?.origin);
  late final _to = TextEditingController(
    text: widget.initialRequest?.destination,
  );
  final _note = TextEditingController();
  final _form = GlobalKey<FormState>();
  final _formHeading = GlobalKey();
  final _days = {1, 2, 3, 4, 5};
  var _plan = wire.RouteInterestInputPlanEnum.monthly;
  var _outbound = const TimeOfDay(hour: 7, minute: 0),
      _return = const TimeOfDay(hour: 17, minute: 0);
  var _requests = <wire.RouteInterest>[];
  bool _busy = false, _submitted = false, _verify = false;
  late bool _editing = widget.initialRequest != null;
  bool _loadFailed = false;
  String? _error;
  @override
  void initState() {
    super.initState();
    refresh();
  }

  @override
  void dispose() {
    _from.dispose();
    _to.dispose();
    _note.dispose();
    super.dispose();
  }

  void _notifyParent() =>
      widget.onChanged(editing: _editing, hasRequests: _requests.isNotEmpty);

  void _edit(bool value) {
    setState(() {
      _editing = value;
      _submitted = false;
      _error = null;
      _verify = false;
    });
    _notifyParent();
    if (value) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final heading = _formHeading.currentContext;
        if (heading != null) Scrollable.ensureVisible(heading);
      });
    }
  }

  Future<void> refresh() async {
    if (_busy) return;
    final generation = widget.client.sessionGeneration;
    setState(() {
      _busy = true;
      _loadFailed = false;
    });
    try {
      final rows = await widget.client.routeInterests();
      if (!mounted || generation != widget.client.sessionGeneration) return;
      setState(() {
        _requests = rows.toList();
        if (_requests.length >= _limit) _editing = false;
      });
      _notifyParent();
    } on wire.TrotxiException {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _loadFailed = true);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _clock(TimeOfDay time) =>
      '${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';

  Future<void> _send() async {
    if (_busy) return;
    setState(() {
      _submitted = true;
      _error = null;
      _verify = false;
    });
    if (!_form.currentState!.validate() || _days.isEmpty) return;
    FocusScope.of(context).unfocus();
    final generation = widget.client.sessionGeneration;
    final request = wire.RouteInterestInput(
      (b) => b
        ..origin = _from.text.trim()
        ..destination = _to.text.trim()
        ..outboundTime = _clock(_outbound)
        ..returnTime = _clock(_return)
        ..travelDays.replace(_days.toList()..sort())
        ..plan = _plan
        ..notes = _note.text.trim(),
    );
    setState(() => _busy = true);
    try {
      final item = await widget.client.requestNewRoute(request);
      if (!mounted || generation != widget.client.sessionGeneration) return;
      _from.clear();
      _to.clear();
      _note.clear();
      setState(() {
        if (item.state == wire.RouteInterestStateEnum.pending) {
          _requests = [item, ..._requests.where((r) => r.id != item.id)];
        }
        _editing = false;
        _submitted = false;
      });
      _notifyParent();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) Scrollable.ensureVisible(context);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Request sent. We’ll notify you if there’s an offer.'),
        ),
      );
    } on wire.TrotxiException catch (e) {
      if (!mounted || generation != widget.client.sessionGeneration) return;
      setState(() {
        final code = e is ApiException ? e.code : null;
        _verify = code == 'phone_verification_required';
        _error = switch (code) {
          'duplicate_corridor' =>
            'You already requested this route. Withdraw the earlier request to change it.',
          'interest_limit' => 'Withdraw a request before adding another route.',
          'phone_verification_required' =>
            'Verify your phone number before submitting.',
          'standby_profile_incomplete' =>
            'Add your first and last name in Profile first.',
          _ =>
            'Could not confirm your request. Check your requests before trying again.',
        };
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _withdraw(wire.RouteInterest row) async {
    final generation = widget.client.sessionGeneration;
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Withdraw route request?'),
        content: Text(
          '${row.preferences.origin} to ${row.preferences.destination}. Your existing plan will stay the same.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Keep request'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Withdraw'),
          ),
        ],
      ),
    );
    if (yes != true ||
        !mounted ||
        _busy ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    var offered = false;
    try {
      await widget.client.withdrawRouteInterest(row.id);
      if (!mounted || generation != widget.client.sessionGeneration) return;
      setState(() => _requests.removeWhere((r) => r.id == row.id));
      _notifyParent();
    } on wire.TrotxiException catch (e) {
      if (!mounted || generation != widget.client.sessionGeneration) return;
      offered = e is ApiException && e.code == 'already_offered';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            offered
                ? 'An offer has arrived. Check your requests.'
                : 'Could not withdraw. Refresh and try again.',
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (offered) await widget.onRefresh();
  }

  Widget _time(bool outbound) {
    final time = outbound ? _outbound : _return;
    return OutlinedButton.icon(
      icon: const Icon(Icons.schedule),
      onPressed: () async {
        final pick = await pickCommuteTime(context, time);
        if (pick == null || !mounted) return;
        setState(() {
          if (outbound) {
            _outbound = pick;
          } else {
            _return = pick;
          }
        });
      },
      label: Text(
        '${outbound ? 'Going' : 'Coming back'} · ${clockLabel(time)}',
      ),
    );
  }

  Widget _area(bool origin) => TextFormField(
    controller: origin ? _from : _to,
    maxLength: 100,
    textCapitalization: TextCapitalization.words,
    decoration: InputDecoration(
      labelText: origin ? 'Pickup area' : 'Destination',
      counterText: '',
    ),
    autovalidateMode: _submitted
        ? AutovalidateMode.onUserInteraction
        : AutovalidateMode.disabled,
    validator: (text) {
      String clean(String? s) =>
          (s ?? '').trim().replaceAll(RegExp(r'\s+'), ' ').toLowerCase();
      final value = clean(text);
      if (value.length < 2 ||
          !RegExp(r'[\p{L}\p{N}]', unicode: true).hasMatch(value)) {
        return 'Enter an area or landmark.';
      }
      if (!origin && clean(_from.text) == value) {
        return 'Choose a different destination.';
      }
      return null;
    },
  );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = context.appColors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_busy) const LinearProgressIndicator(),
        if (_loadFailed) ...[
          Semantics(
            liveRegion: true,
            child: Text(
              'Could not refresh route requests.',
              style: AppTypography.bodySmall.copyWith(color: colors.error),
            ),
          ),
          TextButton(
            onPressed: _busy ? null : refresh,
            child: const Text('Retry route requests'),
          ),
        ],
        if (_requests.isNotEmpty) ...[
          Text(
            'Route requests',
            style: AppTypography.title.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: 6),
          Text(
            'If we find a match, your offer will appear here.',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          for (final row in _requests)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.cardGap),
              child: AppSurface(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.alt_route_rounded,
                          size: 20,
                          color: colors.actionSecondary,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Under review',
                            style: AppTypography.label.copyWith(
                              color: colors.actionSecondary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Text(
                      '${row.preferences.origin} to ${row.preferences.destination}',
                      style: AppTypography.title.copyWith(
                        color: colors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Going ${commuteTime(row.preferences.outboundTime)} · Coming back ${commuteTime(row.preferences.returnTime)}',
                      style: AppTypography.bodySmall,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${_plans[row.preferences.plan]} · ${row.preferences.travelDays.map((d) => _week[d - 1]).join(', ')}',
                      style: AppTypography.bodySmall.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                    if (row.preferences.notes?.isNotEmpty == true) ...[
                      const SizedBox(height: 8),
                      Text(row.preferences.notes!),
                    ],
                    const SizedBox(height: 8),
                    TextButton(
                      style: TextButton.styleFrom(
                        padding: EdgeInsets.zero,
                        alignment: Alignment.centerLeft,
                      ),
                      onPressed: _busy ? null : () => _withdraw(row),
                      child: const Text('Withdraw route request'),
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 12),
        ],
        if (!_editing && _requests.length < _limit)
          OutlinedButton.icon(
            onPressed: _busy ? null : () => _edit(true),
            icon: const Icon(Icons.add_road_rounded),
            label: Text(
              _requests.isEmpty
                  ? 'Request a new route'
                  : 'Request another route',
            ),
          ),
        if (_editing)
          AbsorbPointer(
            absorbing: _busy,
            child: Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  AppPageHeading(
                    key: _formHeading,
                    title: 'Request a new route',
                    subtitle:
                        'Tell us where you travel. This won’t book a ride, change your plan or charge you.',
                  ),
                  const SizedBox(height: 18),
                  _area(true),
                  const SizedBox(height: 12),
                  _area(false),
                  const SizedBox(height: 18),
                  Text(
                    'Preferred departures (Ghana time)',
                    style: theme.textTheme.titleMedium,
                  ),
                  Wrap(
                    spacing: 8,
                    runSpacing: AppSpacing.cardGap,
                    children: [_time(true), _time(false)],
                  ),
                  const SizedBox(height: 12),
                  Text('Travel days', style: theme.textTheme.titleMedium),
                  Wrap(
                    spacing: 6,
                    children: [
                      for (var day = 1; day <= 7; day++)
                        FilterChip(
                          label: Text(_week[day - 1]),
                          selected: _days.contains(day),
                          onSelected: (yes) => setState(() {
                            if (yes) {
                              _days.add(day);
                            } else {
                              _days.remove(day);
                            }
                          }),
                        ),
                    ],
                  ),
                  if (_submitted && _days.isEmpty)
                    Text(
                      'Choose at least one day.',
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                  const SizedBox(height: 16),
                  DropdownButtonFormField<wire.RouteInterestInputPlanEnum>(
                    initialValue: _plan,
                    decoration: const InputDecoration(
                      labelText: 'Preferred plan',
                    ),
                    isExpanded: true,
                    items: [
                      for (final e in _plans.entries)
                        DropdownMenuItem(value: e.key, child: Text(e.value)),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _plan = v);
                    },
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _note,
                    maxLines: 2,
                    maxLength: 400,
                    decoration: const InputDecoration(
                      labelText: 'Notes (optional)',
                      hintText: 'Nearby landmarks or timing flexibility',
                    ),
                  ),
                  const Text(
                    'Use public landmarks. Leave out home addresses and phone numbers.',
                  ),
                  const SizedBox(height: 14),
                  FilledButton(
                    onPressed: _busy ? null : _send,
                    child: const Text('Send route request'),
                  ),
                ],
              ),
            ),
          ),
        if (_error != null) ...[
          Semantics(
            liveRegion: true,
            child: Text(
              _error!,
              style: TextStyle(color: theme.colorScheme.error),
            ),
          ),
          if (_verify)
            TextButton(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => PhoneVerificationPage(client: widget.client),
                ),
              ),
              child: const Text('Verify phone'),
            )
          else
            TextButton(
              onPressed: _busy ? null : widget.onRefresh,
              child: const Text('Refresh requests'),
            ),
        ],
        if (_editing)
          TextButton(
            onPressed: _busy ? null : () => _edit(false),
            child: const Text('Cancel new route request'),
          ),
      ],
    );
  }
}
