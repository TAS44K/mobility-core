// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'optional_trip_share_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$OptionalTripShareResponse extends OptionalTripShareResponse {
  @override
  final OptionalTripShare data;

  factory _$OptionalTripShareResponse(
          [void Function(OptionalTripShareResponseBuilder)? updates]) =>
      (OptionalTripShareResponseBuilder()..update(updates))._build();

  _$OptionalTripShareResponse._({required this.data}) : super._();
  @override
  OptionalTripShareResponse rebuild(
          void Function(OptionalTripShareResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  OptionalTripShareResponseBuilder toBuilder() =>
      OptionalTripShareResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is OptionalTripShareResponse && data == other.data;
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
    return (newBuiltValueToStringHelper(r'OptionalTripShareResponse')
          ..add('data', data))
        .toString();
  }
}

class OptionalTripShareResponseBuilder
    implements
        Builder<OptionalTripShareResponse, OptionalTripShareResponseBuilder> {
  _$OptionalTripShareResponse? _$v;

  OptionalTripShareBuilder? _data;
  OptionalTripShareBuilder get data =>
      _$this._data ??= OptionalTripShareBuilder();
  set data(OptionalTripShareBuilder? data) => _$this._data = data;

  OptionalTripShareResponseBuilder() {
    OptionalTripShareResponse._defaults(this);
  }

  OptionalTripShareResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(OptionalTripShareResponse other) {
    _$v = other as _$OptionalTripShareResponse;
  }

  @override
  void update(void Function(OptionalTripShareResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  OptionalTripShareResponse build() => _build();

  _$OptionalTripShareResponse _build() {
    _$OptionalTripShareResponse _$result;
    try {
      _$result = _$v ??
          _$OptionalTripShareResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'OptionalTripShareResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
