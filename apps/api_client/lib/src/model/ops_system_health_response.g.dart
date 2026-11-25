// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'ops_system_health_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$OpsSystemHealthResponse extends OpsSystemHealthResponse {
  @override
  final OpsSystemHealth data;

  factory _$OpsSystemHealthResponse(
          [void Function(OpsSystemHealthResponseBuilder)? updates]) =>
      (OpsSystemHealthResponseBuilder()..update(updates))._build();

  _$OpsSystemHealthResponse._({required this.data}) : super._();
  @override
  OpsSystemHealthResponse rebuild(
          void Function(OpsSystemHealthResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  OpsSystemHealthResponseBuilder toBuilder() =>
      OpsSystemHealthResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is OpsSystemHealthResponse && data == other.data;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, data.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'OpsSystemHealthResponse')
          ..add('data', data))
        .toString();
  }
}

class OpsSystemHealthResponseBuilder
    implements
        Builder<OpsSystemHealthResponse, OpsSystemHealthResponseBuilder> {
  _$OpsSystemHealthResponse? _$v;

  OpsSystemHealthBuilder? _data;
  OpsSystemHealthBuilder get data => _$this._data ??= OpsSystemHealthBuilder();
  set data(OpsSystemHealthBuilder? data) => _$this._data = data;

  OpsSystemHealthResponseBuilder() {
    OpsSystemHealthResponse._defaults(this);
  }

  OpsSystemHealthResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(OpsSystemHealthResponse other) {
    _$v = other as _$OpsSystemHealthResponse;
  }

  @override
  void update(void Function(OpsSystemHealthResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  OpsSystemHealthResponse build() => _build();

  _$OpsSystemHealthResponse _build() {
    _$OpsSystemHealthResponse _$result;
    try {
      _$result = _$v ??
          _$OpsSystemHealthResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'OpsSystemHealthResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
