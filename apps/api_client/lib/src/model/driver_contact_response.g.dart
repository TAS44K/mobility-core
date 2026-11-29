// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'driver_contact_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$DriverContactResponse extends DriverContactResponse {
  @override
  final DriverContact data;

  factory _$DriverContactResponse(
          [void Function(DriverContactResponseBuilder)? updates]) =>
      (DriverContactResponseBuilder()..update(updates))._build();

  _$DriverContactResponse._({required this.data}) : super._();
  @override
  DriverContactResponse rebuild(
          void Function(DriverContactResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  DriverContactResponseBuilder toBuilder() =>
      DriverContactResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is DriverContactResponse && data == other.data;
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
    return (newBuiltValueToStringHelper(r'DriverContactResponse')
          ..add('data', data))
        .toString();
  }
}

class DriverContactResponseBuilder
    implements Builder<DriverContactResponse, DriverContactResponseBuilder> {
  _$DriverContactResponse? _$v;

  DriverContactBuilder? _data;
  DriverContactBuilder get data => _$this._data ??= DriverContactBuilder();
  set data(DriverContactBuilder? data) => _$this._data = data;

  DriverContactResponseBuilder() {
    DriverContactResponse._defaults(this);
  }

  DriverContactResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(DriverContactResponse other) {
    _$v = other as _$DriverContactResponse;
  }

  @override
  void update(void Function(DriverContactResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  DriverContactResponse build() => _build();

  _$DriverContactResponse _build() {
    _$DriverContactResponse _$result;
    try {
      _$result = _$v ??
          _$DriverContactResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'DriverContactResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
