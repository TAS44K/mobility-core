// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'optional_trip_share.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$OptionalTripShare extends OptionalTripShare {
  @override
  final OptionalTripShareShare? share;

  factory _$OptionalTripShare(
          [void Function(OptionalTripShareBuilder)? updates]) =>
      (OptionalTripShareBuilder()..update(updates))._build();

  _$OptionalTripShare._({this.share}) : super._();
  @override
  OptionalTripShare rebuild(void Function(OptionalTripShareBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  OptionalTripShareBuilder toBuilder() =>
      OptionalTripShareBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is OptionalTripShare && share == other.share;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, share.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'OptionalTripShare')
          ..add('share', share))
        .toString();
  }
}

class OptionalTripShareBuilder
    implements Builder<OptionalTripShare, OptionalTripShareBuilder> {
  _$OptionalTripShare? _$v;

  OptionalTripShareShareBuilder? _share;
  OptionalTripShareShareBuilder get share =>
      _$this._share ??= OptionalTripShareShareBuilder();
  set share(OptionalTripShareShareBuilder? share) => _$this._share = share;

  OptionalTripShareBuilder() {
    OptionalTripShare._defaults(this);
  }

  OptionalTripShareBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _share = $v.share?.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(OptionalTripShare other) {
    _$v = other as _$OptionalTripShare;
  }

  @override
  void update(void Function(OptionalTripShareBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  OptionalTripShare build() => _build();

  _$OptionalTripShare _build() {
    _$OptionalTripShare _$result;
    try {
      _$result = _$v ??
          _$OptionalTripShare._(
            share: _share?.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'share';
        _share?.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'OptionalTripShare', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
