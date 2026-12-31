// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'membership_next_journey.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const MembershipNextJourneyDirectionEnum
    _$membershipNextJourneyDirectionEnum_outbound =
    const MembershipNextJourneyDirectionEnum._('outbound');
const MembershipNextJourneyDirectionEnum
    _$membershipNextJourneyDirectionEnum_return_ =
    const MembershipNextJourneyDirectionEnum._('return_');

MembershipNextJourneyDirectionEnum _$membershipNextJourneyDirectionEnumValueOf(
    String name) {
  switch (name) {
    case 'outbound':
      return _$membershipNextJourneyDirectionEnum_outbound;
    case 'return_':
      return _$membershipNextJourneyDirectionEnum_return_;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<MembershipNextJourneyDirectionEnum>
    _$membershipNextJourneyDirectionEnumValues = BuiltSet<
        MembershipNextJourneyDirectionEnum>(const <MembershipNextJourneyDirectionEnum>[
  _$membershipNextJourneyDirectionEnum_outbound,
  _$membershipNextJourneyDirectionEnum_return_,
]);

Serializer<MembershipNextJourneyDirectionEnum>
    _$membershipNextJourneyDirectionEnumSerializer =
    _$MembershipNextJourneyDirectionEnumSerializer();

class _$MembershipNextJourneyDirectionEnumSerializer
    implements PrimitiveSerializer<MembershipNextJourneyDirectionEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'outbound': 'outbound',
    'return_': 'return',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'outbound': 'outbound',
    'return': 'return_',
  };

  @override
  final Iterable<Type> types = const <Type>[MembershipNextJourneyDirectionEnum];
  @override
  final String wireName = 'MembershipNextJourneyDirectionEnum';

  @override
  Object serialize(
          Serializers serializers, MembershipNextJourneyDirectionEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  MembershipNextJourneyDirectionEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      MembershipNextJourneyDirectionEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$MembershipNextJourney extends MembershipNextJourney {
  @override
  final String tripId;
  @override
  final Date travelDate;
  @override
  final MembershipNextJourneyDirectionEnum direction;
  @override
  final DateTime scheduledAt;

  factory _$MembershipNextJourney(
          [void Function(MembershipNextJourneyBuilder)? updates]) =>
      (MembershipNextJourneyBuilder()..update(updates))._build();

  _$MembershipNextJourney._(
      {required this.tripId,
      required this.travelDate,
      required this.direction,
      required this.scheduledAt})
      : super._();
  @override
  MembershipNextJourney rebuild(
          void Function(MembershipNextJourneyBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  MembershipNextJourneyBuilder toBuilder() =>
      MembershipNextJourneyBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is MembershipNextJourney &&
        tripId == other.tripId &&
        travelDate == other.travelDate &&
        direction == other.direction &&
        scheduledAt == other.scheduledAt;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, tripId.hashCode);
    _$hash = $jc(_$hash, travelDate.hashCode);
    _$hash = $jc(_$hash, direction.hashCode);
    _$hash = $jc(_$hash, scheduledAt.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'MembershipNextJourney')
          ..add('tripId', tripId)
          ..add('travelDate', travelDate)
          ..add('direction', direction)
          ..add('scheduledAt', scheduledAt))
        .toString();
  }
}

class MembershipNextJourneyBuilder
    implements Builder<MembershipNextJourney, MembershipNextJourneyBuilder> {
  _$MembershipNextJourney? _$v;

  String? _tripId;
  String? get tripId => _$this._tripId;
  set tripId(String? tripId) => _$this._tripId = tripId;

  Date? _travelDate;
  Date? get travelDate => _$this._travelDate;
  set travelDate(Date? travelDate) => _$this._travelDate = travelDate;

  MembershipNextJourneyDirectionEnum? _direction;
  MembershipNextJourneyDirectionEnum? get direction => _$this._direction;
  set direction(MembershipNextJourneyDirectionEnum? direction) =>
      _$this._direction = direction;

  DateTime? _scheduledAt;
  DateTime? get scheduledAt => _$this._scheduledAt;
  set scheduledAt(DateTime? scheduledAt) => _$this._scheduledAt = scheduledAt;

  MembershipNextJourneyBuilder() {
    MembershipNextJourney._defaults(this);
  }

  MembershipNextJourneyBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _tripId = $v.tripId;
      _travelDate = $v.travelDate;
      _direction = $v.direction;
      _scheduledAt = $v.scheduledAt;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(MembershipNextJourney other) {
    _$v = other as _$MembershipNextJourney;
  }

  @override
  void update(void Function(MembershipNextJourneyBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  MembershipNextJourney build() => _build();

  _$MembershipNextJourney _build() {
    final _$result = _$v ??
        _$MembershipNextJourney._(
          tripId: BuiltValueNullFieldError.checkNotNull(
              tripId, r'MembershipNextJourney', 'tripId'),
          travelDate: BuiltValueNullFieldError.checkNotNull(
              travelDate, r'MembershipNextJourney', 'travelDate'),
          direction: BuiltValueNullFieldError.checkNotNull(
              direction, r'MembershipNextJourney', 'direction'),
          scheduledAt: BuiltValueNullFieldError.checkNotNull(
              scheduledAt, r'MembershipNextJourney', 'scheduledAt'),
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
