// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'route_interest.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const RouteInterestStateEnum _$routeInterestStateEnum_pending =
    const RouteInterestStateEnum._('pending');
const RouteInterestStateEnum _$routeInterestStateEnum_withdrawn =
    const RouteInterestStateEnum._('withdrawn');
const RouteInterestStateEnum _$routeInterestStateEnum_offered =
    const RouteInterestStateEnum._('offered');

RouteInterestStateEnum _$routeInterestStateEnumValueOf(String name) {
  switch (name) {
    case 'pending':
      return _$routeInterestStateEnum_pending;
    case 'withdrawn':
      return _$routeInterestStateEnum_withdrawn;
    case 'offered':
      return _$routeInterestStateEnum_offered;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<RouteInterestStateEnum> _$routeInterestStateEnumValues =
    BuiltSet<RouteInterestStateEnum>(const <RouteInterestStateEnum>[
  _$routeInterestStateEnum_pending,
  _$routeInterestStateEnum_withdrawn,
  _$routeInterestStateEnum_offered,
]);

Serializer<RouteInterestStateEnum> _$routeInterestStateEnumSerializer =
    _$RouteInterestStateEnumSerializer();

class _$RouteInterestStateEnumSerializer
    implements PrimitiveSerializer<RouteInterestStateEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'pending': 'pending',
    'withdrawn': 'withdrawn',
    'offered': 'offered',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'pending': 'pending',
    'withdrawn': 'withdrawn',
    'offered': 'offered',
  };

  @override
  final Iterable<Type> types = const <Type>[RouteInterestStateEnum];
  @override
  final String wireName = 'RouteInterestStateEnum';

  @override
  Object serialize(Serializers serializers, RouteInterestStateEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  RouteInterestStateEnum deserialize(Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      RouteInterestStateEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$RouteInterest extends RouteInterest {
  @override
  final String id;
  @override
  final String riderId;
  @override
  final String riderName;
  @override
  final RouteInterestInput preferences;
  @override
  final DateTime createdAt;
  @override
  final RouteInterestStateEnum state;

  factory _$RouteInterest([void Function(RouteInterestBuilder)? updates]) =>
      (RouteInterestBuilder()..update(updates))._build();

  _$RouteInterest._(
      {required this.id,
      required this.riderId,
      required this.riderName,
      required this.preferences,
      required this.createdAt,
      required this.state})
      : super._();
  @override
  RouteInterest rebuild(void Function(RouteInterestBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  RouteInterestBuilder toBuilder() => RouteInterestBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is RouteInterest &&
        id == other.id &&
        riderId == other.riderId &&
        riderName == other.riderName &&
        preferences == other.preferences &&
        createdAt == other.createdAt &&
        state == other.state;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, id.hashCode);
    _$hash = $jc(_$hash, riderId.hashCode);
    _$hash = $jc(_$hash, riderName.hashCode);
    _$hash = $jc(_$hash, preferences.hashCode);
    _$hash = $jc(_$hash, createdAt.hashCode);
    _$hash = $jc(_$hash, state.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'RouteInterest')
          ..add('id', id)
          ..add('riderId', riderId)
          ..add('riderName', riderName)
          ..add('preferences', preferences)
          ..add('createdAt', createdAt)
          ..add('state', state))
        .toString();
  }
}

class RouteInterestBuilder
    implements Builder<RouteInterest, RouteInterestBuilder> {
  _$RouteInterest? _$v;

  String? _id;
  String? get id => _$this._id;
  set id(String? id) => _$this._id = id;

  String? _riderId;
  String? get riderId => _$this._riderId;
  set riderId(String? riderId) => _$this._riderId = riderId;

  String? _riderName;
  String? get riderName => _$this._riderName;
  set riderName(String? riderName) => _$this._riderName = riderName;

  RouteInterestInputBuilder? _preferences;
  RouteInterestInputBuilder get preferences =>
      _$this._preferences ??= RouteInterestInputBuilder();
  set preferences(RouteInterestInputBuilder? preferences) =>
      _$this._preferences = preferences;

  DateTime? _createdAt;
  DateTime? get createdAt => _$this._createdAt;
  set createdAt(DateTime? createdAt) => _$this._createdAt = createdAt;

  RouteInterestStateEnum? _state;
  RouteInterestStateEnum? get state => _$this._state;
  set state(RouteInterestStateEnum? state) => _$this._state = state;

  RouteInterestBuilder() {
    RouteInterest._defaults(this);
  }

  RouteInterestBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _id = $v.id;
      _riderId = $v.riderId;
      _riderName = $v.riderName;
      _preferences = $v.preferences.toBuilder();
      _createdAt = $v.createdAt;
      _state = $v.state;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(RouteInterest other) {
    _$v = other as _$RouteInterest;
  }

  @override
  void update(void Function(RouteInterestBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  RouteInterest build() => _build();

  _$RouteInterest _build() {
    _$RouteInterest _$result;
    try {
      _$result = _$v ??
          _$RouteInterest._(
            id: BuiltValueNullFieldError.checkNotNull(
                id, r'RouteInterest', 'id'),
            riderId: BuiltValueNullFieldError.checkNotNull(
                riderId, r'RouteInterest', 'riderId'),
            riderName: BuiltValueNullFieldError.checkNotNull(
                riderName, r'RouteInterest', 'riderName'),
            preferences: preferences.build(),
            createdAt: BuiltValueNullFieldError.checkNotNull(
                createdAt, r'RouteInterest', 'createdAt'),
            state: BuiltValueNullFieldError.checkNotNull(
                state, r'RouteInterest', 'state'),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'preferences';
        preferences.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'RouteInterest', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
