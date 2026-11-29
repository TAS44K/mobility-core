// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'shared_trip_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$SharedTripResponse extends SharedTripResponse {
  @override
  final SharedTrip data;

  factory _$SharedTripResponse(
          [void Function(SharedTripResponseBuilder)? updates]) =>
      (SharedTripResponseBuilder()..update(updates))._build();

  _$SharedTripResponse._({required this.data}) : super._();
  @override
  SharedTripResponse rebuild(
          void Function(SharedTripResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  SharedTripResponseBuilder toBuilder() =>
      SharedTripResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is SharedTripResponse && data == other.data;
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
    return (newBuiltValueToStringHelper(r'SharedTripResponse')
          ..add('data', data))
        .toString();
  }
}

class SharedTripResponseBuilder
    implements Builder<SharedTripResponse, SharedTripResponseBuilder> {
  _$SharedTripResponse? _$v;

  SharedTripBuilder? _data;
  SharedTripBuilder get data => _$this._data ??= SharedTripBuilder();
  set data(SharedTripBuilder? data) => _$this._data = data;

  SharedTripResponseBuilder() {
    SharedTripResponse._defaults(this);
  }

  SharedTripResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(SharedTripResponse other) {
    _$v = other as _$SharedTripResponse;
  }

  @override
  void update(void Function(SharedTripResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  SharedTripResponse build() => _build();

  _$SharedTripResponse _build() {
    _$SharedTripResponse _$result;
    try {
      _$result = _$v ??
          _$SharedTripResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'SharedTripResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
