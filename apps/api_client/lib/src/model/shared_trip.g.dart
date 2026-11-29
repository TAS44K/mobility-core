// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'shared_trip.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const SharedTripStateEnum _$sharedTripStateEnum_pending =
    const SharedTripStateEnum._('pending');
const SharedTripStateEnum _$sharedTripStateEnum_approved =
    const SharedTripStateEnum._('approved');
const SharedTripStateEnum _$sharedTripStateEnum_declined =
    const SharedTripStateEnum._('declined');
const SharedTripStateEnum _$sharedTripStateEnum_revoked =
    const SharedTripStateEnum._('revoked');
const SharedTripStateEnum _$sharedTripStateEnum_withdrawn =
    const SharedTripStateEnum._('withdrawn');
const SharedTripStateEnum _$sharedTripStateEnum_expired =
    const SharedTripStateEnum._('expired');
const SharedTripStateEnum _$sharedTripStateEnum_ended =
    const SharedTripStateEnum._('ended');
const SharedTripStateEnum _$sharedTripStateEnum_unavailable =
    const SharedTripStateEnum._('unavailable');

SharedTripStateEnum _$sharedTripStateEnumValueOf(String name) {
  switch (name) {
    case 'pending':
      return _$sharedTripStateEnum_pending;
    case 'approved':
      return _$sharedTripStateEnum_approved;
    case 'declined':
      return _$sharedTripStateEnum_declined;
    case 'revoked':
      return _$sharedTripStateEnum_revoked;
    case 'withdrawn':
      return _$sharedTripStateEnum_withdrawn;
    case 'expired':
      return _$sharedTripStateEnum_expired;
    case 'ended':
      return _$sharedTripStateEnum_ended;
    case 'unavailable':
      return _$sharedTripStateEnum_unavailable;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<SharedTripStateEnum> _$sharedTripStateEnumValues =
    BuiltSet<SharedTripStateEnum>(const <SharedTripStateEnum>[
  _$sharedTripStateEnum_pending,
  _$sharedTripStateEnum_approved,
  _$sharedTripStateEnum_declined,
  _$sharedTripStateEnum_revoked,
  _$sharedTripStateEnum_withdrawn,
  _$sharedTripStateEnum_expired,
  _$sharedTripStateEnum_ended,
  _$sharedTripStateEnum_unavailable,
]);

Serializer<SharedTripStateEnum> _$sharedTripStateEnumSerializer =
    _$SharedTripStateEnumSerializer();

class _$SharedTripStateEnumSerializer
    implements PrimitiveSerializer<SharedTripStateEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'pending': 'pending',
    'approved': 'approved',
    'declined': 'declined',
    'revoked': 'revoked',
    'withdrawn': 'withdrawn',
    'expired': 'expired',
    'ended': 'ended',
    'unavailable': 'unavailable',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'pending': 'pending',
    'approved': 'approved',
    'declined': 'declined',
    'revoked': 'revoked',
    'withdrawn': 'withdrawn',
    'expired': 'expired',
    'ended': 'ended',
    'unavailable': 'unavailable',
  };

  @override
  final Iterable<Type> types = const <Type>[SharedTripStateEnum];
  @override
  final String wireName = 'SharedTripStateEnum';

  @override
  Object serialize(Serializers serializers, SharedTripStateEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  SharedTripStateEnum deserialize(Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      SharedTripStateEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$SharedTrip extends SharedTrip {
  @override
  final String id;
  @override
  final SharedTripStateEnum state;
  @override
  final String? ownerName;
  @override
  final DateTime createdAt;
  @override
  final DateTime expiresAt;
  @override
  final SharedTripJourney? journey;

  factory _$SharedTrip([void Function(SharedTripBuilder)? updates]) =>
      (SharedTripBuilder()..update(updates))._build();

  _$SharedTrip._(
      {required this.id,
      required this.state,
      this.ownerName,
      required this.createdAt,
      required this.expiresAt,
      this.journey})
      : super._();
  @override
  SharedTrip rebuild(void Function(SharedTripBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  SharedTripBuilder toBuilder() => SharedTripBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is SharedTrip &&
        id == other.id &&
        state == other.state &&
        ownerName == other.ownerName &&
        createdAt == other.createdAt &&
        expiresAt == other.expiresAt &&
        journey == other.journey;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, id.hashCode);
    _$hash = $jc(_$hash, state.hashCode);
    _$hash = $jc(_$hash, ownerName.hashCode);
    _$hash = $jc(_$hash, createdAt.hashCode);
    _$hash = $jc(_$hash, expiresAt.hashCode);
    _$hash = $jc(_$hash, journey.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'SharedTrip')
          ..add('id', id)
          ..add('state', state)
          ..add('ownerName', ownerName)
          ..add('createdAt', createdAt)
          ..add('expiresAt', expiresAt)
          ..add('journey', journey))
        .toString();
  }
}

class SharedTripBuilder implements Builder<SharedTrip, SharedTripBuilder> {
  _$SharedTrip? _$v;

  String? _id;
  String? get id => _$this._id;
  set id(String? id) => _$this._id = id;

  SharedTripStateEnum? _state;
  SharedTripStateEnum? get state => _$this._state;
  set state(SharedTripStateEnum? state) => _$this._state = state;

  String? _ownerName;
  String? get ownerName => _$this._ownerName;
  set ownerName(String? ownerName) => _$this._ownerName = ownerName;

  DateTime? _createdAt;
  DateTime? get createdAt => _$this._createdAt;
  set createdAt(DateTime? createdAt) => _$this._createdAt = createdAt;

  DateTime? _expiresAt;
  DateTime? get expiresAt => _$this._expiresAt;
  set expiresAt(DateTime? expiresAt) => _$this._expiresAt = expiresAt;

  SharedTripJourneyBuilder? _journey;
  SharedTripJourneyBuilder get journey =>
      _$this._journey ??= SharedTripJourneyBuilder();
  set journey(SharedTripJourneyBuilder? journey) => _$this._journey = journey;

  SharedTripBuilder() {
    SharedTrip._defaults(this);
  }

  SharedTripBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _id = $v.id;
      _state = $v.state;
      _ownerName = $v.ownerName;
      _createdAt = $v.createdAt;
      _expiresAt = $v.expiresAt;
      _journey = $v.journey?.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(SharedTrip other) {
    _$v = other as _$SharedTrip;
  }

  @override
  void update(void Function(SharedTripBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  SharedTrip build() => _build();

  _$SharedTrip _build() {
    _$SharedTrip _$result;
    try {
      _$result = _$v ??
          _$SharedTrip._(
            id: BuiltValueNullFieldError.checkNotNull(id, r'SharedTrip', 'id'),
            state: BuiltValueNullFieldError.checkNotNull(
                state, r'SharedTrip', 'state'),
            ownerName: ownerName,
            createdAt: BuiltValueNullFieldError.checkNotNull(
                createdAt, r'SharedTrip', 'createdAt'),
            expiresAt: BuiltValueNullFieldError.checkNotNull(
                expiresAt, r'SharedTrip', 'expiresAt'),
            journey: _journey?.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'journey';
        _journey?.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'SharedTrip', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
