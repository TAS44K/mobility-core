import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:trotxi_client/scoped_token_store.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;

/// Deliberately no Pass, QR, vehicle, contacts or coordinates in this record.
/// The server alone decides whether a code can be used to board.
class SavedJourney {
  SavedJourney._(
    this.id,
    this.trip,
    this.day,
    this.departure,
    this.returning,
    this.version,
    this.leg,
    this.stops,
    this.waiting, {
    this.code = '',
    DateTime? updated,
  }) : updated = updated ?? day;

  /// The newest booking facts. A list row has no stop names, and an older one
  /// no departure, so keep what [old] knew while it still describes this ride.
  factory SavedJourney._of(
    wire.Reservation r,
    wire.ReservationDetail? detail,
    SavedJourney? old,
  ) {
    final trip = detail?.trip?.id == r.tripId ? detail?.trip : null;
    // A confirmed rider whose bus was cancelled waits for another one. The old
    // departure time would be wrong, so leave it out until Ops assigns a bus.
    final cancelled =
        (trip?.status.name ?? r.tripStatus?.name) ==
        wire.ReservationTripStatusEnum.cancelled.name;
    final leg = '${r.pickupOccurrenceId}/${r.dropoffOccurrenceId}';
    final from = detail?.pickupStop?.name, to = detail?.dropoffStop?.name;
    return SavedJourney._(
      r.id,
      r.tripId!,
      r.travelDate.toDateTime(utc: true),
      cancelled
          ? null
          : (trip?.scheduledAt ?? r.tripScheduledAt)?.toUtc() ??
                (old?.trip == r.tripId ? old?.departure : null),
      r.direction == wire.ReservationDirectionEnum.return_,
      r.version,
      leg,
      from != null && to != null
          ? '$from to $to'
          : detail?.route?.name ?? (old?.leg == leg ? old?.stops : null),
      confirmed(r),
    );
  }

  final String id, trip, leg, code;
  final String? stops;
  final DateTime day, updated;
  final DateTime? departure;
  final bool returning;

  /// Confirmed but without a seat on a bus yet. Losing the bus does not end it.
  final bool waiting;
  final int version;

  // No offline signal for a completed trip. Bound availability to the same
  // late-departure window as Home, including journeys that cross midnight.
  DateTime get cutoff =>
      departure?.add(const Duration(hours: 2)) ??
      day.add(const Duration(days: 1));

  bool get valid =>
      id.isNotEmpty &&
      trip.isNotEmpty &&
      RegExp(r'^[A-Z2-7]{4}$').hasMatch(code) &&
      cutoff.isAfter(updated);

  bool _sameFacts(SavedJourney other) =>
      trip == other.trip &&
      departure == other.departure &&
      version == other.version &&
      leg == other.leg &&
      waiting == other.waiting &&
      stops == other.stops;

  SavedJourney _with({
    DateTime? departure,
    bool busCancelled = false,
    String code = '',
    DateTime? updated,
  }) => SavedJourney._(
    id,
    trip,
    day,
    busCancelled ? null : departure ?? this.departure,
    returning,
    version,
    leg,
    stops,
    waiting,
    code: code,
    updated: updated,
  );

  static bool confirmed(wire.Reservation r) =>
      r.status == wire.ReservationStatusEnum.pending &&
      r.journeyConfirmed == true;

  static bool eligible(wire.Reservation r) =>
      r.tripId != null &&
      r.tripStatus != wire.ReservationTripStatusEnum.completed &&
      (confirmed(r) ||
          r.status == wire.ReservationStatusEnum.reserved &&
              r.tripStatus != wire.ReservationTripStatusEnum.cancelled);

  Map<String, Object?> toJson() => {
    'reservation': id,
    'trip': trip,
    'day': day.toIso8601String(),
    'departure': departure?.toIso8601String(),
    'returning': returning,
    'version': version,
    'leg': leg,
    'stops': stops,
    'waiting': waiting,
    'code': code,
    'updated': updated.toIso8601String(),
  };

  factory SavedJourney._read(Map<String, dynamic> j) => SavedJourney._(
    j['reservation'],
    j['trip'],
    DateTime.parse(j['day']).toUtc(),
    j['departure'] == null ? null : DateTime.parse(j['departure']).toUtc(),
    j['returning'],
    j['version'],
    j['leg'],
    j['stops'],
    j['waiting'],
    code: j['code'],
    updated: DateTime.parse(j['updated']).toUtc(),
  );
}

/// One bounded record in the app's secure session storage. Never use the
/// public route cache for rider data. All disk operations are ordered so a
/// sign-out or cancellation always wins over an earlier delayed write.
class OfflineBoarding extends ChangeNotifier {
  OfflineBoarding(this.tokens, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;
  final ScopedTokenStore tokens;
  final DateTime Function() _clock;
  String get _key => '${tokens.scope.storageKey}.offline-boarding-v1';
  final _saved = <String, SavedJourney>{};

  /// Boardable journeys read from the server in this session, without a code.
  /// A code is only ever saved against one of these, so a pass that arrives
  /// after a sign-out or cancellation has nowhere to go.
  final _known = <String, SavedJourney>{};

  /// The newest version read, kept after a journey ends. A slow reply from
  /// before a decline must not bring the ride back.
  final _versions = <String, int>{};
  String? _owner;
  int? _generation;
  bool _closed = false;
  Timer? _expiry;
  int _revision = 0;
  Future<void> _tail = Future.value();
  Future<void> get settled => _tail;
  static const _limit = 8;

  bool get _current =>
      !_closed && _owner != null && _generation == tokens.generation;

  List<SavedJourney> journeys([String? id]) {
    if (!_current) return const [];
    final now = _clock().toUtc();
    return _saved.values
        .where((j) => (id == null || id == j.id) && j.cutoff.isAfter(now))
        .toList()
      ..sort((a, b) => (a.departure ?? a.day).compareTo(b.departure ?? b.day));
  }

  void attach(String? account) {
    if (_closed) return;
    if (account == null || _owner != null && (!_current || _owner != account)) {
      clear();
    }
    _owner = account;
    _generation = tokens.generation;
  }

  Future<void> _serial(Future<void> Function() action) {
    return _tail = _tail.then((_) async {
      try {
        await action();
      } catch (_) {
        // A device storage failure must never block online boarding or login.
        try {
          await tokens.storage.delete(_key);
        } catch (_) {}
      }
    });
  }

  Future<void> restore({required String? account}) {
    final generation = tokens.generation;
    final revision = _revision;
    return _serial(() async {
      final encoded = await tokens.storage.read(_key);
      if (encoded == null) return;
      final binding = await tokens.commuterSessionBinding();
      if (_closed || generation != tokens.generation || revision != _revision) {
        return;
      }
      final data = jsonDecode(encoded) as Map<String, dynamic>;
      final savedOwner = data['owner'] as String;
      if (binding == null ||
          binding != data['binding'] ||
          savedOwner.isEmpty ||
          account != null && savedOwner != account) {
        await tokens.storage.delete(_key);
        return;
      }
      final rows = (data['journeys'] as List)
          .cast<Map<String, dynamic>>()
          .map(SavedJourney._read)
          .toList();
      if (rows.length > _limit || rows.any((j) => !j.valid)) {
        throw const FormatException();
      }
      _generation = generation;
      _owner = savedOwner;
      _saved.clear();
      final now = _clock().toUtc();
      for (final j in rows) {
        if (j.cutoff.isAfter(now)) _saved[j.id] = j;
      }
      _changed(write: _saved.length != rows.length);
    });
  }

  void _changed({bool write = true}) {
    _expiry?.cancel();
    if (_saved.isNotEmpty) {
      final first = _saved.values
          .map((j) => j.cutoff)
          .reduce((a, b) => a.isBefore(b) ? a : b);
      _expiry = Timer(first.difference(_clock().toUtc()), () {
        final now = _clock().toUtc();
        _saved.removeWhere((_, j) => !j.cutoff.isAfter(now));
        _changed();
      });
    }
    if (write) {
      final owner = _owner;
      final generation = _generation;
      final rows = _saved.values.map((j) => j.toJson()).toList();
      _serial(() async {
        if (rows.isEmpty) return tokens.storage.delete(_key);
        if (generation != tokens.generation) return;
        final binding = await tokens.commuterSessionBinding();
        if (binding == null || generation != tokens.generation) return;
        await tokens.storage.write(
          _key,
          jsonEncode({'owner': owner, 'binding': binding, 'journeys': rows}),
        );
      });
    }
    notifyListeners();
  }

  /// The code belongs to the reservation, not the bus. A new bus, time or
  /// version updates the journey shown beside it and never discards it.
  void observe(wire.Reservation row, {wire.ReservationDetail? detail}) {
    if (!_current) return;
    final old = _known[row.id] ?? _saved[row.id];
    if (row.version < (_versions[row.id] ?? old?.version ?? 0)) return;
    _versions[row.id] = row.version;
    if (!SavedJourney.eligible(row)) {
      end((j) => j.id == row.id);
      return;
    }
    _update(SavedJourney._of(row, detail, old));
  }

  /// Ops can move a departure without touching the reservation.
  void reschedule(String trip, DateTime departure) {
    for (final j in {..._saved, ..._known}.values.toList()) {
      if (j.trip == trip) _update(j._with(departure: departure.toUtc()));
    }
  }

  /// A cancelled bus ends a seat on it, but not a ride still waiting for one.
  void tripOver(String trip, {required bool cancelled}) {
    end((j) => j.trip == trip && !(cancelled && j.waiting));
    for (final j in {..._saved, ..._known}.values.toList()) {
      if (j.trip == trip) _update(j._with(busCancelled: true));
    }
  }

  void _update(SavedJourney facts) {
    _known[facts.id] = facts;
    final saved = _saved[facts.id];
    if (saved == null || saved._sameFacts(facts)) return;
    final now = _clock().toUtc();
    final next = facts._with(code: saved.code, updated: now);
    next.valid ? _saved[facts.id] = next : _saved.remove(facts.id);
    _changed();
  }

  bool knows(String id) => _current && _known.containsKey(id);

  void remember(String id, String code) {
    if (!knows(id)) return;
    final entry = _known[id]!._with(code: code, updated: _clock().toUtc());
    if (!entry.valid) return;
    _saved.remove(id);
    _saved[id] = entry;
    if (_saved.length > _limit) _saved.remove(_saved.keys.first);
    _changed();
  }

  /// Forget journeys that can no longer be boarded.
  void end(bool Function(SavedJourney) ended) {
    if (_closed) return;
    _known.removeWhere((_, j) => ended(j));
    final count = _saved.length;
    _saved.removeWhere((_, j) => ended(j));
    if (_saved.length != count) _changed();
  }

  void clear() {
    if (_closed) return;
    _revision++;
    _known.clear();
    _versions.clear();
    _saved.clear();
    _owner = null;
    _changed();
  }

  @override
  void dispose() {
    _closed = true;
    _expiry?.cancel();
    super.dispose();
  }
}
