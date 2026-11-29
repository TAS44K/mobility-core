// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'trip_share_access_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$TripShareAccessResponse extends TripShareAccessResponse {
  @override
  final TripShareAccess data;

  factory _$TripShareAccessResponse(
          [void Function(TripShareAccessResponseBuilder)? updates]) =>
      (TripShareAccessResponseBuilder()..update(updates))._build();

  _$TripShareAccessResponse._({required this.data}) : super._();
  @override
  TripShareAccessResponse rebuild(
          void Function(TripShareAccessResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  TripShareAccessResponseBuilder toBuilder() =>
      TripShareAccessResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is TripShareAccessResponse && data == other.data;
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
    return (newBuiltValueToStringHelper(r'TripShareAccessResponse')
          ..add('data', data))
        .toString();
  }
}

class TripShareAccessResponseBuilder
    implements
        Builder<TripShareAccessResponse, TripShareAccessResponseBuilder> {
  _$TripShareAccessResponse? _$v;

  TripShareAccessBuilder? _data;
  TripShareAccessBuilder get data => _$this._data ??= TripShareAccessBuilder();
  set data(TripShareAccessBuilder? data) => _$this._data = data;

  TripShareAccessResponseBuilder() {
    TripShareAccessResponse._defaults(this);
  }

  TripShareAccessResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(TripShareAccessResponse other) {
    _$v = other as _$TripShareAccessResponse;
  }

  @override
  void update(void Function(TripShareAccessResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  TripShareAccessResponse build() => _build();

  _$TripShareAccessResponse _build() {
    _$TripShareAccessResponse _$result;
    try {
      _$result = _$v ??
          _$TripShareAccessResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'TripShareAccessResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
