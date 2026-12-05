// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'ops_system_health_groups_inner.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_push =
    const OpsSystemHealthGroupsInnerNameEnum._('push');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_messages =
    const OpsSystemHealthGroupsInnerNameEnum._('messages');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_reportSchedules =
    const OpsSystemHealthGroupsInnerNameEnum._('reportSchedules');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_payments =
    const OpsSystemHealthGroupsInnerNameEnum._('payments');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_privacy =
    const OpsSystemHealthGroupsInnerNameEnum._('privacy');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_timetable =
    const OpsSystemHealthGroupsInnerNameEnum._('timetable');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_noShowsCatchUp =
    const OpsSystemHealthGroupsInnerNameEnum._('noShowsCatchUp');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_defaults =
    const OpsSystemHealthGroupsInnerNameEnum._('defaults');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_nightly =
    const OpsSystemHealthGroupsInnerNameEnum._('nightly');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_asks =
    const OpsSystemHealthGroupsInnerNameEnum._('asks');
const OpsSystemHealthGroupsInnerNameEnum
    _$opsSystemHealthGroupsInnerNameEnum_noShows =
    const OpsSystemHealthGroupsInnerNameEnum._('noShows');

OpsSystemHealthGroupsInnerNameEnum _$opsSystemHealthGroupsInnerNameEnumValueOf(
    String name) {
  switch (name) {
    case 'push':
      return _$opsSystemHealthGroupsInnerNameEnum_push;
    case 'messages':
      return _$opsSystemHealthGroupsInnerNameEnum_messages;
    case 'reportSchedules':
      return _$opsSystemHealthGroupsInnerNameEnum_reportSchedules;
    case 'payments':
      return _$opsSystemHealthGroupsInnerNameEnum_payments;
    case 'privacy':
      return _$opsSystemHealthGroupsInnerNameEnum_privacy;
    case 'timetable':
      return _$opsSystemHealthGroupsInnerNameEnum_timetable;
    case 'noShowsCatchUp':
      return _$opsSystemHealthGroupsInnerNameEnum_noShowsCatchUp;
    case 'defaults':
      return _$opsSystemHealthGroupsInnerNameEnum_defaults;
    case 'nightly':
      return _$opsSystemHealthGroupsInnerNameEnum_nightly;
    case 'asks':
      return _$opsSystemHealthGroupsInnerNameEnum_asks;
    case 'noShows':
      return _$opsSystemHealthGroupsInnerNameEnum_noShows;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<OpsSystemHealthGroupsInnerNameEnum>
    _$opsSystemHealthGroupsInnerNameEnumValues = BuiltSet<
        OpsSystemHealthGroupsInnerNameEnum>(const <OpsSystemHealthGroupsInnerNameEnum>[
  _$opsSystemHealthGroupsInnerNameEnum_push,
  _$opsSystemHealthGroupsInnerNameEnum_messages,
  _$opsSystemHealthGroupsInnerNameEnum_reportSchedules,
  _$opsSystemHealthGroupsInnerNameEnum_payments,
  _$opsSystemHealthGroupsInnerNameEnum_privacy,
  _$opsSystemHealthGroupsInnerNameEnum_timetable,
  _$opsSystemHealthGroupsInnerNameEnum_noShowsCatchUp,
  _$opsSystemHealthGroupsInnerNameEnum_defaults,
  _$opsSystemHealthGroupsInnerNameEnum_nightly,
  _$opsSystemHealthGroupsInnerNameEnum_asks,
  _$opsSystemHealthGroupsInnerNameEnum_noShows,
]);

const OpsSystemHealthGroupsInnerStateEnum
    _$opsSystemHealthGroupsInnerStateEnum_disabled =
    const OpsSystemHealthGroupsInnerStateEnum._('disabled');
const OpsSystemHealthGroupsInnerStateEnum
    _$opsSystemHealthGroupsInnerStateEnum_waiting =
    const OpsSystemHealthGroupsInnerStateEnum._('waiting');
const OpsSystemHealthGroupsInnerStateEnum
    _$opsSystemHealthGroupsInnerStateEnum_running =
    const OpsSystemHealthGroupsInnerStateEnum._('running');
const OpsSystemHealthGroupsInnerStateEnum
    _$opsSystemHealthGroupsInnerStateEnum_healthy =
    const OpsSystemHealthGroupsInnerStateEnum._('healthy');
const OpsSystemHealthGroupsInnerStateEnum
    _$opsSystemHealthGroupsInnerStateEnum_overdue =
    const OpsSystemHealthGroupsInnerStateEnum._('overdue');
const OpsSystemHealthGroupsInnerStateEnum
    _$opsSystemHealthGroupsInnerStateEnum_failed =
    const OpsSystemHealthGroupsInnerStateEnum._('failed');

OpsSystemHealthGroupsInnerStateEnum
    _$opsSystemHealthGroupsInnerStateEnumValueOf(String name) {
  switch (name) {
    case 'disabled':
      return _$opsSystemHealthGroupsInnerStateEnum_disabled;
    case 'waiting':
      return _$opsSystemHealthGroupsInnerStateEnum_waiting;
    case 'running':
      return _$opsSystemHealthGroupsInnerStateEnum_running;
    case 'healthy':
      return _$opsSystemHealthGroupsInnerStateEnum_healthy;
    case 'overdue':
      return _$opsSystemHealthGroupsInnerStateEnum_overdue;
    case 'failed':
      return _$opsSystemHealthGroupsInnerStateEnum_failed;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<OpsSystemHealthGroupsInnerStateEnum>
    _$opsSystemHealthGroupsInnerStateEnumValues = BuiltSet<
        OpsSystemHealthGroupsInnerStateEnum>(const <OpsSystemHealthGroupsInnerStateEnum>[
  _$opsSystemHealthGroupsInnerStateEnum_disabled,
  _$opsSystemHealthGroupsInnerStateEnum_waiting,
  _$opsSystemHealthGroupsInnerStateEnum_running,
  _$opsSystemHealthGroupsInnerStateEnum_healthy,
  _$opsSystemHealthGroupsInnerStateEnum_overdue,
  _$opsSystemHealthGroupsInnerStateEnum_failed,
]);

Serializer<OpsSystemHealthGroupsInnerNameEnum>
    _$opsSystemHealthGroupsInnerNameEnumSerializer =
    _$OpsSystemHealthGroupsInnerNameEnumSerializer();
Serializer<OpsSystemHealthGroupsInnerStateEnum>
    _$opsSystemHealthGroupsInnerStateEnumSerializer =
    _$OpsSystemHealthGroupsInnerStateEnumSerializer();

class _$OpsSystemHealthGroupsInnerNameEnumSerializer
    implements PrimitiveSerializer<OpsSystemHealthGroupsInnerNameEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'push': 'push',
    'messages': 'messages',
    'reportSchedules': 'report-schedules',
    'payments': 'payments',
    'privacy': 'privacy',
    'timetable': 'timetable',
    'noShowsCatchUp': 'no-shows-catch-up',
    'defaults': 'defaults',
    'nightly': 'nightly',
    'asks': 'asks',
    'noShows': 'no-shows',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'push': 'push',
    'messages': 'messages',
    'report-schedules': 'reportSchedules',
    'payments': 'payments',
    'privacy': 'privacy',
    'timetable': 'timetable',
    'no-shows-catch-up': 'noShowsCatchUp',
    'defaults': 'defaults',
    'nightly': 'nightly',
    'asks': 'asks',
    'no-shows': 'noShows',
  };

  @override
  final Iterable<Type> types = const <Type>[OpsSystemHealthGroupsInnerNameEnum];
  @override
  final String wireName = 'OpsSystemHealthGroupsInnerNameEnum';

  @override
  Object serialize(
          Serializers serializers, OpsSystemHealthGroupsInnerNameEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  OpsSystemHealthGroupsInnerNameEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      OpsSystemHealthGroupsInnerNameEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$OpsSystemHealthGroupsInnerStateEnumSerializer
    implements PrimitiveSerializer<OpsSystemHealthGroupsInnerStateEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'disabled': 'disabled',
    'waiting': 'waiting',
    'running': 'running',
    'healthy': 'healthy',
    'overdue': 'overdue',
    'failed': 'failed',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'disabled': 'disabled',
    'waiting': 'waiting',
    'running': 'running',
    'healthy': 'healthy',
    'overdue': 'overdue',
    'failed': 'failed',
  };

  @override
  final Iterable<Type> types = const <Type>[
    OpsSystemHealthGroupsInnerStateEnum
  ];
  @override
  final String wireName = 'OpsSystemHealthGroupsInnerStateEnum';

  @override
  Object serialize(
          Serializers serializers, OpsSystemHealthGroupsInnerStateEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  OpsSystemHealthGroupsInnerStateEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      OpsSystemHealthGroupsInnerStateEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$OpsSystemHealthGroupsInner extends OpsSystemHealthGroupsInner {
  @override
  final OpsSystemHealthGroupsInnerNameEnum name;
  @override
  final OpsSystemHealthGroupsInnerStateEnum state;
  @override
  final DateTime? lastStartedAt;
  @override
  final DateTime? lastSucceededAt;
  @override
  final DateTime? lastFailedAt;
  @override
  final DateTime? nextWindowAt;

  factory _$OpsSystemHealthGroupsInner(
          [void Function(OpsSystemHealthGroupsInnerBuilder)? updates]) =>
      (OpsSystemHealthGroupsInnerBuilder()..update(updates))._build();

  _$OpsSystemHealthGroupsInner._(
      {required this.name,
      required this.state,
      this.lastStartedAt,
      this.lastSucceededAt,
      this.lastFailedAt,
      this.nextWindowAt})
      : super._();
  @override
  OpsSystemHealthGroupsInner rebuild(
          void Function(OpsSystemHealthGroupsInnerBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  OpsSystemHealthGroupsInnerBuilder toBuilder() =>
      OpsSystemHealthGroupsInnerBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is OpsSystemHealthGroupsInner &&
        name == other.name &&
        state == other.state &&
        lastStartedAt == other.lastStartedAt &&
        lastSucceededAt == other.lastSucceededAt &&
        lastFailedAt == other.lastFailedAt &&
        nextWindowAt == other.nextWindowAt;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, name.hashCode);
    _$hash = $jc(_$hash, state.hashCode);
    _$hash = $jc(_$hash, lastStartedAt.hashCode);
    _$hash = $jc(_$hash, lastSucceededAt.hashCode);
    _$hash = $jc(_$hash, lastFailedAt.hashCode);
    _$hash = $jc(_$hash, nextWindowAt.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'OpsSystemHealthGroupsInner')
          ..add('name', name)
          ..add('state', state)
          ..add('lastStartedAt', lastStartedAt)
          ..add('lastSucceededAt', lastSucceededAt)
          ..add('lastFailedAt', lastFailedAt)
          ..add('nextWindowAt', nextWindowAt))
        .toString();
  }
}

class OpsSystemHealthGroupsInnerBuilder
    implements
        Builder<OpsSystemHealthGroupsInner, OpsSystemHealthGroupsInnerBuilder> {
  _$OpsSystemHealthGroupsInner? _$v;

  OpsSystemHealthGroupsInnerNameEnum? _name;
  OpsSystemHealthGroupsInnerNameEnum? get name => _$this._name;
  set name(OpsSystemHealthGroupsInnerNameEnum? name) => _$this._name = name;

  OpsSystemHealthGroupsInnerStateEnum? _state;
  OpsSystemHealthGroupsInnerStateEnum? get state => _$this._state;
  set state(OpsSystemHealthGroupsInnerStateEnum? state) =>
      _$this._state = state;

  DateTime? _lastStartedAt;
  DateTime? get lastStartedAt => _$this._lastStartedAt;
  set lastStartedAt(DateTime? lastStartedAt) =>
      _$this._lastStartedAt = lastStartedAt;

  DateTime? _lastSucceededAt;
  DateTime? get lastSucceededAt => _$this._lastSucceededAt;
  set lastSucceededAt(DateTime? lastSucceededAt) =>
      _$this._lastSucceededAt = lastSucceededAt;

  DateTime? _lastFailedAt;
  DateTime? get lastFailedAt => _$this._lastFailedAt;
  set lastFailedAt(DateTime? lastFailedAt) =>
      _$this._lastFailedAt = lastFailedAt;

  DateTime? _nextWindowAt;
  DateTime? get nextWindowAt => _$this._nextWindowAt;
  set nextWindowAt(DateTime? nextWindowAt) =>
      _$this._nextWindowAt = nextWindowAt;

  OpsSystemHealthGroupsInnerBuilder() {
    OpsSystemHealthGroupsInner._defaults(this);
  }

  OpsSystemHealthGroupsInnerBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _name = $v.name;
      _state = $v.state;
      _lastStartedAt = $v.lastStartedAt;
      _lastSucceededAt = $v.lastSucceededAt;
      _lastFailedAt = $v.lastFailedAt;
      _nextWindowAt = $v.nextWindowAt;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(OpsSystemHealthGroupsInner other) {
    _$v = other as _$OpsSystemHealthGroupsInner;
  }

  @override
  void update(void Function(OpsSystemHealthGroupsInnerBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  OpsSystemHealthGroupsInner build() => _build();

  _$OpsSystemHealthGroupsInner _build() {
    final _$result = _$v ??
        _$OpsSystemHealthGroupsInner._(
          name: BuiltValueNullFieldError.checkNotNull(
              name, r'OpsSystemHealthGroupsInner', 'name'),
          state: BuiltValueNullFieldError.checkNotNull(
              state, r'OpsSystemHealthGroupsInner', 'state'),
          lastStartedAt: lastStartedAt,
          lastSucceededAt: lastSucceededAt,
          lastFailedAt: lastFailedAt,
          nextWindowAt: nextWindowAt,
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
