// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'trip_share_access.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const TripShareAccessStateEnum _$tripShareAccessStateEnum_pending =
    const TripShareAccessStateEnum._('pending');
const TripShareAccessStateEnum _$tripShareAccessStateEnum_approved =
    const TripShareAccessStateEnum._('approved');
const TripShareAccessStateEnum _$tripShareAccessStateEnum_declined =
    const TripShareAccessStateEnum._('declined');
const TripShareAccessStateEnum _$tripShareAccessStateEnum_revoked =
    const TripShareAccessStateEnum._('revoked');
const TripShareAccessStateEnum _$tripShareAccessStateEnum_withdrawn =
    const TripShareAccessStateEnum._('withdrawn');

TripShareAccessStateEnum _$tripShareAccessStateEnumValueOf(String name) {
  switch (name) {
    case 'pending':
      return _$tripShareAccessStateEnum_pending;
    case 'approved':
      return _$tripShareAccessStateEnum_approved;
    case 'declined':
      return _$tripShareAccessStateEnum_declined;
    case 'revoked':
      return _$tripShareAccessStateEnum_revoked;
    case 'withdrawn':
      return _$tripShareAccessStateEnum_withdrawn;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<TripShareAccessStateEnum> _$tripShareAccessStateEnumValues =
    BuiltSet<TripShareAccessStateEnum>(const <TripShareAccessStateEnum>[
  _$tripShareAccessStateEnum_pending,
  _$tripShareAccessStateEnum_approved,
  _$tripShareAccessStateEnum_declined,
  _$tripShareAccessStateEnum_revoked,
  _$tripShareAccessStateEnum_withdrawn,
]);

Serializer<TripShareAccessStateEnum> _$tripShareAccessStateEnumSerializer =
    _$TripShareAccessStateEnumSerializer();

class _$TripShareAccessStateEnumSerializer
    implements PrimitiveSerializer<TripShareAccessStateEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'pending': 'pending',
    'approved': 'approved',
    'declined': 'declined',
    'revoked': 'revoked',
    'withdrawn': 'withdrawn',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'pending': 'pending',
    'approved': 'approved',
    'declined': 'declined',
    'revoked': 'revoked',
    'withdrawn': 'withdrawn',
  };

  @override
  final Iterable<Type> types = const <Type>[TripShareAccessStateEnum];
  @override
  final String wireName = 'TripShareAccessStateEnum';

  @override
  Object serialize(Serializers serializers, TripShareAccessStateEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  TripShareAccessStateEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      TripShareAccessStateEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$TripShareAccess extends TripShareAccess {
  @override
  final String id;
  @override
  final String recipientName;
  @override
  final String recipientHint;
  @override
  final String editToken;
  @override
  final TripShareAccessStateEnum state;
  @override
  final DateTime? approvedAt;
  @override
  final DateTime? decidedAt;
  @override
  final DateTime createdAt;
  @override
  final DateTime updatedAt;
  @override
  final int version;

  factory _$TripShareAccess([void Function(TripShareAccessBuilder)? updates]) =>
      (TripShareAccessBuilder()..update(updates))._build();

  _$TripShareAccess._(
      {required this.id,
      required this.recipientName,
      required this.recipientHint,
      required this.editToken,
      required this.state,
      this.approvedAt,
      this.decidedAt,
      required this.createdAt,
      required this.updatedAt,
      required this.version})
      : super._();
  @override
  TripShareAccess rebuild(void Function(TripShareAccessBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  TripShareAccessBuilder toBuilder() => TripShareAccessBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is TripShareAccess &&
        id == other.id &&
        recipientName == other.recipientName &&
        recipientHint == other.recipientHint &&
        editToken == other.editToken &&
        state == other.state &&
        approvedAt == other.approvedAt &&
        decidedAt == other.decidedAt &&
        createdAt == other.createdAt &&
        updatedAt == other.updatedAt &&
        version == other.version;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, id.hashCode);
    _$hash = $jc(_$hash, recipientName.hashCode);
    _$hash = $jc(_$hash, recipientHint.hashCode);
    _$hash = $jc(_$hash, editToken.hashCode);
    _$hash = $jc(_$hash, state.hashCode);
    _$hash = $jc(_$hash, approvedAt.hashCode);
    _$hash = $jc(_$hash, decidedAt.hashCode);
    _$hash = $jc(_$hash, createdAt.hashCode);
    _$hash = $jc(_$hash, updatedAt.hashCode);
    _$hash = $jc(_$hash, version.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'TripShareAccess')
          ..add('id', id)
          ..add('recipientName', recipientName)
          ..add('recipientHint', recipientHint)
          ..add('editToken', editToken)
          ..add('state', state)
          ..add('approvedAt', approvedAt)
          ..add('decidedAt', decidedAt)
          ..add('createdAt', createdAt)
          ..add('updatedAt', updatedAt)
          ..add('version', version))
        .toString();
  }
}

class TripShareAccessBuilder
    implements Builder<TripShareAccess, TripShareAccessBuilder> {
  _$TripShareAccess? _$v;

  String? _id;
  String? get id => _$this._id;
  set id(String? id) => _$this._id = id;

  String? _recipientName;
  String? get recipientName => _$this._recipientName;
  set recipientName(String? recipientName) =>
      _$this._recipientName = recipientName;

  String? _recipientHint;
  String? get recipientHint => _$this._recipientHint;
  set recipientHint(String? recipientHint) =>
      _$this._recipientHint = recipientHint;

  String? _editToken;
  String? get editToken => _$this._editToken;
  set editToken(String? editToken) => _$this._editToken = editToken;

  TripShareAccessStateEnum? _state;
  TripShareAccessStateEnum? get state => _$this._state;
  set state(TripShareAccessStateEnum? state) => _$this._state = state;

  DateTime? _approvedAt;
  DateTime? get approvedAt => _$this._approvedAt;
  set approvedAt(DateTime? approvedAt) => _$this._approvedAt = approvedAt;

  DateTime? _decidedAt;
  DateTime? get decidedAt => _$this._decidedAt;
  set decidedAt(DateTime? decidedAt) => _$this._decidedAt = decidedAt;

  DateTime? _createdAt;
  DateTime? get createdAt => _$this._createdAt;
  set createdAt(DateTime? createdAt) => _$this._createdAt = createdAt;

  DateTime? _updatedAt;
  DateTime? get updatedAt => _$this._updatedAt;
  set updatedAt(DateTime? updatedAt) => _$this._updatedAt = updatedAt;

  int? _version;
  int? get version => _$this._version;
  set version(int? version) => _$this._version = version;

  TripShareAccessBuilder() {
    TripShareAccess._defaults(this);
  }

  TripShareAccessBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _id = $v.id;
      _recipientName = $v.recipientName;
      _recipientHint = $v.recipientHint;
      _editToken = $v.editToken;
      _state = $v.state;
      _approvedAt = $v.approvedAt;
      _decidedAt = $v.decidedAt;
      _createdAt = $v.createdAt;
      _updatedAt = $v.updatedAt;
      _version = $v.version;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(TripShareAccess other) {
    _$v = other as _$TripShareAccess;
  }

  @override
  void update(void Function(TripShareAccessBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  TripShareAccess build() => _build();

  _$TripShareAccess _build() {
    final _$result = _$v ??
        _$TripShareAccess._(
          id: BuiltValueNullFieldError.checkNotNull(
              id, r'TripShareAccess', 'id'),
          recipientName: BuiltValueNullFieldError.checkNotNull(
              recipientName, r'TripShareAccess', 'recipientName'),
          recipientHint: BuiltValueNullFieldError.checkNotNull(
              recipientHint, r'TripShareAccess', 'recipientHint'),
          editToken: BuiltValueNullFieldError.checkNotNull(
              editToken, r'TripShareAccess', 'editToken'),
          state: BuiltValueNullFieldError.checkNotNull(
              state, r'TripShareAccess', 'state'),
          approvedAt: approvedAt,
          decidedAt: decidedAt,
          createdAt: BuiltValueNullFieldError.checkNotNull(
              createdAt, r'TripShareAccess', 'createdAt'),
          updatedAt: BuiltValueNullFieldError.checkNotNull(
              updatedAt, r'TripShareAccess', 'updatedAt'),
          version: BuiltValueNullFieldError.checkNotNull(
              version, r'TripShareAccess', 'version'),
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
