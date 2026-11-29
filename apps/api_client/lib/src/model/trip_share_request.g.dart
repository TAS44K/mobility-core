// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'trip_share_request.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$TripShareRequest extends TripShareRequest {
  @override
  final String token;

  factory _$TripShareRequest(
          [void Function(TripShareRequestBuilder)? updates]) =>
      (TripShareRequestBuilder()..update(updates))._build();

  _$TripShareRequest._({required this.token}) : super._();
  @override
  TripShareRequest rebuild(void Function(TripShareRequestBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  TripShareRequestBuilder toBuilder() =>
      TripShareRequestBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is TripShareRequest && token == other.token;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, token.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'TripShareRequest')
          ..add('token', token))
        .toString();
  }
}

class TripShareRequestBuilder
    implements Builder<TripShareRequest, TripShareRequestBuilder> {
  _$TripShareRequest? _$v;

  String? _token;
  String? get token => _$this._token;
  set token(String? token) => _$this._token = token;

  TripShareRequestBuilder() {
    TripShareRequest._defaults(this);
  }

  TripShareRequestBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _token = $v.token;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(TripShareRequest other) {
    _$v = other as _$TripShareRequest;
  }

  @override
  void update(void Function(TripShareRequestBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  TripShareRequest build() => _build();

  _$TripShareRequest _build() {
    final _$result = _$v ??
        _$TripShareRequest._(
          token: BuiltValueNullFieldError.checkNotNull(
              token, r'TripShareRequest', 'token'),
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
