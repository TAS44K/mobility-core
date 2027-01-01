// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'phone_password_reset.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$PhonePasswordReset extends PhonePasswordReset {
  @override
  final String challengeId;
  @override
  final String code;
  @override
  final String password;

  factory _$PhonePasswordReset(
          [void Function(PhonePasswordResetBuilder)? updates]) =>
      (PhonePasswordResetBuilder()..update(updates))._build();

  _$PhonePasswordReset._(
      {required this.challengeId, required this.code, required this.password})
      : super._();
  @override
  PhonePasswordReset rebuild(
          void Function(PhonePasswordResetBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  PhonePasswordResetBuilder toBuilder() =>
      PhonePasswordResetBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is PhonePasswordReset &&
        challengeId == other.challengeId &&
        code == other.code &&
        password == other.password;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, challengeId.hashCode);
    _$hash = $jc(_$hash, code.hashCode);
    _$hash = $jc(_$hash, password.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'PhonePasswordReset')
          ..add('challengeId', challengeId)
          ..add('code', code)
          ..add('password', password))
        .toString();
  }
}

class PhonePasswordResetBuilder
    implements Builder<PhonePasswordReset, PhonePasswordResetBuilder> {
  _$PhonePasswordReset? _$v;

  String? _challengeId;
  String? get challengeId => _$this._challengeId;
  set challengeId(String? challengeId) => _$this._challengeId = challengeId;

  String? _code;
  String? get code => _$this._code;
  set code(String? code) => _$this._code = code;

  String? _password;
  String? get password => _$this._password;
  set password(String? password) => _$this._password = password;

  PhonePasswordResetBuilder() {
    PhonePasswordReset._defaults(this);
  }

  PhonePasswordResetBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _challengeId = $v.challengeId;
      _code = $v.code;
      _password = $v.password;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(PhonePasswordReset other) {
    _$v = other as _$PhonePasswordReset;
  }

  @override
  void update(void Function(PhonePasswordResetBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  PhonePasswordReset build() => _build();

  _$PhonePasswordReset _build() {
    final _$result = _$v ??
        _$PhonePasswordReset._(
          challengeId: BuiltValueNullFieldError.checkNotNull(
              challengeId, r'PhonePasswordReset', 'challengeId'),
          code: BuiltValueNullFieldError.checkNotNull(
              code, r'PhonePasswordReset', 'code'),
          password: BuiltValueNullFieldError.checkNotNull(
              password, r'PhonePasswordReset', 'password'),
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
