// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'route_interest_offer_input.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

class _$RouteInterestOfferInput extends RouteInterestOfferInput {
  @override
  final String routeId;
  @override
  final BuiltList<CommuteLeg> legs;
  @override
  final StandbyOfferInput offer;

  factory _$RouteInterestOfferInput(
          [void Function(RouteInterestOfferInputBuilder)? updates]) =>
      (RouteInterestOfferInputBuilder()..update(updates))._build();

  _$RouteInterestOfferInput._(
      {required this.routeId, required this.legs, required this.offer})
      : super._();
  @override
  RouteInterestOfferInput rebuild(
          void Function(RouteInterestOfferInputBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  RouteInterestOfferInputBuilder toBuilder() =>
      RouteInterestOfferInputBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is RouteInterestOfferInput &&
        routeId == other.routeId &&
        legs == other.legs &&
        offer == other.offer;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, routeId.hashCode);
    _$hash = $jc(_$hash, legs.hashCode);
    _$hash = $jc(_$hash, offer.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'RouteInterestOfferInput')
          ..add('routeId', routeId)
          ..add('legs', legs)
          ..add('offer', offer))
        .toString();
  }
}

class RouteInterestOfferInputBuilder
    implements
        Builder<RouteInterestOfferInput, RouteInterestOfferInputBuilder> {
  _$RouteInterestOfferInput? _$v;

  String? _routeId;
  String? get routeId => _$this._routeId;
  set routeId(String? routeId) => _$this._routeId = routeId;

  ListBuilder<CommuteLeg>? _legs;
  ListBuilder<CommuteLeg> get legs =>
      _$this._legs ??= ListBuilder<CommuteLeg>();
  set legs(ListBuilder<CommuteLeg>? legs) => _$this._legs = legs;

  StandbyOfferInputBuilder? _offer;
  StandbyOfferInputBuilder get offer =>
      _$this._offer ??= StandbyOfferInputBuilder();
  set offer(StandbyOfferInputBuilder? offer) => _$this._offer = offer;

  RouteInterestOfferInputBuilder() {
    RouteInterestOfferInput._defaults(this);
  }

  RouteInterestOfferInputBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _routeId = $v.routeId;
      _legs = $v.legs.toBuilder();
      _offer = $v.offer.toBuilder();
      _$v = null;
    }
    return this;
  }

  @override
  void replace(RouteInterestOfferInput other) {
    _$v = other as _$RouteInterestOfferInput;
  }

  @override
  void update(void Function(RouteInterestOfferInputBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  RouteInterestOfferInput build() => _build();

  _$RouteInterestOfferInput _build() {
    _$RouteInterestOfferInput _$result;
    try {
      _$result = _$v ??
          _$RouteInterestOfferInput._(
            routeId: BuiltValueNullFieldError.checkNotNull(
                routeId, r'RouteInterestOfferInput', 'routeId'),
            legs: legs.build(),
            offer: offer.build(),
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'legs';
        legs.build();
        _$failedField = 'offer';
        offer.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'RouteInterestOfferInput', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
