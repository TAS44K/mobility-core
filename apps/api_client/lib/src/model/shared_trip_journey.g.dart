// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'shared_trip_journey.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$SharedTripJourney extends SharedTripJourney {
  @override
  final String routeName;
  @override
  final String ownerName;
  @override
  final String? vehiclePlate;
  @override
  final ReservationDetailPickupStop? pickupStop;
  @override
  final ReservationDetailPickupStop? dropoffStop;
  @override
  final LiveTrip live;

  factory _$SharedTripJourney(
          [void Function(SharedTripJourneyBuilder)? updates]) =>
      (SharedTripJourneyBuilder()..update(updates))._build();

  _$SharedTripJourney._(
      {required this.routeName,
      required this.ownerName,
      this.vehiclePlate,
      this.pickupStop,
      this.dropoffStop,
      required this.live})
      : super._();
  @override
  SharedTripJourney rebuild(void Function(SharedTripJourneyBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  SharedTripJourneyBuilder toBuilder() =>
      SharedTripJourneyBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is SharedTripJourney &&
        routeName == other.routeName &&
        ownerName == other.ownerName &&
        vehiclePlate == other.vehiclePlate &&
        pickupStop == other.pickupStop &&
        dropoffStop == other.dropoffStop &&
        live == other.live;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, routeName.hashCode);
    _$hash = $jc(_$hash, ownerName.hashCode);
    _$hash = $jc(_$hash, vehiclePlate.hashCode);
    _$hash = $jc(_$hash, pickupStop.hashCode);
    _$hash = $jc(_$hash, dropoffStop.hashCode);
    _$hash = $jc(_$hash, live.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'SharedTripJourney')
          ..add('routeName', routeName)
          ..add('ownerName', ownerName)
          ..add('vehiclePlate', vehiclePlate)
          ..add('pickupStop', pickupStop)
          ..add('dropoffStop', dropoffStop)
          ..add('live', live))
        .toString();
  }
}

class SharedTripJourneyBuilder
    implements Builder<SharedTripJourney, SharedTripJourneyBuilder> {
  _$SharedTripJourney? _$v;

  String? _routeName;
  String? get routeName => _$this._routeName;
  set routeName(String? routeName) => _$this._routeName = routeName;

  String? _ownerName;
  String? get ownerName => _$this._ownerName;
  set ownerName(String? ownerName) => _$this._ownerName = ownerName;

  String? _vehiclePlate;
  String? get vehiclePlate => _$this._vehiclePlate;
  set vehiclePlate(String? vehiclePlate) => _$this._vehiclePlate = vehiclePlate;

  ReservationDetailPickupStopBuilder? _pickupStop;
  ReservationDetailPickupStopBuilder get pickupStop =>
      _$this._pickupStop ??= ReservationDetailPickupStopBuilder();
  set pickupStop(ReservationDetailPickupStopBuilder? pickupStop) =>
      _$this._pickupStop = pickupStop;

  ReservationDetailPickupStopBuilder? _dropoffStop;
  ReservationDetailPickupStopBuilder get dropoffStop =>
      _$this._dropoffStop ??= ReservationDetailPickupStopBuilder();
  set dropoffStop(ReservationDetailPickupStopBuilder? dropoffStop) =>
      _$this._dropoffStop = dropoffStop;

  LiveTripBuilder? _live;
  LiveTripBuilder get live => _$this._live ??= LiveTripBuilder();
  set live(LiveTripBuilder? live) => _$this._live = live;

  SharedTripJourneyBuilder() {
    SharedTripJourney._defaults(this);
  }

  SharedTripJourneyBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _routeName = $v.routeName;
      _ownerName = $v.ownerName;
      _vehiclePlate = $v.vehiclePlate;
      _pickupStop = $v.pickupStop?.toBuilder();
      _dropoffStop = $v.dropoffStop?.toBuilder();
      _live = $v.live.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(SharedTripJourney other) {
    _$v = other as _$SharedTripJourney;
  }

  @override
  void update(void Function(SharedTripJourneyBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  SharedTripJourney build() => _build();

  _$SharedTripJourney _build() {
    _$SharedTripJourney _$result;
    try {
      _$result = _$v ??
          _$SharedTripJourney._(
            routeName: BuiltValueNullFieldError.checkNotNull(
                routeName, r'SharedTripJourney', 'routeName'),
            ownerName: BuiltValueNullFieldError.checkNotNull(
                ownerName, r'SharedTripJourney', 'ownerName'),
            vehiclePlate: vehiclePlate,
            pickupStop: _pickupStop?.build(),
            dropoffStop: _dropoffStop?.build(),
            live: live.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'pickupStop';
        _pickupStop?.build();
        _$failedField = 'dropoffStop';
        _dropoffStop?.build();
        _$failedField = 'live';
        live.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'SharedTripJourney', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
