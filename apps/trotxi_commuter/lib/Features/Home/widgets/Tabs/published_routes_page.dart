import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';

import '../../../Search/journey_search.dart';
import '../../../Search/route_interest_page.dart';
import '../../../Search/route_timetable.dart';
import 'departures_page.dart';
import 'route_preview_page.dart';
import 'standby_page.dart';

String _days(Iterable<int> days) {
  final sorted = days.toSet().toList()..sort();
  if (sorted.length == 7) return 'Every day';
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  if (sorted.length >= 3 && sorted.last - sorted.first == sorted.length - 1) {
    return '${names[sorted.first - 1]} to ${names[sorted.last - 1]}';
  }
  return sorted.map((d) => names[d - 1]).join(', ');
}

class RoutesPage extends StatefulWidget {
  const RoutesPage({
    super.key,
    required this.client,
    this.routeId,
    this.onCreateAccount,
    this.onSearchByDate,
  });

  /// Guests can view the same catalogue without opening signed-in flows.
  final VoidCallback? onCreateAccount;

  /// Guests can search the public timetable without loading live trips.
  final VoidCallback? onSearchByDate;
  final CommuterApi client;
  final String? routeId;

  @override
  State<RoutesPage> createState() => _RoutesPageState();
}

class _RoutesPageState extends State<RoutesPage> {
  JourneyCatalog? _catalog;
  final _departures = <String, List<RouteDeparture>>{};
  List<RouteDirection> _directions = [];
  String? _warning;
  var _loading = true;
  var _selected = 0;
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool refresh = false}) async {
    final client = widget.client;
    final generation = client.sessionGeneration;
    final store = JourneyCatalogStore.forClient(client);
    if (refresh) setState(() => _loading = true);
    try {
      final saved = await store.saved(client);
      client.ensureSession(generation);
      JourneyCatalog catalog;
      String? warning;
      try {
        catalog = await store.load(client, refresh: refresh);
      } on TrotxiException catch (e) {
        if (saved == null ||
            e is UnauthorizedException ||
            e is UpgradeRequiredException) {
          rethrow;
        }
        catalog = saved;
        warning = 'Showing saved routes. Schedules may have changed.';
      }
      client.ensureSession(generation);
      if (!mounted) return;
      final now = DateTime.now().toUtc();
      final today = DateTime.utc(now.year, now.month, now.day);
      final id = widget.routeId;
      final grouped = <String, List<RouteDeparture>>{};
      for (final choice in catalog.choices) {
        if (id != null && choice.route.id != id) continue;
        final departure = RouteDeparture.from(choice, today);
        if (departure != null) (grouped[choice.route.id] ??= []).add(departure);
      }
      for (final times in grouped.values) {
        times.sort(
          (a, b) => a.choice.schedule.localDeparture.compareTo(
            b.choice.schedule.localDeparture,
          ),
        );
      }
      final route = catalog.routes.where((r) => r.id == id).firstOrNull;
      final detail = route == null
          ? null
          : await routeDirections(client, route, grouped[id] ?? []);
      if (!mounted || generation != client.sessionGeneration) return;
      setState(() {
        _catalog = catalog;
        _departures
          ..clear()
          ..addAll(grouped);
        _directions = detail?.directions ?? [];
        _selected = 0;
        _warning = warning;
        if (detail?.incomplete == true ||
            (route != null && _directions.isEmpty) ||
            (id == null
                ? catalog.failedRoutes > 0
                : catalog.unreadable.contains(id))) {
          _warning = 'Some stops or schedules couldn’t load.';
        }
      });
    } catch (_) {
      if (mounted && generation == client.sessionGeneration) {
        setState(
          () => _warning =
              'Couldn’t load routes. Check your connection and try again.',
        );
      }
    } finally {
      if (mounted && generation == client.sessionGeneration) {
        setState(() => _loading = false);
      }
    }
  }

  void _open(Widget page) {
    FocusScope.of(context).unfocus();
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));
  }

  @override
  Widget build(BuildContext context) {
    final id = widget.routeId;
    final catalog = _catalog;
    final viewDepartures = widget.onCreateAccount == null
        ? () => _open(DeparturesPage(client: widget.client))
        : widget.onSearchByDate;
    return Scaffold(
      appBar: CommuterDetailBar(
        title: Text(id == null ? 'Routes' : 'Route details'),
      ),
      bottomNavigationBar: createAccountBar(widget.onCreateAccount),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 700),
          child: RefreshIndicator(
            onRefresh: () async {
              if (!_loading) await _load(refresh: true);
            },
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const AppPageInsets(),
              children: [
                if (_loading) const LinearProgressIndicator(),
                if (_warning != null) ...[
                  Text(_warning!),
                  TextButton(
                    onPressed: _loading ? null : () => _load(refresh: true),
                    child: const Text('Try again'),
                  ),
                ],
                if (catalog != null)
                  if (id == null)
                    ..._list(catalog)
                  else if (catalog.routes.where((r) => r.id == id).firstOrNull
                      case final route?)
                    ..._detail(route)
                  else
                    const Text('This route is no longer published.'),
                // Keep the shortcuts available even when the catalogue fails.
                if (widget.onCreateAccount == null) ...[
                  const SizedBox(height: 20),
                  OutlinedButton.icon(
                    onPressed: () =>
                        _open(RouteInterestPage(client: widget.client)),
                    icon: const Icon(Icons.add_road_rounded),
                    label: const Text('Request a new route'),
                  ),
                  if (id == null)
                    TextButton.icon(
                      onPressed: () =>
                          _open(StandbyPage(client: widget.client)),
                      icon: const Icon(Icons.inbox_outlined),
                      label: const Text('My requests'),
                    ),
                ],
                if (id == null && viewDepartures != null)
                  TextButton.icon(
                    onPressed: viewDepartures,
                    icon: const Icon(Icons.calendar_month_outlined),
                    label: const Text('View departures by date'),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _list(JourneyCatalog catalog) {
    if (catalog.routes.isEmpty) {
      return [
        const Text('No routes published yet', style: AppTypography.title),
      ];
    }
    final query = _search.text.trim();
    final matchingStops = <String>{
      if (query.isNotEmpty)
        for (final choice in catalog.choices)
          if (choice.version.stops.any(
            (stop) => searchScore(stop.name, query) >= 0,
          ))
            choice.route.id,
    };
    final routes =
        catalog.routes
            .where(
              (route) =>
                  matchingStops.contains(route.id) ||
                  searchScore(route.name, query) >= 0,
            )
            .toList()
          ..sort((a, b) => a.name.compareTo(b.name));
    return [
      TextField(
        controller: _search,
        decoration: InputDecoration(
          labelText: 'Search routes',
          prefixIcon: const Icon(Icons.search_rounded),
          suffixIcon: _search.text.isEmpty
              ? null
              : IconButton(
                  tooltip: 'Clear search',
                  onPressed: () => setState(_search.clear),
                  icon: const Icon(Icons.clear_rounded),
                ),
        ),
        onChanged: (_) => setState(() {}),
      ),
      const SizedBox(height: 20),
      if (routes.isEmpty) const Text('No matching routes'),
      for (final route in routes)
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: AppSettingsGroup(
            children: [
              AppSettingsRow(
                title: route.name,
                icon: Icons.route_rounded,
                subtitle: _summary(route.id),
                onTap: () => _open(
                  RoutesPage(
                    client: widget.client,
                    routeId: route.id,
                    onCreateAccount: widget.onCreateAccount,
                  ),
                ),
              ),
            ],
          ),
        ),
    ];
  }

  String _summary(String id) {
    if (_catalog!.unreadable.contains(id)) return 'Schedule unavailable';
    final times = _departures[id];
    if (times == null) return 'No schedule published yet';
    return _days(times.expand((d) => d.choice.schedule.weekdays));
  }

  List<Widget> _detail(wire.Route route) {
    final selected = _directions.elementAtOrNull(_selected);
    final departures = _departures[route.id] ?? [];
    final canPlan =
        departures.map((d) => d.choice.pattern.direction).toSet().length == 2;
    return [
      Text(route.name, style: AppTypography.pageHeading),
      if (route.description?.trim().isNotEmpty == true) ...[
        const SizedBox(height: 8),
        Text(route.description!, style: AppTypography.bodySmall),
      ],
      if (selected != null) ...[
        const SizedBox(height: 16),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (i, direction) in _directions.indexed)
              ChoiceChip(
                label: Text(_directionLabel(direction)),
                selected: _selected == i,
                onSelected: (_) => setState(() => _selected = i),
              ),
          ],
        ),
        const SizedBox(height: 16),
        if (selected.departures.isEmpty)
          Text(
            _catalog!.unreadable.contains(route.id)
                ? 'Schedule unavailable'
                : 'No schedule published yet',
          )
        else
          AppSurface(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Departures from ${selected.version.stops.first.name}',
                  style: AppTypography.label.copyWith(
                    color: context.appColors.textSecondary,
                  ),
                ),
                for (final departure in selected.departures) ...[
                  const SizedBox(height: 8),
                  Text(
                    commuteTime(departure.choice.schedule.localDeparture),
                    style: AppTypography.title,
                  ),
                  Text(_schedule(departure), style: AppTypography.bodySmall),
                ],
              ],
            ),
          ),
        if (widget.onCreateAccount == null && canPlan) ...[
          const SizedBox(height: 16),
          FilledButton(
            onPressed: () =>
                _open(StandbyPage(client: widget.client, initialRoute: route)),
            child: const Text('Plan this commute'),
          ),
        ] else if (widget.onCreateAccount == null && departures.isNotEmpty) ...[
          const SizedBox(height: 12),
          const Text('A commute plan needs a schedule for both directions.'),
        ],
        const SizedBox(height: 24),
        RouteStopsPreview(client: widget.client, version: selected.version),
      ],
    ];
  }

  String _directionLabel(RouteDirection direction) {
    final variants = _directions
        .where((d) => d.going == direction.going)
        .toList();
    if (variants.length == 1) return direction.label;
    final suffix = direction.departures.isEmpty
        ? 'Stops only'
        : DateFormat('d MMM y').format(
            direction.departures
                .map((d) => d.start)
                .reduce((a, b) => a.isBefore(b) ? a : b),
          );
    return '${direction.label} · $suffix';
  }

  String _schedule(RouteDeparture departure) {
    final date = DateFormat('d MMM y');
    return [
      _days(departure.choice.schedule.weekdays),
      if (departure.start.isAfter(DateTime.now().toUtc()))
        'From ${date.format(departure.start)}',
      if (departure.end case final end?) 'Until ${date.format(end)}',
    ].join(' · ');
  }
}
