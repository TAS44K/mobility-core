// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'ops_system_health.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$OpsSystemHealth extends OpsSystemHealth {
  @override
  final DateTime generatedAt;
  @override
  final bool schedulerEnabled;
  @override
  final BuiltList<OpsSystemHealthGroupsInner> groups;
  @override
  final BuiltList<OpsSystemHealthQueuesInner> queues;

  factory _$OpsSystemHealth([void Function(OpsSystemHealthBuilder)? updates]) =>
      (OpsSystemHealthBuilder()..update(updates))._build();

  _$OpsSystemHealth._(
      {required this.generatedAt,
      required this.schedulerEnabled,
      required this.groups,
      required this.queues})
      : super._();
  @override
  OpsSystemHealth rebuild(void Function(OpsSystemHealthBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  OpsSystemHealthBuilder toBuilder() => OpsSystemHealthBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is OpsSystemHealth &&
        generatedAt == other.generatedAt &&
        schedulerEnabled == other.schedulerEnabled &&
        groups == other.groups &&
        queues == other.queues;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, generatedAt.hashCode);
    _$hash = $jc(_$hash, schedulerEnabled.hashCode);
    _$hash = $jc(_$hash, groups.hashCode);
    _$hash = $jc(_$hash, queues.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'OpsSystemHealth')
          ..add('generatedAt', generatedAt)
          ..add('schedulerEnabled', schedulerEnabled)
          ..add('groups', groups)
          ..add('queues', queues))
        .toString();
  }
}

class OpsSystemHealthBuilder
    implements Builder<OpsSystemHealth, OpsSystemHealthBuilder> {
  _$OpsSystemHealth? _$v;

  DateTime? _generatedAt;
  DateTime? get generatedAt => _$this._generatedAt;
  set generatedAt(DateTime? generatedAt) => _$this._generatedAt = generatedAt;

  bool? _schedulerEnabled;
  bool? get schedulerEnabled => _$this._schedulerEnabled;
  set schedulerEnabled(bool? schedulerEnabled) =>
      _$this._schedulerEnabled = schedulerEnabled;

  ListBuilder<OpsSystemHealthGroupsInner>? _groups;
  ListBuilder<OpsSystemHealthGroupsInner> get groups =>
      _$this._groups ??= ListBuilder<OpsSystemHealthGroupsInner>();
  set groups(ListBuilder<OpsSystemHealthGroupsInner>? groups) =>
      _$this._groups = groups;

  ListBuilder<OpsSystemHealthQueuesInner>? _queues;
  ListBuilder<OpsSystemHealthQueuesInner> get queues =>
      _$this._queues ??= ListBuilder<OpsSystemHealthQueuesInner>();
  set queues(ListBuilder<OpsSystemHealthQueuesInner>? queues) =>
      _$this._queues = queues;

  OpsSystemHealthBuilder() {
    OpsSystemHealth._defaults(this);
  }

  OpsSystemHealthBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _generatedAt = $v.generatedAt;
      _schedulerEnabled = $v.schedulerEnabled;
      _groups = $v.groups.toBuilder();
      _queues = $v.queues.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(OpsSystemHealth other) {
    _$v = other as _$OpsSystemHealth;
  }

  @override
  void update(void Function(OpsSystemHealthBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  OpsSystemHealth build() => _build();

  _$OpsSystemHealth _build() {
    _$OpsSystemHealth _$result;
    try {
      _$result = _$v ??
          _$OpsSystemHealth._(
            generatedAt: BuiltValueNullFieldError.checkNotNull(
                generatedAt, r'OpsSystemHealth', 'generatedAt'),
            schedulerEnabled: BuiltValueNullFieldError.checkNotNull(
                schedulerEnabled, r'OpsSystemHealth', 'schedulerEnabled'),
            groups: groups.build(),
            queues: queues.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'groups';
        groups.build();
        _$failedField = 'queues';
        queues.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'OpsSystemHealth', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
