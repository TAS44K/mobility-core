// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'notification_unread_count_response.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$NotificationUnreadCountResponse
    extends NotificationUnreadCountResponse {
  @override
  final NotificationUnreadCount data;

  factory _$NotificationUnreadCountResponse(
          [void Function(NotificationUnreadCountResponseBuilder)? updates]) =>
      (NotificationUnreadCountResponseBuilder()..update(updates))._build();

  _$NotificationUnreadCountResponse._({required this.data}) : super._();
  @override
  NotificationUnreadCountResponse rebuild(
          void Function(NotificationUnreadCountResponseBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  NotificationUnreadCountResponseBuilder toBuilder() =>
      NotificationUnreadCountResponseBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is NotificationUnreadCountResponse && data == other.data;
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
    return (newBuiltValueToStringHelper(r'NotificationUnreadCountResponse')
          ..add('data', data))
        .toString();
  }
}

class NotificationUnreadCountResponseBuilder
    implements
        Builder<NotificationUnreadCountResponse,
            NotificationUnreadCountResponseBuilder> {
  _$NotificationUnreadCountResponse? _$v;

  NotificationUnreadCountBuilder? _data;
  NotificationUnreadCountBuilder get data =>
      _$this._data ??= NotificationUnreadCountBuilder();
  set data(NotificationUnreadCountBuilder? data) => _$this._data = data;

  NotificationUnreadCountResponseBuilder() {
    NotificationUnreadCountResponse._defaults(this);
  }

  NotificationUnreadCountResponseBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _data = $v.data.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(NotificationUnreadCountResponse other) {
    _$v = other as _$NotificationUnreadCountResponse;
  }

  @override
  void update(void Function(NotificationUnreadCountResponseBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  NotificationUnreadCountResponse build() => _build();

  _$NotificationUnreadCountResponse _build() {
    _$NotificationUnreadCountResponse _$result;
    try {
      _$result = _$v ??
          _$NotificationUnreadCountResponse._(
            data: data.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'data';
        data.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'NotificationUnreadCountResponse', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
