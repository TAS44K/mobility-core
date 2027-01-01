import 'dart:async';

import 'package:trotxi_client/commute_selection.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';

String normalizeSearch(String value) => value
    .toLowerCase()
    .replaceAll(RegExp(r'[^a-z0-9\u00c0-\u024f]+'), ' ')
    .trim();

/// Exact and prefix matches win. A single mistyped character is tolerated
/// only in words of at least four letters; never invents a stop or an alias.
int searchScore(String text, String query) {
  final value = normalizeSearch(text), needle = normalizeSearch(query);
  if (needle.isEmpty) return 0;
  if (value == needle) return 100;
  if (value.startsWith(needle)) return 80;
  final words = value.split(' ');
  var score = 0;
  for (final token in needle.split(' ')) {
    if (words.contains(token)) {
      score += 20;
      continue;
    }
    if (words.any((word) => word.startsWith(token))) {
      score += 15;
      continue;
    }
    if (token.length >= 4 && words.any((word) => _oneEdit(word, token))) {
      score += 5;
      continue;
    }
    return -1;
  }
  return score;
}

bool _oneEdit(String a, String b) {
  if ((a.length - b.length).abs() > 1) return false;
  var i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] == b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

class JourneyMatch {
  const JourneyMatch(
    this.choice,
    this.pickup,
    this.dropoff,
    this.score, {
    this.serviceDate,
    this.dayChosen = true,
  });
  final CommuteLegChoice choice;
  final wire.StopOccurrence pickup, dropoff;
  final int score;
  final DateTime? serviceDate;

  /// False when search opened on [serviceDate] by itself. That says when the
  /// next bus leaves, not which days the rider commutes.
  final bool dayChosen;
}

bool operatesOn(CommuteLegChoice choice, DateTime day) {
  final date = DateTime.utc(day.year, day.month, day.day);
  final schedule = choice.schedule;
  final departure = _departure(choice, date);
  return schedule.weekdays.contains(date.weekday) &&
      !date.isBefore(schedule.effectiveFrom.toDateTime(utc: true)) &&
      (schedule.effectiveTo == null ||
          !date.isAfter(schedule.effectiveTo!.toDateTime(utc: true))) &&
      (choice.version.effectiveFrom == null ||
          !departure.isBefore(choice.version.effectiveFrom!)) &&
      (choice.version.effectiveTo == null ||
          departure.isBefore(choice.version.effectiveTo!));
}

/// The first day, today included, with a departure still to come. Schedules run
/// on Ghana time, which is UTC.
DateTime? nextDepartureDay(List<CommuteLegChoice> choices, DateTime now) {
  final clock = now.toUtc();
  for (var ahead = 0; ahead <= 30; ahead++) {
    final day = DateTime.utc(clock.year, clock.month, clock.day + ahead);
    for (final choice in choices) {
      if (operatesOn(choice, day) && _departure(choice, day).isAfter(clock)) {
        return DateTime(day.year, day.month, day.day);
      }
    }
  }
  return null;
}

DateTime _departure(CommuteLegChoice choice, DateTime date) {
  final parts = choice.schedule.localDeparture.split(':');
  return date.add(
    Duration(hours: int.parse(parts[0]), minutes: int.parse(parts[1])),
  );
}

List<JourneyMatch> findJourneys(
  List<CommuteLegChoice> choices, {
  required String from,
  required String to,
  required DateTime day,
  bool dayChosen = true,
}) {
  final matches = <JourneyMatch>[];
  if (normalizeSearch(from).isEmpty || normalizeSearch(to).isEmpty) {
    return matches;
  }
  for (final choice in choices) {
    if (!operatesOn(choice, day)) continue;
    // Keep occurrences distinct: loops may visit the same physical stop twice.
    for (final pickup in choice.pickups) {
      final fromScore = searchScore(pickup.name, from);
      if (fromScore < 0) continue;
      for (final dropoff in choice.dropoffsAfter(pickup.id)) {
        final toScore = searchScore(dropoff.name, to);
        if (toScore >= 0) {
          matches.add(
            JourneyMatch(
              choice,
              pickup,
              dropoff,
              fromScore + toScore,
              serviceDate: day,
              dayChosen: dayChosen,
            ),
          );
        }
      }
    }
  }
  matches.sort((a, b) {
    final rank = b.score.compareTo(a.score);
    if (rank != 0) return rank;
    final time = a.choice.schedule.localDeparture.compareTo(
      b.choice.schedule.localDeparture,
    );
    if (time != 0) return time;
    return a.choice.route.name.compareTo(b.choice.route.name);
  });
  return matches;
}

class JourneyCatalog {
  const JourneyCatalog(
    this.routes,
    this.choices,
    this.unreadable,
    this.loadedAt,
  );

  factory JourneyCatalog.from(
    Iterable<wire.RouteCatalogEntry> entries,
    DateTime loadedAt,
  ) {
    final routes = <wire.Route>[];
    final choices = <CommuteLegChoice>[];
    final unreadable = <String>{};
    for (final entry in entries) {
      if (entry.route.archived) continue;
      routes.add(entry.route);
      final patterns = {for (final p in entry.patterns) p.id: p};
      final versions = {for (final v in entry.versions) v.id: v};
      try {
        choices.addAll([
          for (final schedule in entry.schedules)
            CommuteLegChoice(
              route: entry.route,
              pattern: patterns[schedule.patternId]!,
              version: versions[schedule.patternVersionId]!,
              schedule: schedule,
            ),
        ]);
      } catch (_) {
        // One inconsistent route must not hide every other route.
        unreadable.add(entry.route.id);
      }
    }
    return JourneyCatalog(
      List.unmodifiable(routes),
      List.unmodifiable(choices),
      Set.unmodifiable(unreadable),
      loadedAt,
    );
  }

  final List<wire.Route> routes;
  final List<CommuteLegChoice> choices;
  final Set<String> unreadable;
  final DateTime loadedAt;
  int get failedRoutes => unreadable.length;
}

/// The public catalogue, never riders, trips or payments. One request loads it.
/// The last complete copy is kept on the phone so search can open at once, and
/// anything older than five minutes is refreshed behind it. A saved journey is
/// only ever a suggestion: the commute picker reloads it before it can be used.
class JourneyCatalogStore {
  static final _stores = Expando<JourneyCatalogStore>();
  static JourneyCatalogStore forClient(CommuterApi client) =>
      _stores[client] ??= JourneyCatalogStore();
  static const cacheKey = 'route-catalog';
  static const _freshFor = Duration(minutes: 5);
  JourneyCatalog? _value;
  int? _generation;
  Future<JourneyCatalog>? _pending;

  void _scope(int generation) {
    if (_generation == generation) return;
    _value = null;
    _pending = null;
    _generation = generation;
  }

  /// The last complete catalogue, however old, without using the network.
  Future<JourneyCatalog?> saved(CommuterApi client) async {
    final generation = client.sessionGeneration;
    _scope(generation);
    if (_value != null) return _value;
    final copy = await client.publicCache?.read(cacheKey);
    if (_generation != generation) return null;
    // A load that finished while the file was being read is newer.
    if (copy == null || _value != null) return _value;
    try {
      final catalog = JourneyCatalog.from([
        for (final entry in copy.value as List)
          client.client.serializers.deserializeWith(
            wire.RouteCatalogEntry.serializer,
            entry,
          )!,
      ], copy.savedAt);
      return catalog.failedRoutes == 0 ? _value = catalog : null;
    } catch (_) {
      // Written by an app version with a different shape.
      return null;
    }
  }

  /// A catalogue at most five minutes old, or straight from the server when
  /// [refresh] is set. A failed load leaves the previous copy in place.
  Future<JourneyCatalog> load(CommuterApi client, {bool refresh = false}) {
    final generation = client.sessionGeneration;
    _scope(generation);
    if (_pending != null) return _pending!;
    final value = _value;
    if (!refresh && value != null) {
      final age = DateTime.now().difference(value.loadedAt);
      if (!age.isNegative && age < _freshFor) return Future.value(value);
    }
    late final Future<JourneyCatalog> pending;
    pending = _fetch(client, generation).whenComplete(() {
      if (identical(_pending, pending)) _pending = null;
    });
    _pending = pending;
    return pending;
  }

  Future<JourneyCatalog> _fetch(CommuterApi client, int generation) async {
    final entries = await client.routeCatalog();
    client.ensureSession(generation);
    final catalog = JourneyCatalog.from(entries, DateTime.now());
    if (catalog.failedRoutes == 0) {
      _value = catalog;
      final cache = client.publicCache;
      if (cache != null) {
        unawaited(
          cache.write(cacheKey, [
            for (final entry in entries)
              client.client.serializers.serializeWith(
                wire.RouteCatalogEntry.serializer,
                entry,
              ),
          ]),
        );
      }
    }
    return catalog;
  }
}
