// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'reservation_allocation_input.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$ReservationAllocationInput extends ReservationAllocationInput {
  @override
  final String tripId;

  factory _$ReservationAllocationInput(
          [void Function(ReservationAllocationInputBuilder)? updates]) =>
      (ReservationAllocationInputBuilder()..update(updates))._build();

  _$ReservationAllocationInput._({required this.tripId}) : super._();
  @override
  ReservationAllocationInput rebuild(
          void Function(ReservationAllocationInputBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  ReservationAllocationInputBuilder toBuilder() =>
      ReservationAllocationInputBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is ReservationAllocationInput && tripId == other.tripId;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, tripId.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'ReservationAllocationInput')
          ..add('tripId', tripId))
        .toString();
  }
}

class ReservationAllocationInputBuilder
    implements
        Builder<ReservationAllocationInput, ReservationAllocationInputBuilder> {
  _$ReservationAllocationInput? _$v;

  String? _tripId;
  String? get tripId => _$this._tripId;
  set tripId(String? tripId) => _$this._tripId = tripId;

  ReservationAllocationInputBuilder() {
    ReservationAllocationInput._defaults(this);
  }

  ReservationAllocationInputBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _tripId = $v.tripId;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(ReservationAllocationInput other) {
    _$v = other as _$ReservationAllocationInput;
  }

  @override
  void update(void Function(ReservationAllocationInputBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  ReservationAllocationInput build() => _build();

  _$ReservationAllocationInput _build() {
    final _$result = _$v ??
        _$ReservationAllocationInput._(
          tripId: BuiltValueNullFieldError.checkNotNull(
              tripId, r'ReservationAllocationInput', 'tripId'),
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
