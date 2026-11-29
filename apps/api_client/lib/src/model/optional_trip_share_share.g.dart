// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'optional_trip_share_share.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const OptionalTripShareShareStateEnum _$optionalTripShareShareStateEnum_active =
    const OptionalTripShareShareStateEnum._('active');
const OptionalTripShareShareStateEnum
    _$optionalTripShareShareStateEnum_revoked =
    const OptionalTripShareShareStateEnum._('revoked');
const OptionalTripShareShareStateEnum
    _$optionalTripShareShareStateEnum_expired =
    const OptionalTripShareShareStateEnum._('expired');
const OptionalTripShareShareStateEnum _$optionalTripShareShareStateEnum_ended =
    const OptionalTripShareShareStateEnum._('ended');

OptionalTripShareShareStateEnum _$optionalTripShareShareStateEnumValueOf(
    String name) {
  switch (name) {
    case 'active':
      return _$optionalTripShareShareStateEnum_active;
    case 'revoked':
      return _$optionalTripShareShareStateEnum_revoked;
    case 'expired':
      return _$optionalTripShareShareStateEnum_expired;
    case 'ended':
      return _$optionalTripShareShareStateEnum_ended;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<OptionalTripShareShareStateEnum>
    _$optionalTripShareShareStateEnumValues = BuiltSet<
        OptionalTripShareShareStateEnum>(const <OptionalTripShareShareStateEnum>[
  _$optionalTripShareShareStateEnum_active,
  _$optionalTripShareShareStateEnum_revoked,
  _$optionalTripShareShareStateEnum_expired,
  _$optionalTripShareShareStateEnum_ended,
]);

Serializer<OptionalTripShareShareStateEnum>
    _$optionalTripShareShareStateEnumSerializer =
    _$OptionalTripShareShareStateEnumSerializer();

class _$OptionalTripShareShareStateEnumSerializer
    implements PrimitiveSerializer<OptionalTripShareShareStateEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'active': 'active',
    'revoked': 'revoked',
    'expired': 'expired',
    'ended': 'ended',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'active': 'active',
    'revoked': 'revoked',
    'expired': 'expired',
    'ended': 'ended',
  };

  @override
  final Iterable<Type> types = const <Type>[OptionalTripShareShareStateEnum];
  @override
  final String wireName = 'OptionalTripShareShareStateEnum';

  @override
  Object serialize(
          Serializers serializers, OptionalTripShareShareStateEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  OptionalTripShareShareStateEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      OptionalTripShareShareStateEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$OptionalTripShareShare extends OptionalTripShareShare {
  @override
  final String id;
  @override
  final String reservationId;
  @override
  final String? shareUrl;
  @override
  final String editToken;
  @override
  final OptionalTripShareShareStateEnum state;
  @override
  final DateTime expiresAt;
  @override
  final DateTime? revokedAt;
  @override
  final BuiltList<TripShareAccess> requests;
  @override
  final DateTime createdAt;
  @override
  final DateTime updatedAt;
  @override
  final int version;

  factory _$OptionalTripShareShare(
          [void Function(OptionalTripShareShareBuilder)? updates]) =>
      (OptionalTripShareShareBuilder()..update(updates))._build();

  _$OptionalTripShareShare._(
      {required this.id,
      required this.reservationId,
      this.shareUrl,
      required this.editToken,
      required this.state,
      required this.expiresAt,
      this.revokedAt,
      required this.requests,
      required this.createdAt,
      required this.updatedAt,
      required this.version})
      : super._();
  @override
  OptionalTripShareShare rebuild(
          void Function(OptionalTripShareShareBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  OptionalTripShareShareBuilder toBuilder() =>
      OptionalTripShareShareBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is OptionalTripShareShare &&
        id == other.id &&
        reservationId == other.reservationId &&
        shareUrl == other.shareUrl &&
        editToken == other.editToken &&
        state == other.state &&
        expiresAt == other.expiresAt &&
        revokedAt == other.revokedAt &&
        requests == other.requests &&
        createdAt == other.createdAt &&
        updatedAt == other.updatedAt &&
        version == other.version;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, id.hashCode);
    _$hash = $jc(_$hash, reservationId.hashCode);
    _$hash = $jc(_$hash, shareUrl.hashCode);
    _$hash = $jc(_$hash, editToken.hashCode);
    _$hash = $jc(_$hash, state.hashCode);
    _$hash = $jc(_$hash, expiresAt.hashCode);
    _$hash = $jc(_$hash, revokedAt.hashCode);
    _$hash = $jc(_$hash, requests.hashCode);
    _$hash = $jc(_$hash, createdAt.hashCode);
    _$hash = $jc(_$hash, updatedAt.hashCode);
    _$hash = $jc(_$hash, version.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'OptionalTripShareShare')
          ..add('id', id)
          ..add('reservationId', reservationId)
          ..add('shareUrl', shareUrl)
          ..add('editToken', editToken)
          ..add('state', state)
          ..add('expiresAt', expiresAt)
          ..add('revokedAt', revokedAt)
          ..add('requests', requests)
          ..add('createdAt', createdAt)
          ..add('updatedAt', updatedAt)
          ..add('version', version))
        .toString();
  }
}

class OptionalTripShareShareBuilder
    implements Builder<OptionalTripShareShare, OptionalTripShareShareBuilder> {
  _$OptionalTripShareShare? _$v;

  String? _id;
  String? get id => _$this._id;
  set id(String? id) => _$this._id = id;

  String? _reservationId;
  String? get reservationId => _$this._reservationId;
  set reservationId(String? reservationId) =>
      _$this._reservationId = reservationId;

  String? _shareUrl;
  String? get shareUrl => _$this._shareUrl;
  set shareUrl(String? shareUrl) => _$this._shareUrl = shareUrl;

  String? _editToken;
  String? get editToken => _$this._editToken;
  set editToken(String? editToken) => _$this._editToken = editToken;

  OptionalTripShareShareStateEnum? _state;
  OptionalTripShareShareStateEnum? get state => _$this._state;
  set state(OptionalTripShareShareStateEnum? state) => _$this._state = state;

  DateTime? _expiresAt;
  DateTime? get expiresAt => _$this._expiresAt;
  set expiresAt(DateTime? expiresAt) => _$this._expiresAt = expiresAt;

  DateTime? _revokedAt;
  DateTime? get revokedAt => _$this._revokedAt;
  set revokedAt(DateTime? revokedAt) => _$this._revokedAt = revokedAt;

  ListBuilder<TripShareAccess>? _requests;
  ListBuilder<TripShareAccess> get requests =>
      _$this._requests ??= ListBuilder<TripShareAccess>();
  set requests(ListBuilder<TripShareAccess>? requests) =>
      _$this._requests = requests;

  DateTime? _createdAt;
  DateTime? get createdAt => _$this._createdAt;
  set createdAt(DateTime? createdAt) => _$this._createdAt = createdAt;

  DateTime? _updatedAt;
  DateTime? get updatedAt => _$this._updatedAt;
  set updatedAt(DateTime? updatedAt) => _$this._updatedAt = updatedAt;

  int? _version;
  int? get version => _$this._version;
  set version(int? version) => _$this._version = version;

  OptionalTripShareShareBuilder() {
    OptionalTripShareShare._defaults(this);
  }

  OptionalTripShareShareBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _id = $v.id;
      _reservationId = $v.reservationId;
      _shareUrl = $v.shareUrl;
      _editToken = $v.editToken;
      _state = $v.state;
      _expiresAt = $v.expiresAt;
      _revokedAt = $v.revokedAt;
      _requests = $v.requests.toBuilder();
      _createdAt = $v.createdAt;
      _updatedAt = $v.updatedAt;
      _version = $v.version;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(OptionalTripShareShare other) {
    _$v = other as _$OptionalTripShareShare;
  }

  @override
  void update(void Function(OptionalTripShareShareBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  OptionalTripShareShare build() => _build();

  _$OptionalTripShareShare _build() {
    _$OptionalTripShareShare _$result;
    try {
      _$result = _$v ??
          _$OptionalTripShareShare._(
            id: BuiltValueNullFieldError.checkNotNull(
                id, r'OptionalTripShareShare', 'id'),
            reservationId: BuiltValueNullFieldError.checkNotNull(
                reservationId, r'OptionalTripShareShare', 'reservationId'),
            shareUrl: shareUrl,
            editToken: BuiltValueNullFieldError.checkNotNull(
                editToken, r'OptionalTripShareShare', 'editToken'),
            state: BuiltValueNullFieldError.checkNotNull(
                state, r'OptionalTripShareShare', 'state'),
            expiresAt: BuiltValueNullFieldError.checkNotNull(
                expiresAt, r'OptionalTripShareShare', 'expiresAt'),
            revokedAt: revokedAt,
            requests: requests.build(),
            createdAt: BuiltValueNullFieldError.checkNotNull(
                createdAt, r'OptionalTripShareShare', 'createdAt'),
            updatedAt: BuiltValueNullFieldError.checkNotNull(
                updatedAt, r'OptionalTripShareShare', 'updatedAt'),
            version: BuiltValueNullFieldError.checkNotNull(
                version, r'OptionalTripShareShare', 'version'),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'requests';
        requests.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'OptionalTripShareShare', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
