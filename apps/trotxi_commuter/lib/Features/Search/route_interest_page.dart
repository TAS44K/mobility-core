import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import '../Home/widgets/Tabs/phone_verification_page.dart';

class RouteInterestPage extends StatefulWidget {
  const RouteInterestPage({
    super.key,
    required this.client,
    this.origin = '',
    this.destination = '',
  });
  final CommuterApi client;
  final String origin, destination;
  @override
  State<RouteInterestPage> createState() => _RouteInterestPageState();
}

class _RouteInterestPageState extends State<RouteInterestPage> {
  static const _week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  static const _plans = {
    wire.RouteInterestInputPlanEnum.weekly: 'Weekly',
    wire.RouteInterestInputPlanEnum.biweekly: 'Every two weeks',
    wire.RouteInterestInputPlanEnum.monthly: 'Monthly',
  };
  late final _from = TextEditingController(text: widget.origin);
  late final _to = TextEditingController(text: widget.destination);
  final _note = TextEditingController();
  final _form = GlobalKey<FormState>();
  final _scroll = ScrollController();
  final _days = {1, 2, 3, 4, 5};
  var _plan = wire.RouteInterestInputPlanEnum.monthly;
  var _outbound = const TimeOfDay(hour: 7, minute: 0),
      _return = const TimeOfDay(hour: 17, minute: 0);
  var _requests = <wire.RouteInterest>[];
  bool _busy = true, _editing = true, _submitted = false, _verify = false;
  String? _error;
  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _from.dispose();
    _to.dispose();
    _note.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final rows = await widget.client.routeInterests();
      if (mounted) {
        setState(() {
          _requests = rows.toList();
          _editing =
              rows.isEmpty || _from.text.isNotEmpty || _to.text.isNotEmpty;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Could not load requests. Try again.');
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
      if (!mounted) return;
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
      if (_scroll.hasClients) _scroll.jumpTo(0);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Request sent. We’ll notify you if there’s an offer.'),
        ),
      );
    } catch (e) {
      if (!mounted) return;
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
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Withdraw route request?'),
        content: Text(
          '${row.preferences.origin} → ${row.preferences.destination}. Your existing plan will stay the same.',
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
    if (yes != true || !mounted || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.client.withdrawRouteInterest(row.id);
      if (mounted) {
        setState(() {
          _requests.removeWhere((r) => r.id == row.id);
          if (_requests.isEmpty) _editing = true;
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              e is ApiException && e.code == 'already_offered'
                  ? 'An offer has arrived. Check My waitlist & offers.'
                  : 'Could not withdraw. Refresh and try again.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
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
    return Scaffold(
      appBar: AppBar(title: const Text('Route requests')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 600),
            child: RefreshIndicator(
              onRefresh: () async {
                if (!_busy) await _load();
              },
              child: ListView(
                controller: _scroll,
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const AppPageInsets(top: 12),
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                children: [
                  if (_busy) const LinearProgressIndicator(),
                  if (_requests.isNotEmpty) ...[
                    Text('Under review', style: theme.textTheme.titleLarge),
                    const SizedBox(height: 8),
                    const Text(
                      'If a service matches, you’ll get an offer in My waitlist & offers.',
                    ),
                    for (final row in _requests)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: AppSurface(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${row.preferences.origin} → ${row.preferences.destination}',
                                style: theme.textTheme.titleMedium,
                              ),
                              Text(
                                'Going ${commuteTime(row.preferences.outboundTime)} · Coming back ${commuteTime(row.preferences.returnTime)}',
                              ),
                              Text(
                                '${_plans[row.preferences.plan]} · ${row.preferences.travelDays.map((d) => _week[d - 1]).join(', ')}',
                              ),
                              if (row.preferences.notes?.isNotEmpty == true)
                                Text(row.preferences.notes!),
                              TextButton(
                                onPressed: _busy ? null : () => _withdraw(row),
                                child: const Text('Withdraw request'),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                  if (!_editing && _requests.length < 5)
                    OutlinedButton.icon(
                      onPressed: _busy
                          ? null
                          : () => setState(() => _editing = true),
                      icon: const Icon(Icons.add),
                      label: const Text('Request another route'),
                    ),
                  if (_editing)
                    AbsorbPointer(
                      absorbing: _busy,
                      child: Form(
                        key: _form,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const AppPageHeading(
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
                            Text(
                              'Travel days',
                              style: theme.textTheme.titleMedium,
                            ),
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
                                style: TextStyle(
                                  color: theme.colorScheme.error,
                                ),
                              ),
                            const SizedBox(height: 16),
                            DropdownButtonFormField<
                              wire.RouteInterestInputPlanEnum
                            >(
                              initialValue: _plan,
                              decoration: const InputDecoration(
                                labelText: 'Preferred plan',
                              ),
                              isExpanded: true,
                              items: [
                                for (final e in _plans.entries)
                                  DropdownMenuItem(
                                    value: e.key,
                                    child: Text(e.value),
                                  ),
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
                                hintText:
                                    'Nearby landmarks or timing flexibility',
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
                            builder: (_) =>
                                PhoneVerificationPage(client: widget.client),
                          ),
                        ),
                        child: const Text('Verify phone'),
                      )
                    else
                      TextButton(
                        onPressed: _busy ? null : _load,
                        child: const Text('Refresh requests'),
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
}
