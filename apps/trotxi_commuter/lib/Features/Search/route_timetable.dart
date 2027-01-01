import 'package:trotxi_client/commute_selection.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';

/// A recurring departure is independent of whether Ops has generated a bus.
/// Clip both ends to the exact version's lifetime at the Ghana departure time.
class RouteDeparture {
  const RouteDeparture._(this.choice, this.start, this.end);
  final CommuteLegChoice choice;
  final DateTime start;
  final DateTime? end;

  static RouteDeparture? from(CommuteLegChoice choice, DateTime today) {
    final schedule = choice.schedule;
    var start = schedule.effectiveFrom.toDateTime(utc: true);
    var end = schedule.effectiveTo?.toDateTime(utc: true);
    final parts = schedule.localDeparture.split(':');
    final time = Duration(
      hours: int.parse(parts[0]),
      minutes: int.parse(parts[1]),
    );
    // The first service day whose departure is at or after this instant.
    DateTime boundary(DateTime instant) {
      final d = instant.toUtc();
      final day = DateTime.utc(d.year, d.month, d.day);
      return day.add(time).isBefore(d) ? day.add(const Duration(days: 1)) : day;
    }

    if (choice.version.effectiveFrom case final from?) {
      final first = boundary(from);
      if (first.isAfter(start)) start = first;
    }
    if (choice.version.effectiveTo case final to?) {
      final last = boundary(to).subtract(const Duration(days: 1));
      if (end == null || last.isBefore(end)) end = last;
    }
    final first = start.isBefore(today) ? today : start;
    if (!schedule.weekdays.any((day) {
      final date = first.add(Duration(days: (day - first.weekday) % 7));
      return end == null || !date.isAfter(end);
    })) {
      return null;
    }
    return RouteDeparture._(choice, start, end);
  }
}

class RouteDirection {
  RouteDirection(this.pattern, this.version);
  final wire.Pattern pattern;
  final wire.PatternVersion version;
  final departures = <RouteDeparture>[];
  bool get going => pattern.direction == wire.PatternDirectionEnum.outbound;
  String get label => going ? 'Going' : 'Coming back';
}

/// Group by version so a future timetable cannot put today's stops on a
/// different route line. Only fill gaps in the catalogue for the opened route.
Future<({List<RouteDirection> directions, bool incomplete})> routeDirections(
  CommuterApi client,
  wire.Route route,
  List<RouteDeparture> departures,
) async {
  final generation = client.sessionGeneration;
  final byVersion = <String, RouteDirection>{};
  final patterns = <String, wire.Pattern>{};
  for (final departure in departures) {
    final choice = departure.choice;
    patterns[choice.pattern.id] = choice.pattern;
    final item = byVersion.putIfAbsent(
      choice.version.id,
      () => RouteDirection(choice.pattern, choice.version),
    );
    item.departures.add(departure);
  }
  // The catalogue only embeds versions with a schedule. A published pattern
  // with no timetable still has a map and stops under its publishedVersionId.
  var incomplete = false;
  await Future.wait(
    route.patternIds.map((id) async {
      try {
        final pattern = patterns[id] ?? await client.pattern(id);
        client.ensureSession(generation);
        final current = pattern.publishedVersionId;
        if (pattern.routeId != route.id ||
            pattern.id != id ||
            current == null) {
          incomplete = true;
          return;
        }
        if (byVersion.containsKey(current)) return;
        final version = await client.patternVersion(id, current);
        if (version.patternId != id ||
            version.id != current ||
            version.state == wire.PatternVersionStateEnum.draft ||
            version.stops.length < 2) {
          incomplete = true;
          return;
        }
        byVersion[current] = RouteDirection(pattern, version);
      } on TrotxiException catch (e) {
        if (e is UnauthorizedException || e is UpgradeRequiredException) {
          rethrow;
        }
        incomplete = true;
      }
    }),
  );
  client.ensureSession(generation);
  final directions = byVersion.values.toList()
    ..sort((a, b) {
      if (a.going != b.going) return a.going ? -1 : 1;
      if (a.departures.isEmpty != b.departures.isEmpty) {
        return a.departures.isEmpty ? 1 : -1;
      }
      return a.version.revision.compareTo(b.version.revision);
    });
  return (directions: directions, incomplete: incomplete);
}
