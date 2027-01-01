import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/commute_selection.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/repositories/commute_repository.dart'
    show commuteError;
import 'route_preview_page.dart';
import '../../../Search/journey_search.dart';
import '../../../Search/journey_search_page.dart';

class SelectedCommuteLeg {
  const SelectedCommuteLeg(this.choice, this.pickup, this.dropoff);
  final CommuteLegChoice choice;
  final wire.StopOccurrence pickup, dropoff;
}

/// A plan or a draft can supply a journey to keep. It is a reference,
/// never a replacement for the current published departure and stop order.
class CommuteJourney {
  CommuteJourney.fromSelection(SelectedCommuteLeg leg)
    : routeId = leg.choice.route.id,
      going =
          leg.choice.pattern.direction == wire.PatternDirectionEnum.outbound,
      scheduleId = leg.choice.schedule.id,
      versionId = leg.choice.version.id,
      departure = leg.choice.schedule.localDeparture,
      pickupId = leg.pickup.id,
      dropoffId = leg.dropoff.id,
      pickup = leg.pickup.name,
      dropoff = leg.dropoff.name;

  CommuteJourney.fromPlan(this.routeId, wire.CommuteLegView leg)
    : going = leg.direction == wire.CommuteLegViewDirectionEnum.outbound,
      scheduleId = leg.scheduleId,
      versionId = leg.patternVersionId,
      departure = leg.localDeparture,
      pickupId = leg.pickupOccurrenceId,
      dropoffId = leg.dropoffOccurrenceId,
      pickup = leg.pickupName,
      dropoff = leg.dropoffName;

  final bool going;
  final String routeId, scheduleId, versionId, departure;
  final String pickupId, dropoffId, pickup, dropoff;

  SelectedCommuteLeg? resolve(Iterable<CommuteLegChoice> choices) {
    final match = choices
        .where(
          (c) =>
              c.route.id == routeId &&
              c.schedule.id == scheduleId &&
              c.version.id == versionId &&
              c.schedule.localDeparture == departure &&
              c.pattern.direction ==
                  (going
                      ? wire.PatternDirectionEnum.outbound
                      : wire.PatternDirectionEnum.return_),
        )
        .firstOrNull;
    if (match == null) return null;
    final from = match.pickups.where((s) => s.id == pickupId).firstOrNull;
    if (from == null) return null;
    final to = match
        .dropoffsAfter(from.id)
        .where((s) => s.id == dropoffId)
        .firstOrNull;
    return to == null ? null : SelectedCommuteLeg(match, from, to);
  }
}

class CommuteRouteSelection {
  const CommuteRouteSelection(this.outbound, this.returning);
  final SelectedCommuteLeg outbound, returning;
  String get routeName => outbound.choice.route.name;
  wire.CommuteRequestInput request(wire.Date date, bool pause, String note) =>
      buildCommuteRequest(
        outbound: outbound.choice,
        outboundPickup: outbound.pickup.id,
        outboundDropoff: outbound.dropoff.id,
        returning: returning.choice,
        returnPickup: returning.pickup.id,
        returnDropoff: returning.dropoff.id,
        requestedDate: date,
        pauseIfWaitlisted: pause,
        note: note.isEmpty ? null : note,
      );
}

enum _Step { route, departure, pickup, dropoff }

class CommutePickerPage extends StatefulWidget {
  const CommutePickerPage({
    super.key,
    required this.client,
    this.initialJourney,
    this.initialRoute,
    this.travelDays,
    this.keep,
  }) : assert(initialJourney == null || keep == null),
       assert(initialRoute == null || (initialJourney == null && keep == null));
  final wire.Route? initialRoute;
  final CommuteJourney? keep;
  final CommuterApi client;
  final JourneyMatch? initialJourney;
  final Set<int>? travelDays;
  @override
  State<CommutePickerPage> createState() => _CommutePickerPageState();
}

class _CommutePickerPageState extends State<CommutePickerPage> {
  _Step _step = _Step.route;
  bool _loading = true;
  Object? _error;
  int _attempt = 0;
  List<wire.Route> _routes = [];
  DateTime? _routesLoadedAt;
  bool _refreshFailed = false;
  List<CommuteLegChoice> _choices = [];
  wire.Route? _route;
  CommuteLegChoice? _choice;
  wire.StopOccurrence? _pickup;
  SelectedCommuteLeg? _outbound;
  SelectedCommuteLeg? _suggestedReturn;
  JourneyMatch? _seedJourney;
  CommuteJourney? _keep;
  String? _selectionNotice;
  // Owned here because the field leaves the screen after the first step. Its
  // text must always be the filter in use.
  final _routeSearch = TextEditingController();
  bool get _returning => _outbound != null;

  @override
  void initState() {
    super.initState();
    final initial = widget.initialJourney;
    if (widget.keep != null) {
      _selectRoute(null, keep: widget.keep);
    } else if (widget.initialRoute case final route?) {
      _selectRoute(route);
    } else if (initial == null) {
      _loadRoutes();
    } else {
      _selectRoute(initial.choice.route, initial: initial);
    }
  }

  @override
  void dispose() {
    _attempt++;
    _routeSearch.dispose();
    super.dispose();
  }

  /// [refresh] is the rider asking again, which a recent copy cannot answer.
  Future<void> _loadRoutes({bool refresh = false}) async {
    final attempt = ++_attempt;
    setState(() {
      _loading = true;
      _error = null;
      _step = _Step.route;
      _route = null;
      _seedJourney = null;
      _keep = null;
      _suggestedReturn = null;
      _outbound = null;
      _selectionNotice = null;
    });
    try {
      final store = JourneyCatalogStore.forClient(widget.client);
      final saved = await store.saved(widget.client);
      final usable = saved != null && saved.routes.isNotEmpty;
      if (mounted && attempt == _attempt && usable) {
        setState(() {
          _showRoutes(saved);
          _loading = false;
        });
      }
      try {
        final catalog = await store.load(widget.client, refresh: refresh);
        if (mounted && attempt == _attempt) {
          setState(() => _showRoutes(catalog));
        }
      } catch (_) {
        if (!usable) rethrow;
        // Choosing a saved route still loads its current departures.
        if (mounted && attempt == _attempt) {
          setState(() => _refreshFailed = true);
        }
      }
    } catch (e) {
      if (mounted && attempt == _attempt) setState(() => _error = e);
    } finally {
      if (mounted && attempt == _attempt) setState(() => _loading = false);
    }
  }

  void _showRoutes(JourneyCatalog catalog) {
    _routes = catalog.routes;
    _routesLoadedAt = catalog.loadedAt;
    _refreshFailed = false;
  }

  // Keep the exact search date while the rider still wants that weekday.
  // If they removed it, use their revised recurring days for both legs.
  bool _matchesSearchDate(CommuteLegChoice choice) {
    final day = _seedJourney?.serviceDate;
    return day == null ||
        widget.travelDays?.contains(day.weekday) == false ||
        operatesOn(choice, day);
  }

  Future<void> _selectRoute(
    wire.Route? route, {
    JourneyMatch? initial,
    CommuteJourney? keep,
  }) async {
    final routeId = route?.id ?? keep!.routeId;
    final attempt = ++_attempt;
    final generation = widget.client.sessionGeneration;
    setState(() {
      _loading = true;
      _error = null;
      _route = route;
      _seedJourney = initial;
      _keep = keep;
      _selectionNotice = null;
      _outbound = null;
      _suggestedReturn = null;
    });
    try {
      // Always the server's current departures, never a saved copy: the picker's
      // result can be submitted, and a search result may be days old.
      final catalog = await JourneyCatalogStore.forClient(
        widget.client,
      ).load(widget.client, refresh: true);
      widget.client.ensureSession(generation);
      if (catalog.unreadable.contains(routeId)) {
        throw const ApiException(502, 'This route could not be loaded.');
      }
      final current = catalog.routes.where((r) => r.id == routeId).firstOrNull;
      if (current == null) {
        if (mounted && attempt == _attempt) {
          setState(() {
            _showRoutes(catalog);
            _step = _Step.route;
            _route = null;
            _seedJourney = null;
            _keep = null;
            // The search that found it would hide the routes still running.
            _routeSearch.clear();
            _selectionNotice =
                '${route?.name ?? 'Your route'} is no longer running. Choose another route.';
          });
        }
        return;
      }
      final choices =
          [
            for (final choice in catalog.choices)
              if (choice.route.id == routeId &&
                  (widget.travelDays == null ||
                      choice.schedule.weekdays.any(
                        widget.travelDays!.contains,
                      )))
                choice,
          ]..sort(
            (a, b) =>
                a.schedule.localDeparture.compareTo(b.schedule.localDeparture),
          );
      if (mounted && attempt == _attempt) {
        setState(() {
          _showRoutes(catalog);
          _route = current;
          _choices = choices;
          _step = _Step.departure;
          // Re-resolve against fresh schedule data, never submit a cached
          // search result directly or silently replace a selected stop.
          final seed =
              keep ??
              (initial == null
                  ? null
                  : CommuteJourney.fromSelection(
                      SelectedCommuteLeg(
                        initial.choice,
                        initial.pickup,
                        initial.dropoff,
                      ),
                    ));
          if (seed != null) {
            final leg = seed.resolve(choices.where(_matchesSearchDate));
            if (keep != null && leg != null) {
              _keep = CommuteJourney.fromSelection(leg);
            }
            if (leg == null && keep == null) {
              _selectionNotice =
                  'That journey has changed. Please choose your departure and stops again.';
            } else if (seed.going) {
              _outbound = leg;
            } else {
              _suggestedReturn = leg;
            }
          }
        });
      }
    } catch (e) {
      if (mounted && attempt == _attempt) {
        setState(() {
          _error = e;
          _refreshFailed = _routes.isNotEmpty;
        });
      }
    } finally {
      if (mounted && attempt == _attempt) setState(() => _loading = false);
    }
  }

  void _back() {
    if (_keep != null &&
        (_loading || _error != null || _step == _Step.departure)) {
      Navigator.pop(context);
      return;
    }
    if (_loading) {
      _attempt++;
      if (_routes.isEmpty) {
        Navigator.pop(context);
        return;
      }
      // The interrupted load may still finish: join it, not an older list.
      _loadRoutes();
      return;
    }
    if (_error != null && _route != null && _routes.isNotEmpty) {
      setState(() {
        _error = null;
        _route = null;
        _step = _Step.route;
      });
      return;
    }
    if (_step == _Step.departure && !_returning && _routes.isEmpty) {
      _loadRoutes();
      return;
    }
    setState(() {
      _error = null;
      switch (_step) {
        case _Step.route:
          Navigator.pop(context);
        case _Step.departure:
          if (_returning) {
            _outbound = null;
          } else {
            _step = _Step.route;
            _selectionNotice = null;
          }
        case _Step.pickup:
          _step = _Step.departure;
        case _Step.dropoff:
          _step = _Step.pickup;
      }
    });
  }

  void _dropoff(wire.StopOccurrence stop) {
    final leg = SelectedCommuteLeg(_choice!, _pickup!, stop);
    if (!_returning) {
      final returning = _suggestedReturn;
      if (returning != null &&
          returning.choice.schedule.serviceWindow !=
              leg.choice.schedule.serviceWindow) {
        Navigator.pop(context, CommuteRouteSelection(leg, returning));
        return;
      }
      setState(() {
        _outbound = leg;
        _choice = null;
        _pickup = null;
        _step = _Step.departure;
      });
    } else {
      Navigator.pop(context, CommuteRouteSelection(_outbound!, leg));
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final departures = _choices
        .where(
          (c) =>
              c.pattern.direction ==
                  (_returning
                      ? wire.PatternDirectionEnum.return_
                      : wire.PatternDirectionEnum.outbound) &&
              (!_returning ||
                  c.schedule.serviceWindow !=
                      _outbound!.choice.schedule.serviceWindow) &&
              (_returning ||
                  _suggestedReturn == null ||
                  c.schedule.serviceWindow !=
                      _suggestedReturn!.choice.schedule.serviceWindow) &&
              _matchesSearchDate(c),
        )
        .toList();
    final stops = _choice == null
        ? <wire.StopOccurrence>[]
        : _step == _Step.pickup
        ? _choice!.pickups
        : _pickup == null
        ? <wire.StopOccurrence>[]
        : _choice!.dropoffsAfter(_pickup!.id);
    final incompatible =
        _keep != null &&
        ((_outbound == null && _suggestedReturn == null) || departures.isEmpty);
    final query = _routeSearch.text.trim().toLowerCase();
    final routes = _routes
        .where((route) => route.name.toLowerCase().contains(query))
        .toList();
    return Scaffold(
      backgroundColor: colors.backgroundDefault,
      appBar: AppBar(
        title: const Text('Plan your commute'),
        leading: IconButton(
          onPressed: _back,
          tooltip: 'Back',
          icon: const Icon(Icons.arrow_back_rounded),
        ),
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620),
            child: ListView(
              padding: const AppPageInsets(bottom: 36),
              children: [
                if (!incompatible) _progress(context),
                const SizedBox(height: 28),
                Text(
                  switch (_step) {
                    _ when incompatible => 'Check your commute',
                    _Step.route => 'Where are you travelling?',
                    _Step.departure =>
                      _returning
                          ? 'When will you head back?'
                          : 'When will you leave?',
                    _Step.pickup => 'Where should we pick you up?',
                    _Step.dropoff => 'Where will you get off?',
                  },
                  style: AppTypography.pageHeading.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                const SizedBox(height: 8),
                if (!incompatible)
                  Text(
                    switch (_step) {
                      _Step.route =>
                        'Choose a route to see its departures and stops.',
                      _Step.departure when _keep != null =>
                        'Choose a departure, then your stops.',
                      _Step.departure =>
                        _returning
                            ? 'When are you coming back?'
                            : 'When are you going?',
                      _Step.pickup => 'Select the stop where you will board.',
                      _Step.dropoff => 'Select a stop after your pickup.',
                    },
                    style: AppTypography.bodySmall.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
                const SizedBox(height: 24),
                if (_route != null &&
                    _step != _Step.route &&
                    !incompatible) ...[
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: colors.backgroundSubtle,
                      border: Border.all(color: colors.borderSubtle),
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.route_rounded,
                          color: colors.actionSecondary,
                          size: 20,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                _route!.name,
                                style: AppTypography.label.copyWith(
                                  color: colors.textPrimary,
                                ),
                              ),
                              if (_keep case final kept?)
                                Text(
                                  '${kept.going ? 'Unchanged · Going' : 'Unchanged · Coming back'} · ${commuteTime(kept.departure)}\n${kept.pickup} to ${kept.dropoff}',
                                  style: AppTypography.bodySmall.copyWith(
                                    color: colors.textSecondary,
                                  ),
                                )
                              else if (_outbound != null)
                                Text(
                                  'Going: ${_outbound!.pickup.name} → ${_outbound!.dropoff.name} · ${commuteTime(_outbound!.choice.schedule.localDeparture)}',
                                  style: AppTypography.caption.copyWith(
                                    color: colors.textSecondary,
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                ],
                if (_loading)
                  Center(
                    child: Padding(
                      padding: const EdgeInsets.all(32),
                      child: CircularProgressIndicator(
                        color: colors.actionPrimaryDefault,
                      ),
                    ),
                  )
                else if (_error != null)
                  _messageCard(
                    context,
                    icon: Icons.wifi_off_rounded,
                    title: 'Could not load choices',
                    message: commuteError(_error!),
                    action: 'Try again',
                    onAction: _keep != null
                        ? () => _selectRoute(null, keep: _keep)
                        : _route == null
                        ? () => _loadRoutes(refresh: true)
                        : () => _selectRoute(_route!, initial: _seedJourney),
                  )
                else if (incompatible)
                  _messageCard(
                    context,
                    icon: Icons.schedule_rounded,
                    title: 'Your other journey can’t be kept',
                    message:
                        'The schedule or stops have changed, or there is no matching departure. Choose both journeys again or go back to keep your current choices.',
                    action: 'Choose both journeys',
                    onAction: () => _loadRoutes(refresh: true),
                  )
                else if (_step == _Step.route) ...[
                  if (_selectionNotice != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16),
                      child: Text(_selectionNotice!),
                    ),
                  if (_refreshFailed) ...[
                    _messageCard(
                      context,
                      icon: Icons.wifi_off_rounded,
                      title: 'Couldn’t check for changes',
                      message:
                          'These routes were last updated '
                          '${DateFormat('d MMM, h:mm a').format(_routesLoadedAt!.toUtc())}.',
                      action: 'Try again',
                      onAction: () => _loadRoutes(refresh: true),
                    ),
                    const SizedBox(height: 16),
                  ],
                  OutlinedButton.icon(
                    icon: const Icon(Icons.travel_explore_rounded),
                    label: const Text('Search by pickup and destination'),
                    onPressed: () async {
                      final match = await Navigator.of(context)
                          .push<JourneyMatch>(
                            MaterialPageRoute(
                              builder: (_) => JourneySearchPage(
                                client: widget.client,
                                selectOnly: true,
                              ),
                            ),
                          );
                      if (match != null && mounted) {
                        _selectRoute(match.choice.route, initial: match);
                      }
                    },
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: _routeSearch,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      labelText: 'Search routes',
                      prefixIcon: Icon(Icons.search_rounded),
                    ),
                  ),
                  const SizedBox(height: 16),
                  if (routes.isEmpty)
                    _messageCard(
                      context,
                      icon: Icons.route_rounded,
                      title: _routes.isEmpty
                          ? 'No routes yet'
                          : 'No matching routes',
                      message: _routes.isEmpty
                          ? 'Routes will appear here when they are available.'
                          : 'Try a different route name.',
                    ),
                  for (final route in routes)
                    _choiceCard(
                      context,
                      icon: Icons.route_rounded,
                      title: route.name,
                      subtitle: route.description?.trim().isNotEmpty == true
                          ? route.description!.trim()
                          : 'View departures and stops',
                      onTap: () => _selectRoute(route),
                    ),
                ] else if (_step == _Step.departure) ...[
                  if (_selectionNotice != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16),
                      child: Text(_selectionNotice!),
                    ),
                  if (departures.isEmpty)
                    _messageCard(
                      context,
                      icon: Icons.schedule_rounded,
                      title: 'No departures available',
                      message: widget.travelDays == null
                          ? 'Go back and choose another route.'
                          : 'No matching service on your travel days. Change days or choose another route.',
                    ),
                  for (final choice in departures)
                    _choiceCard(
                      context,
                      icon: Icons.schedule_rounded,
                      title: commuteTime(choice.schedule.localDeparture),
                      subtitle: choice.schedule.weekdays
                          .map(
                            (day) => const [
                              'Mon',
                              'Tue',
                              'Wed',
                              'Thu',
                              'Fri',
                              'Sat',
                              'Sun',
                            ][day - 1],
                          )
                          .join(' · '),
                      onTap: () => setState(() {
                        _choice = choice;
                        _step = _Step.pickup;
                      }),
                      onPreview: () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => RouteChoicePreviewPage(
                            client: widget.client,
                            version: choice.version,
                            routeName: choice.route.name,
                            departureLabel:
                                '${_returning ? 'Coming back' : 'Going'} · ${commuteTime(choice.schedule.localDeparture)}',
                          ),
                        ),
                      ),
                    ),
                ] else ...[
                  if (stops.isEmpty)
                    _messageCard(
                      context,
                      icon: Icons.location_off_outlined,
                      title: 'No stops available',
                      message:
                          'Go back and choose another departure or pickup.',
                    ),
                  for (final stop in stops)
                    _choiceCard(
                      context,
                      icon: _step == _Step.pickup
                          ? Icons.radio_button_checked_rounded
                          : Icons.location_on_rounded,
                      title: stop.name,
                      subtitle: _step == _Step.pickup
                          ? 'Board here'
                          : 'Get off here',
                      onTap: () => _step == _Step.pickup
                          ? setState(() {
                              _pickup = stop;
                              _step = _Step.dropoff;
                            })
                          : _dropoff(stop),
                    ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _progress(BuildContext context) {
    final colors = context.appColors;
    final step = _Step.values.indexOf(_step);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          _returning ? 'COMING BACK' : 'GOING',
          style: AppTypography.caption.copyWith(
            color: colors.actionSecondary,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            for (var index = 0; index < _Step.values.length; index++) ...[
              Expanded(
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  height: 4,
                  decoration: BoxDecoration(
                    color: index <= step
                        ? colors.actionPrimaryDefault
                        : colors.borderSubtle,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ),
              if (index != _Step.values.length - 1) const SizedBox(width: 6),
            ],
          ],
        ),
      ],
    );
  }

  Widget _choiceCard(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
    VoidCallback? onPreview,
  }) {
    final colors = context.appColors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: colors.surfaceElevated,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: colors.borderSubtle),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          children: [
            Semantics(
              button: true,
              excludeSemantics: true,
              label: '$title. $subtitle',
              onTap: onTap,
              child: InkWell(
                onTap: onTap,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          color: colors.actionPrimaryDefault.withValues(
                            alpha: 0.10,
                          ),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Icon(icon, color: colors.actionSecondary),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              title,
                              style: AppTypography.buttonAction.copyWith(
                                color: colors.textPrimary,
                              ),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              subtitle,
                              style: AppTypography.bodySmall.copyWith(
                                color: colors.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 6),
                      Icon(
                        Icons.chevron_right_rounded,
                        color: colors.iconSubtle,
                      ),
                    ],
                  ),
                ),
              ),
            ),
            if (onPreview != null) ...[
              Divider(height: 1, color: colors.borderSubtle),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: onPreview,
                  icon: const Icon(Icons.map_outlined, size: 18),
                  label: const Text('Preview route and stops'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _messageCard(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String message,
    String? action,
    VoidCallback? onAction,
  }) {
    final colors = context.appColors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.backgroundSubtle,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: colors.actionSecondary),
          const SizedBox(height: 12),
          Text(
            title,
            style: AppTypography.buttonAction.copyWith(
              color: colors.textPrimary,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            message,
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          if (action != null && onAction != null) ...[
            const SizedBox(height: 8),
            TextButton(onPressed: onAction, child: Text(action)),
          ],
        ],
      ),
    );
  }
}
