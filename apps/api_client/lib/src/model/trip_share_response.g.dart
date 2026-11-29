// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'trip_share_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$TripShareResponse extends TripShareResponse {
  @override
  final TripShare data;

  factory _$TripShareResponse(
          [void Function(TripShareResponseBuilder)? updates]) =>
      (TripShareResponseBuilder()..update(updates))._build();

  _$TripShareResponse._({required this.data}) : super._();
  @override
  TripShareResponse rebuild(void Function(TripShareResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  TripShareResponseBuilder toBuilder() =>
      TripShareResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is TripShareResponse && data == other.data;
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
    return (newBuiltValueToStringHelper(r'TripShareResponse')
          ..add('data', data))
        .toString();
  }
}

class TripShareResponseBuilder
    implements Builder<TripShareResponse, TripShareResponseBuilder> {
  _$TripShareResponse? _$v;

  TripShareBuilder? _data;
  TripShareBuilder get data => _$this._data ??= TripShareBuilder();
  set data(TripShareBuilder? data) => _$this._data = data;

  TripShareResponseBuilder() {
    TripShareResponse._defaults(this);
  }

  TripShareResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(TripShareResponse other) {
    _$v = other as _$TripShareResponse;
  }

  @override
  void update(void Function(TripShareResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  TripShareResponse build() => _build();

  _$TripShareResponse _build() {
    _$TripShareResponse _$result;
    try {
      _$result = _$v ??
          _$TripShareResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'TripShareResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
