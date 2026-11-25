// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'ops_system_health_queues_inner.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const OpsSystemHealthQueuesInnerNameEnum
    _$opsSystemHealthQueuesInnerNameEnum_email =
    const OpsSystemHealthQueuesInnerNameEnum._('email');
const OpsSystemHealthQueuesInnerNameEnum
    _$opsSystemHealthQueuesInnerNameEnum_push =
    const OpsSystemHealthQueuesInnerNameEnum._('push');
const OpsSystemHealthQueuesInnerNameEnum
    _$opsSystemHealthQueuesInnerNameEnum_driverSms =
    const OpsSystemHealthQueuesInnerNameEnum._('driverSms');
const OpsSystemHealthQueuesInnerNameEnum
    _$opsSystemHealthQueuesInnerNameEnum_paymentEvents =
    const OpsSystemHealthQueuesInnerNameEnum._('paymentEvents');

OpsSystemHealthQueuesInnerNameEnum _$opsSystemHealthQueuesInnerNameEnumValueOf(
    String name) {
  switch (name) {
    case 'email':
      return _$opsSystemHealthQueuesInnerNameEnum_email;
    case 'push':
      return _$opsSystemHealthQueuesInnerNameEnum_push;
    case 'driverSms':
      return _$opsSystemHealthQueuesInnerNameEnum_driverSms;
    case 'paymentEvents':
      return _$opsSystemHealthQueuesInnerNameEnum_paymentEvents;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<OpsSystemHealthQueuesInnerNameEnum>
    _$opsSystemHealthQueuesInnerNameEnumValues = BuiltSet<
        OpsSystemHealthQueuesInnerNameEnum>(const <OpsSystemHealthQueuesInnerNameEnum>[
  _$opsSystemHealthQueuesInnerNameEnum_email,
  _$opsSystemHealthQueuesInnerNameEnum_push,
  _$opsSystemHealthQueuesInnerNameEnum_driverSms,
  _$opsSystemHealthQueuesInnerNameEnum_paymentEvents,
]);

Serializer<OpsSystemHealthQueuesInnerNameEnum>
    _$opsSystemHealthQueuesInnerNameEnumSerializer =
    _$OpsSystemHealthQueuesInnerNameEnumSerializer();

class _$OpsSystemHealthQueuesInnerNameEnumSerializer
    implements PrimitiveSerializer<OpsSystemHealthQueuesInnerNameEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'email': 'email',
    'push': 'push',
    'driverSms': 'driver_sms',
    'paymentEvents': 'payment_events',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'email': 'email',
    'push': 'push',
    'driver_sms': 'driverSms',
    'payment_events': 'paymentEvents',
  };

  @override
  final Iterable<Type> types = const <Type>[OpsSystemHealthQueuesInnerNameEnum];
  @override
  final String wireName = 'OpsSystemHealthQueuesInnerNameEnum';

  @override
  Object serialize(
          Serializers serializers, OpsSystemHealthQueuesInnerNameEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  OpsSystemHealthQueuesInnerNameEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      OpsSystemHealthQueuesInnerNameEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$OpsSystemHealthQueuesInner extends OpsSystemHealthQueuesInner {
  @override
  final OpsSystemHealthQueuesInnerNameEnum name;
  @override
  final int pending;
  @override
  final int failed;
  @override
  final int unknown;
  @override
  final DateTime? oldestPendingAt;

  factory _$OpsSystemHealthQueuesInner(
          [void Function(OpsSystemHealthQueuesInnerBuilder)? updates]) =>
      (OpsSystemHealthQueuesInnerBuilder()..update(updates))._build();

  _$OpsSystemHealthQueuesInner._(
      {required this.name,
      required this.pending,
      required this.failed,
      required this.unknown,
      this.oldestPendingAt})
      : super._();
  @override
  OpsSystemHealthQueuesInner rebuild(
          void Function(OpsSystemHealthQueuesInnerBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  OpsSystemHealthQueuesInnerBuilder toBuilder() =>
      OpsSystemHealthQueuesInnerBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is OpsSystemHealthQueuesInner &&
        name == other.name &&
        pending == other.pending &&
        failed == other.failed &&
        unknown == other.unknown &&
        oldestPendingAt == other.oldestPendingAt;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, name.hashCode);
    _$hash = $jc(_$hash, pending.hashCode);
    _$hash = $jc(_$hash, failed.hashCode);
    _$hash = $jc(_$hash, unknown.hashCode);
    _$hash = $jc(_$hash, oldestPendingAt.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'OpsSystemHealthQueuesInner')
          ..add('name', name)
          ..add('pending', pending)
          ..add('failed', failed)
          ..add('unknown', unknown)
          ..add('oldestPendingAt', oldestPendingAt))
        .toString();
  }
}

class OpsSystemHealthQueuesInnerBuilder
    implements
        Builder<OpsSystemHealthQueuesInner, OpsSystemHealthQueuesInnerBuilder> {
  _$OpsSystemHealthQueuesInner? _$v;

  OpsSystemHealthQueuesInnerNameEnum? _name;
  OpsSystemHealthQueuesInnerNameEnum? get name => _$this._name;
  set name(OpsSystemHealthQueuesInnerNameEnum? name) => _$this._name = name;

  int? _pending;
  int? get pending => _$this._pending;
  set pending(int? pending) => _$this._pending = pending;

  int? _failed;
  int? get failed => _$this._failed;
  set failed(int? failed) => _$this._failed = failed;

  int? _unknown;
  int? get unknown => _$this._unknown;
  set unknown(int? unknown) => _$this._unknown = unknown;

  DateTime? _oldestPendingAt;
  DateTime? get oldestPendingAt => _$this._oldestPendingAt;
  set oldestPendingAt(DateTime? oldestPendingAt) =>
      _$this._oldestPendingAt = oldestPendingAt;

  OpsSystemHealthQueuesInnerBuilder() {
    OpsSystemHealthQueuesInner._defaults(this);
  }

  OpsSystemHealthQueuesInnerBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _name = $v.name;
      _pending = $v.pending;
      _failed = $v.failed;
      _unknown = $v.unknown;
      _oldestPendingAt = $v.oldestPendingAt;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(OpsSystemHealthQueuesInner other) {
    _$v = other as _$OpsSystemHealthQueuesInner;
  }

  @override
  void update(void Function(OpsSystemHealthQueuesInnerBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  OpsSystemHealthQueuesInner build() => _build();

  _$OpsSystemHealthQueuesInner _build() {
    final _$result = _$v ??
        _$OpsSystemHealthQueuesInner._(
          name: BuiltValueNullFieldError.checkNotNull(
              name, r'OpsSystemHealthQueuesInner', 'name'),
          pending: BuiltValueNullFieldError.checkNotNull(
              pending, r'OpsSystemHealthQueuesInner', 'pending'),
          failed: BuiltValueNullFieldError.checkNotNull(
              failed, r'OpsSystemHealthQueuesInner', 'failed'),
          unknown: BuiltValueNullFieldError.checkNotNull(
              unknown, r'OpsSystemHealthQueuesInner', 'unknown'),
          oldestPendingAt: oldestPendingAt,
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
