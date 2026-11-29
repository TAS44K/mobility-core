// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'trip_share.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const TripShareStateEnum _$tripShareStateEnum_active =
    const TripShareStateEnum._('active');
const TripShareStateEnum _$tripShareStateEnum_revoked =
    const TripShareStateEnum._('revoked');
const TripShareStateEnum _$tripShareStateEnum_expired =
    const TripShareStateEnum._('expired');
const TripShareStateEnum _$tripShareStateEnum_ended =
    const TripShareStateEnum._('ended');

TripShareStateEnum _$tripShareStateEnumValueOf(String name) {
  switch (name) {
    case 'active':
      return _$tripShareStateEnum_active;
    case 'revoked':
      return _$tripShareStateEnum_revoked;
    case 'expired':
      return _$tripShareStateEnum_expired;
    case 'ended':
      return _$tripShareStateEnum_ended;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<TripShareStateEnum> _$tripShareStateEnumValues =
    BuiltSet<TripShareStateEnum>(const <TripShareStateEnum>[
  _$tripShareStateEnum_active,
  _$tripShareStateEnum_revoked,
  _$tripShareStateEnum_expired,
  _$tripShareStateEnum_ended,
]);

Serializer<TripShareStateEnum> _$tripShareStateEnumSerializer =
    _$TripShareStateEnumSerializer();

class _$TripShareStateEnumSerializer
    implements PrimitiveSerializer<TripShareStateEnum> {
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
  final Iterable<Type> types = const <Type>[TripShareStateEnum];
  @override
  final String wireName = 'TripShareStateEnum';

  @override
  Object serialize(Serializers serializers, TripShareStateEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  TripShareStateEnum deserialize(Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      TripShareStateEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$TripShare extends TripShare {
  @override
  final String id;
  @override
  final String reservationId;
  @override
  final String? shareUrl;
  @override
  final String editToken;
  @override
  final TripShareStateEnum state;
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

  factory _$TripShare([void Function(TripShareBuilder)? updates]) =>
      (TripShareBuilder()..update(updates))._build();

  _$TripShare._(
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
  TripShare rebuild(void Function(TripShareBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  TripShareBuilder toBuilder() => TripShareBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is TripShare &&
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
    return (newBuiltValueToStringHelper(r'TripShare')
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

class TripShareBuilder implements Builder<TripShare, TripShareBuilder> {
  _$TripShare? _$v;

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

  TripShareStateEnum? _state;
  TripShareStateEnum? get state => _$this._state;
  set state(TripShareStateEnum? state) => _$this._state = state;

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

  TripShareBuilder() {
    TripShare._defaults(this);
  }

  TripShareBuilder get _$this {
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
  void replace(TripShare other) {
    _$v = other as _$TripShare;
  }

  @override
  void update(void Function(TripShareBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  TripShare build() => _build();

  _$TripShare _build() {
    _$TripShare _$result;
    try {
      _$result = _$v ??
          _$TripShare._(
            id: BuiltValueNullFieldError.checkNotNull(id, r'TripShare', 'id'),
            reservationId: BuiltValueNullFieldError.checkNotNull(
                reservationId, r'TripShare', 'reservationId'),
            shareUrl: shareUrl,
            editToken: BuiltValueNullFieldError.checkNotNull(
                editToken, r'TripShare', 'editToken'),
            state: BuiltValueNullFieldError.checkNotNull(
                state, r'TripShare', 'state'),
            expiresAt: BuiltValueNullFieldError.checkNotNull(
                expiresAt, r'TripShare', 'expiresAt'),
            revokedAt: revokedAt,
            requests: requests.build(),
            createdAt: BuiltValueNullFieldError.checkNotNull(
                createdAt, r'TripShare', 'createdAt'),
            updatedAt: BuiltValueNullFieldError.checkNotNull(
                updatedAt, r'TripShare', 'updatedAt'),
            version: BuiltValueNullFieldError.checkNotNull(
                version, r'TripShare', 'version'),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'requests';
        requests.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'TripShare', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
