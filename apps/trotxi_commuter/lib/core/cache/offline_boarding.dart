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
    this.code,
    this.updated,
    this.stops,
  );

  final String id, trip, code;
  final String? stops;
  final DateTime day, updated;
  final DateTime? departure;
  final bool returning;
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

  bool matches(wire.Reservation r) =>
      id == r.id &&
      trip == r.tripId &&
      version == r.version &&
      day == r.travelDate.toDateTime(utc: true) &&
      returning == (r.direction == wire.ReservationDirectionEnum.return_) &&
      (r.tripScheduledAt == null || departure == r.tripScheduledAt!.toUtc()) &&
      eligible(r);

  static bool eligible(wire.Reservation r) =>
      r.tripId != null &&
      (r.status == wire.ReservationStatusEnum.reserved ||
          r.status == wire.ReservationStatusEnum.pending &&
              r.journeyConfirmed == true) &&
      r.tripStatus != wire.ReservationTripStatusEnum.cancelled &&
      r.tripStatus != wire.ReservationTripStatusEnum.completed;

  Map<String, Object?> toJson() => {
    'reservation': id,
    'trip': trip,
    'day': day.toIso8601String(),
    'departure': departure?.toIso8601String(),
    'returning': returning,
    'version': version,
    'code': code,
    'updated': updated.toIso8601String(),
    'stops': stops,
  };

  factory SavedJourney._read(Map<String, dynamic> j) => SavedJourney._(
    j['reservation'],
    j['trip'],
    DateTime.parse(j['day']).toUtc(),
    j['departure'] == null ? null : DateTime.parse(j['departure']).toUtc(),
    j['returning'],
    j['version'],
    j['code'],
    DateTime.parse(j['updated']).toUtc(),
    j['stops'],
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
  String? _owner;
  int? _generation;
  bool _closed = false;
  Timer? _expiry;
  int _revision = 0;
  int get revision => _revision;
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
        removeWhere((j) => !j.cutoff.isAfter(_clock().toUtc()));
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

  void remember({
    required int revision,
    required wire.Reservation row,
    required String code,
    required DateTime updated,
    wire.ReservationDetail? detail,
  }) {
    if (!_current || revision != _revision || !SavedJourney.eligible(row)) {
      return;
    }
    if (detail != null &&
        (detail.reservation.id != row.id ||
            detail.reservation.version != row.version ||
            detail.reservation.tripId != row.tripId ||
            !SavedJourney.eligible(detail.reservation) ||
            detail.trip != null &&
                (detail.trip!.id != row.tripId ||
                    !const {
                      'active',
                      'scheduled',
                    }.contains(detail.trip!.status.name)))) {
      return;
    }
    final from = detail?.pickupStop?.name;
    final to = detail?.dropoffStop?.name;
    final previous = _saved[row.id];
    final entry = SavedJourney._(
      row.id,
      row.tripId!,
      row.travelDate.toDateTime(utc: true),
      (detail?.trip?.scheduledAt ?? row.tripScheduledAt)?.toUtc(),
      row.direction == wire.ReservationDirectionEnum.return_,
      row.version,
      code,
      updated.toUtc(),
      from != null && to != null
          ? '$from to $to'
          : detail?.route?.name ??
                (previous != null && previous.matches(row)
                    ? previous.stops
                    : null),
    );
    if (!entry.valid || !entry.cutoff.isAfter(_clock().toUtc())) return;
    _saved.remove(row.id);
    _saved[row.id] = entry;
    if (_saved.length > _limit) _saved.remove(_saved.keys.first);
    _changed();
  }

  void removeWhere(
    bool Function(SavedJourney) remove, {
    bool invalidate = false,
  }) {
    if (_closed) return;
    final count = _saved.length;
    _saved.removeWhere((_, j) => remove(j));
    if (invalidate || _saved.length != count) _revision++;
    if (_saved.length != count) _changed();
  }

  void forget(String id) => removeWhere((j) => j.id == id, invalidate: true);

  void clear() {
    if (_closed) return;
    _revision++;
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
