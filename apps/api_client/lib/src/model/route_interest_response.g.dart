// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'route_interest_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$RouteInterestResponse extends RouteInterestResponse {
  @override
  final RouteInterest data;

  factory _$RouteInterestResponse(
          [void Function(RouteInterestResponseBuilder)? updates]) =>
      (RouteInterestResponseBuilder()..update(updates))._build();

  _$RouteInterestResponse._({required this.data}) : super._();
  @override
  RouteInterestResponse rebuild(
          void Function(RouteInterestResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  RouteInterestResponseBuilder toBuilder() =>
      RouteInterestResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is RouteInterestResponse && data == other.data;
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
    return (newBuiltValueToStringHelper(r'RouteInterestResponse')
          ..add('data', data))
        .toString();
  }
}

class RouteInterestResponseBuilder
    implements Builder<RouteInterestResponse, RouteInterestResponseBuilder> {
  _$RouteInterestResponse? _$v;

  RouteInterestBuilder? _data;
  RouteInterestBuilder get data => _$this._data ??= RouteInterestBuilder();
  set data(RouteInterestBuilder? data) => _$this._data = data;

  RouteInterestResponseBuilder() {
    RouteInterestResponse._defaults(this);
  }

  RouteInterestResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(RouteInterestResponse other) {
    _$v = other as _$RouteInterestResponse;
  }

  @override
  void update(void Function(RouteInterestResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  RouteInterestResponse build() => _build();

  _$RouteInterestResponse _build() {
    _$RouteInterestResponse _$result;
    try {
      _$result = _$v ??
          _$RouteInterestResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'RouteInterestResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
