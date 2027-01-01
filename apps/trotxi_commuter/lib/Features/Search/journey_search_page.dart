import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/commute_selection.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import '../Home/widgets/Tabs/route_preview_page.dart';
import '../Home/widgets/Tabs/published_routes_page.dart';
import '../Home/widgets/Tabs/standby_page.dart';
import 'journey_search.dart';
import 'route_interest_page.dart';

enum _SearchMode { plan, select, browse }

class JourneySearchPage extends StatefulWidget {
  const JourneySearchPage({
    super.key,
    required this.client,
    bool selectOnly = false,
    this.onAppSearch,
    this.initialRouteId,
    this.initialDay,
    this.from,
    this.to,
  }) : _mode = selectOnly ? _SearchMode.select : _SearchMode.plan,
       onCreateAccount = null;

  /// Before registration, only the public catalogue and stop preview are available.
  const JourneySearchPage.browse({
    super.key,
    required this.client,
    required VoidCallback this.onCreateAccount,
  }) : _mode = _SearchMode.browse,
       onAppSearch = null,
       initialRouteId = null,
       initialDay = null,
       from = null,
       to = null;

  final CommuterApi client;
  final _SearchMode _mode;
  final String? initialRouteId, from, to;
  final DateTime? initialDay;
  final VoidCallback? onAppSearch, onCreateAccount;

  @override
  State<JourneySearchPage> createState() => _JourneySearchPageState();
}

class _JourneySearchPageState extends State<JourneySearchPage> {
  final _from = TextEditingController(), _to = TextEditingController();
  final _fromFocus = FocusNode(), _toFocus = FocusNode();
  JourneyCatalog? _catalog;
  bool _loading = true;
  String? _error;
  DateTime _day = DateUtils.dateOnly(DateTime.now().toUtc());
  bool _dayChosen = false;
  int _limit = 12;
  bool get _canPlan => widget._mode == _SearchMode.plan;
  bool get _browsing => widget._mode == _SearchMode.browse;

  @override
  void initState() {
    super.initState();
    _from.text = widget.from ?? '';
    _to.text = widget.to ?? '';
    final day = widget.initialDay;
    if (day != null && !day.isBefore(_day)) {
      _day = day;
      _dayChosen = true;
    }
    _fromFocus.addListener(_changed);
    _toFocus.addListener(_changed);
    _load();
  }

  /// Open on a day the rider can travel, not on an empty Sunday. A date they
  /// picked stays put.
  void _show(JourneyCatalog catalog) => setState(() {
    _catalog = catalog;
    if (!_dayChosen) {
      _day = nextDepartureDay(catalog.choices, DateTime.now()) ?? _day;
    }
  });

  void _changed() {
    if (mounted) setState(() => _limit = 12);
  }

  @override
  void dispose() {
    _fromFocus.removeListener(_changed);
    _toFocus.removeListener(_changed);
    _fromFocus.dispose();
    _toFocus.dispose();
    _from.dispose();
    _to.dispose();
    super.dispose();
  }

  Future<void> _load({bool refresh = false}) async {
    final generation = widget.client.sessionGeneration;
    setState(() {
      _loading = true;
      _error = null;
    });
    final store = JourneyCatalogStore.forClient(widget.client);
    try {
      if (_catalog == null) {
        // Show the last copy at once, then replace it with the current one.
        final saved = await store.saved(widget.client);
        if (!mounted || generation != widget.client.sessionGeneration) return;
        if (saved != null) _show(saved);
      }
      final catalog = await store.load(widget.client, refresh: refresh);
      if (mounted && generation == widget.client.sessionGeneration) {
        _show(catalog);
      }
    } catch (_) {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(
          () => _error =
              'We couldn’t load routes. Check your connection and try again.',
        );
      }
    } finally {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _loading = false);
      }
    }
  }

  Future<void> _chooseDay() async {
    final today = DateUtils.dateOnly(DateTime.now().toUtc());
    final picked = await showDatePicker(
      context: context,
      initialDate: _day.isBefore(today) ? today : _day,
      firstDate: today,
      lastDate: today.add(const Duration(days: 365)),
    );
    if (picked != null && mounted) {
      setState(() {
        _day = picked;
        _dayChosen = true;
        _limit = 12;
      });
    }
  }

  void _select(JourneyMatch match) {
    FocusScope.of(context).unfocus();
    if (_browsing) return;
    if (widget._mode == _SearchMode.select) {
      Navigator.of(context).pop(match);
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) =>
            StandbyPage(client: widget.client, initialJourney: match),
      ),
    );
  }

  List<String> _suggestions(List<CommuteLegChoice> choices, bool from) {
    final query = from ? _from.text : _to.text;
    final names = <String>{};
    for (final choice in choices) {
      if (!operatesOn(choice, _day)) continue;
      if (from) {
        for (final pickup in choice.pickups) {
          if (_to.text.trim().isEmpty ||
              choice
                  .dropoffsAfter(pickup.id)
                  .any((s) => searchScore(s.name, _to.text) >= 0)) {
            names.add(pickup.name);
          }
        }
      } else {
        for (final pickup in choice.pickups) {
          if (_from.text.trim().isEmpty ||
              searchScore(pickup.name, _from.text) >= 0) {
            names.addAll(choice.dropoffsAfter(pickup.id).map((s) => s.name));
          }
        }
      }
    }
    final sorted = names.where((name) => searchScore(name, query) >= 0).toList()
      ..sort((a, b) {
        final score = searchScore(b, query).compareTo(searchScore(a, query));
        return score == 0 ? a.compareTo(b) : score;
      });
    return sorted.take(6).toList();
  }

  Widget _requestRoute() => TextButton.icon(
    onPressed: () => Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => RouteInterestPage(
          client: widget.client,
          origin: _from.text.trim(),
          destination: _to.text.trim(),
        ),
      ),
    ),
    icon: const Icon(Icons.add_road_rounded),
    label: const Text('Request a new route'),
  );

  Widget _field({required bool from}) => TextField(
    key: ValueKey(from ? 'journey-from' : 'journey-to'),
    controller: from ? _from : _to,
    focusNode: from ? _fromFocus : _toFocus,
    textCapitalization: TextCapitalization.words,
    textInputAction: from ? TextInputAction.next : TextInputAction.search,
    onChanged: (_) => _changed(),
    onSubmitted: (_) =>
        from ? _toFocus.requestFocus() : FocusScope.of(context).unfocus(),
    decoration: InputDecoration(
      labelText: from ? 'From' : 'To',
      hintText: from ? 'Your pickup stop' : 'Where are you going?',
      prefixIcon: Icon(
        from ? Icons.trip_origin_rounded : Icons.location_on_outlined,
      ),
      suffixIcon: (from ? _from : _to).text.isEmpty
          ? null
          : IconButton(
              tooltip: from ? 'Clear pickup' : 'Clear destination',
              icon: const Icon(Icons.close_rounded),
              onPressed: () {
                (from ? _from : _to).clear();
                _changed();
              },
            ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final choices = _catalog?.choices ?? <CommuteLegChoice>[];
    final hasQuery = _from.text.trim().isNotEmpty && _to.text.trim().isNotEmpty;
    final matches = findJourneys(
      choices,
      from: _from.text,
      to: _to.text,
      day: _day,
      dayChosen: _dayChosen,
    );
    if (widget.initialRouteId != null && matches.isNotEmpty) {
      final preferred = matches
          .where((m) => m.choice.route.id == widget.initialRouteId)
          .toList();
      matches.removeWhere((m) => m.choice.route.id == widget.initialRouteId);
      matches.insertAll(0, preferred);
    }
    final editing = _fromFocus.hasFocus || _toFocus.hasFocus;
    final suggestions = editing
        ? _suggestions(choices, _fromFocus.hasFocus)
        : <String>[];
    // Guest previews must use the exact stops of each departure. Two versions
    // of the same direction can run on the same day.
    final routes = <(String, String), List<CommuteLegChoice>>{};
    for (final choice in choices) {
      if (operatesOn(choice, _day)) {
        final group = _browsing
            ? choice.version.id
            : choice.pattern.direction.name;
        (routes[(choice.route.id, group)] ??= []).add(choice);
      }
    }
    final browse = routes.values.toList()
      ..sort((a, b) {
        final rank = (a.first.route.id == widget.initialRouteId ? 0 : 1)
            .compareTo(b.first.route.id == widget.initialRouteId ? 0 : 1);
        return rank != 0
            ? rank
            : a.first.route.name.compareTo(b.first.route.name);
      });
    return Scaffold(
      backgroundColor: colors.backgroundDefault,
      appBar: AppBar(
        title: Text(_browsing ? 'Browse routes' : 'Find your commute'),
      ),
      bottomNavigationBar: createAccountBar(widget.onCreateAccount),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620),
            child: ListView(
              padding: const AppPageInsets(top: 16),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              children: [
                if (_browsing || (_canPlan && widget.onAppSearch != null))
                  Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    children: [
                      TextButton.icon(
                        icon: const Icon(Icons.route_outlined),
                        label: const Text('All routes'),
                        onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => RoutesPage(
                              client: widget.client,
                              onCreateAccount: widget.onCreateAccount,
                            ),
                          ),
                        ),
                      ),
                      if (widget.onAppSearch != null)
                        TextButton.icon(
                          icon: const Icon(Icons.manage_search_rounded),
                          label: const Text('Search the app'),
                          onPressed: widget.onAppSearch,
                        ),
                    ],
                  ),
                const SizedBox(height: 8),
                AppSurface(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _field(from: true),
                      Align(
                        alignment: Alignment.centerRight,
                        child: IconButton(
                          tooltip: 'Swap pickup and destination',
                          icon: const Icon(Icons.swap_vert_rounded),
                          onPressed: () {
                            final value = _from.text;
                            _from.text = _to.text;
                            _to.text = value;
                            _changed();
                          },
                        ),
                      ),
                      _field(from: false),
                      const SizedBox(height: 12),
                      OutlinedButton.icon(
                        onPressed: _chooseDay,
                        icon: const Icon(
                          Icons.calendar_today_outlined,
                          size: 18,
                        ),
                        label: Text(DateFormat('EEE, d MMM').format(_day)),
                      ),
                    ],
                  ),
                ),
                if (suggestions.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  AppSurface(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Column(
                      children: [
                        for (final name in suggestions)
                          Material(
                            type: MaterialType.transparency,
                            child: ListTile(
                              leading: const Icon(Icons.place_outlined),
                              title: Text(name),
                              onTap: () {
                                if (_fromFocus.hasFocus) {
                                  _from.text = name;
                                  _toFocus.requestFocus();
                                } else {
                                  _to.text = name;
                                  FocusScope.of(context).unfocus();
                                }
                                _changed();
                              },
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 24),
                if (_loading && _catalog == null)
                  const Padding(
                    padding: EdgeInsets.all(24),
                    child: Center(child: CircularProgressIndicator()),
                  )
                else if (_error != null && _catalog == null)
                  _message('Routes unavailable', _error!, retry: true)
                else ...[
                  if (_loading) ...[
                    const LinearProgressIndicator(
                      semanticsLabel: 'Checking for current routes',
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (_error != null) ...[
                    _message(
                      'Couldn’t check for changes',
                      'These routes were last updated '
                          '${DateFormat('d MMM, h:mm a').format(_catalog!.loadedAt.toUtc())}.'
                          '${_catalog!.failedRoutes > 0 ? ' Some may be missing.' : ''}',
                      retry: true,
                    ),
                    const SizedBox(height: 16),
                  ] else if ((_catalog?.failedRoutes ?? 0) > 0) ...[
                    _message(
                      'Some routes couldn’t load',
                      'These results may be incomplete. Try again to check all routes.',
                      retry: true,
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (hasQuery) ...[
                    Text(
                      'Your route options',
                      style: AppTypography.title.copyWith(
                        color: colors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Scheduled departures, not seat availability.',
                      style: AppTypography.caption.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 16),
                    // A saved copy cannot say a route does not exist.
                    if (matches.isEmpty && _loading)
                      _message(
                        'Checking for current routes',
                        'Nothing in your saved routes matches yet.',
                      )
                    else if (matches.isEmpty) ...[
                      _message(
                        (_catalog?.failedRoutes ?? 0) > 0 || _error != null
                            ? 'No matches in loaded routes'
                            : 'No direct route found',
                        _browsing
                            ? 'Try a suggested stop, swap your journey or choose another travel date. You can request a new route once you have an account.'
                            : 'Try a suggested stop, swap your journey or choose another travel date.',
                      ),
                      if (_canPlan) _requestRoute(),
                    ],
                    for (final match in matches.take(_limit)) ...[
                      _result(match),
                      const SizedBox(height: 16),
                    ],
                    if (matches.length > _limit)
                      TextButton(
                        onPressed: () => setState(() => _limit += 12),
                        child: const Text('Show more departures'),
                      ),
                  ] else ...[
                    Text(
                      'Explore our routes',
                      style: AppTypography.title.copyWith(
                        color: colors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      _browsing
                          ? 'Choose a route to see all stops. Times are departures from the first stop.'
                          : 'Choose a route to start, or search by stop above.',
                      style: AppTypography.bodySmall.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 16),
                    if (browse.isEmpty && (_catalog?.failedRoutes ?? 0) == 0)
                      _message(
                        'No departures on this date',
                        'Choose another date to see scheduled routes.',
                      ),
                    for (final departures in browse)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: _routeCard(departures),
                      ),
                  ],
                ],
                if (_canPlan) ...[
                  const SizedBox(height: 24),
                  if (!hasQuery ||
                      matches.isNotEmpty ||
                      (_error != null && _catalog == null))
                    _requestRoute(),
                  AppSettingsGroup(
                    children: [
                      AppSettingsRow(
                        icon: Icons.hourglass_empty_rounded,
                        title: 'My waitlist & offers',
                        subtitle: 'Check requests you’ve already made',
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => StandbyPage(client: widget.client),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _preview(CommuteLegChoice choice, String times) {
    FocusScope.of(context).unfocus();
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => RouteChoicePreviewPage(
          client: widget.client,
          version: choice.version,
          routeName: choice.route.name,
          onCreateAccount: widget.onCreateAccount,
          departureLabel: _browsing
              ? 'From ${choice.version.stops.first.name} on ${DateFormat('d MMM').format(_day)}\n$times'
              : '$times · ${DateFormat('d MMM').format(_day)}',
        ),
      ),
    );
  }

  Widget _routeCard(List<CommuteLegChoice> departures) {
    final choice = departures.first;
    final start = choice.version.stops.first.name;
    final end = choice.version.stops.last.name;
    final times = _browsing
        ? (departures.map((d) => d.schedule.localDeparture).toSet().toList()
                ..sort())
              .map(commuteTime)
              .join(' · ')
        : null;
    return AppSurface(
      padding: EdgeInsets.zero,
      child: Material(
        type: MaterialType.transparency,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: ListTile(
          contentPadding: const EdgeInsets.all(16),
          leading: const Icon(Icons.route_outlined),
          title: Text('From $start to $end'),
          subtitle: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (choice.route.name == '$start to $end' ||
                  choice.route.name == '$end to $start')
                Text('${choice.version.stops.length} stops')
              else
                Text(choice.route.name),
              if (times != null) ...[
                const SizedBox(height: 8),
                Text(
                  times,
                  style: AppTypography.label.copyWith(
                    color: context.appColors.actionSecondary,
                  ),
                ),
              ],
            ],
          ),
          trailing: const Icon(Icons.chevron_right_rounded),
          onTap: () {
            if (times != null) {
              _preview(choice, times);
              return;
            }
            _from.text = start;
            _to.text = end;
            FocusScope.of(context).unfocus();
            _changed();
          },
        ),
      ),
    );
  }

  Widget _message(String title, String message, {bool retry = false}) =>
      AppSurface(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: AppTypography.title),
            const SizedBox(height: 8),
            Text(message, style: AppTypography.bodySmall),
            if (retry)
              TextButton.icon(
                onPressed: () => _load(refresh: true),
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('Try again'),
              ),
          ],
        ),
      );

  Widget _result(JourneyMatch match) {
    final choice = match.choice;
    final weekdays = choice.schedule.weekdays
        .map(
          (day) =>
              const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][day - 1],
        )
        .join(' · ');
    return AppSurface(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            _browsing
                ? '${match.pickup.name} to ${match.dropoff.name}'
                : '${match.pickup.name} → ${match.dropoff.name}',
            style: AppTypography.title,
          ),
          const SizedBox(height: 8),
          Text(choice.route.name, style: AppTypography.bodySmall),
          const SizedBox(height: 16),
          Text(
            '${commuteTime(choice.schedule.localDeparture)} · Route departure',
            style: AppTypography.label,
          ),
          const SizedBox(height: 4),
          Text(weekdays, style: AppTypography.caption),
          const SizedBox(height: 12),
          TextButton.icon(
            onPressed: () =>
                _preview(choice, commuteTime(choice.schedule.localDeparture)),
            icon: const Icon(Icons.map_outlined),
            label: const Text('Preview route & stops'),
          ),
          if (!_browsing) ...[
            const SizedBox(height: 8),
            FilledButton(
              onPressed: () => _select(match),
              child: Text(
                _canPlan ? 'Plan this commute' : 'Choose this journey',
              ),
            ),
          ],
        ],
      ),
    );
  }
}
