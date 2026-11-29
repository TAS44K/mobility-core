// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'trip_share_decision.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const TripShareDecisionDecisionEnum _$tripShareDecisionDecisionEnum_approve =
    const TripShareDecisionDecisionEnum._('approve');
const TripShareDecisionDecisionEnum _$tripShareDecisionDecisionEnum_decline =
    const TripShareDecisionDecisionEnum._('decline');
const TripShareDecisionDecisionEnum _$tripShareDecisionDecisionEnum_revoke =
    const TripShareDecisionDecisionEnum._('revoke');

TripShareDecisionDecisionEnum _$tripShareDecisionDecisionEnumValueOf(
    String name) {
  switch (name) {
    case 'approve':
      return _$tripShareDecisionDecisionEnum_approve;
    case 'decline':
      return _$tripShareDecisionDecisionEnum_decline;
    case 'revoke':
      return _$tripShareDecisionDecisionEnum_revoke;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<TripShareDecisionDecisionEnum>
    _$tripShareDecisionDecisionEnumValues = BuiltSet<
        TripShareDecisionDecisionEnum>(const <TripShareDecisionDecisionEnum>[
  _$tripShareDecisionDecisionEnum_approve,
  _$tripShareDecisionDecisionEnum_decline,
  _$tripShareDecisionDecisionEnum_revoke,
]);

Serializer<TripShareDecisionDecisionEnum>
    _$tripShareDecisionDecisionEnumSerializer =
    _$TripShareDecisionDecisionEnumSerializer();

class _$TripShareDecisionDecisionEnumSerializer
    implements PrimitiveSerializer<TripShareDecisionDecisionEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'approve': 'approve',
    'decline': 'decline',
    'revoke': 'revoke',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'approve': 'approve',
    'decline': 'decline',
    'revoke': 'revoke',
  };

  @override
  final Iterable<Type> types = const <Type>[TripShareDecisionDecisionEnum];
  @override
  final String wireName = 'TripShareDecisionDecisionEnum';

  @override
  Object serialize(
          Serializers serializers, TripShareDecisionDecisionEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  TripShareDecisionDecisionEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      TripShareDecisionDecisionEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$TripShareDecision extends TripShareDecision {
  @override
  final TripShareDecisionDecisionEnum decision;

  factory _$TripShareDecision(
          [void Function(TripShareDecisionBuilder)? updates]) =>
      (TripShareDecisionBuilder()..update(updates))._build();

  _$TripShareDecision._({required this.decision}) : super._();
  @override
  TripShareDecision rebuild(void Function(TripShareDecisionBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  TripShareDecisionBuilder toBuilder() =>
      TripShareDecisionBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is TripShareDecision && decision == other.decision;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, decision.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'TripShareDecision')
          ..add('decision', decision))
        .toString();
  }
}

class TripShareDecisionBuilder
    implements Builder<TripShareDecision, TripShareDecisionBuilder> {
  _$TripShareDecision? _$v;

  TripShareDecisionDecisionEnum? _decision;
  TripShareDecisionDecisionEnum? get decision => _$this._decision;
  set decision(TripShareDecisionDecisionEnum? decision) =>
      _$this._decision = decision;

  TripShareDecisionBuilder() {
    TripShareDecision._defaults(this);
  }

  TripShareDecisionBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _decision = $v.decision;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(TripShareDecision other) {
    _$v = other as _$TripShareDecision;
  }

  @override
  void update(void Function(TripShareDecisionBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  TripShareDecision build() => _build();

  _$TripShareDecision _build() {
    final _$result = _$v ??
        _$TripShareDecision._(
          decision: BuiltValueNullFieldError.checkNotNull(
              decision, r'TripShareDecision', 'decision'),
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
