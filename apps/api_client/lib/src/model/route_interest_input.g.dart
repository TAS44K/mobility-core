// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'route_interest_input.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const RouteInterestInputPlanEnum _$routeInterestInputPlanEnum_weekly =
    const RouteInterestInputPlanEnum._('weekly');
const RouteInterestInputPlanEnum _$routeInterestInputPlanEnum_biweekly =
    const RouteInterestInputPlanEnum._('biweekly');
const RouteInterestInputPlanEnum _$routeInterestInputPlanEnum_monthly =
    const RouteInterestInputPlanEnum._('monthly');

RouteInterestInputPlanEnum _$routeInterestInputPlanEnumValueOf(String name) {
  switch (name) {
    case 'weekly':
      return _$routeInterestInputPlanEnum_weekly;
    case 'biweekly':
      return _$routeInterestInputPlanEnum_biweekly;
    case 'monthly':
      return _$routeInterestInputPlanEnum_monthly;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<RouteInterestInputPlanEnum> _$routeInterestInputPlanEnumValues =
    BuiltSet<RouteInterestInputPlanEnum>(const <RouteInterestInputPlanEnum>[
  _$routeInterestInputPlanEnum_weekly,
  _$routeInterestInputPlanEnum_biweekly,
  _$routeInterestInputPlanEnum_monthly,
]);

Serializer<RouteInterestInputPlanEnum> _$routeInterestInputPlanEnumSerializer =
    _$RouteInterestInputPlanEnumSerializer();

class _$RouteInterestInputPlanEnumSerializer
    implements PrimitiveSerializer<RouteInterestInputPlanEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'weekly': 'weekly',
    'biweekly': 'biweekly',
    'monthly': 'monthly',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'weekly': 'weekly',
    'biweekly': 'biweekly',
    'monthly': 'monthly',
  };

  @override
  final Iterable<Type> types = const <Type>[RouteInterestInputPlanEnum];
  @override
  final String wireName = 'RouteInterestInputPlanEnum';

  @override
  Object serialize(Serializers serializers, RouteInterestInputPlanEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  RouteInterestInputPlanEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      RouteInterestInputPlanEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$RouteInterestInput extends RouteInterestInput {
  @override
  final String origin;
  @override
  final String destination;
  @override
  final String outboundTime;
  @override
  final String returnTime;
  @override
  final BuiltList<int> travelDays;
  @override
  final RouteInterestInputPlanEnum plan;
  @override
  final String? notes;

  factory _$RouteInterestInput(
          [void Function(RouteInterestInputBuilder)? updates]) =>
      (RouteInterestInputBuilder()..update(updates))._build();

  _$RouteInterestInput._(
      {required this.origin,
      required this.destination,
      required this.outboundTime,
      required this.returnTime,
      required this.travelDays,
      required this.plan,
      this.notes})
      : super._();
  @override
  RouteInterestInput rebuild(
          void Function(RouteInterestInputBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  RouteInterestInputBuilder toBuilder() =>
      RouteInterestInputBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is RouteInterestInput &&
        origin == other.origin &&
        destination == other.destination &&
        outboundTime == other.outboundTime &&
        returnTime == other.returnTime &&
        travelDays == other.travelDays &&
        plan == other.plan &&
        notes == other.notes;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, origin.hashCode);
    _$hash = $jc(_$hash, destination.hashCode);
    _$hash = $jc(_$hash, outboundTime.hashCode);
    _$hash = $jc(_$hash, returnTime.hashCode);
    _$hash = $jc(_$hash, travelDays.hashCode);
    _$hash = $jc(_$hash, plan.hashCode);
    _$hash = $jc(_$hash, notes.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'RouteInterestInput')
          ..add('origin', origin)
          ..add('destination', destination)
          ..add('outboundTime', outboundTime)
          ..add('returnTime', returnTime)
          ..add('travelDays', travelDays)
          ..add('plan', plan)
          ..add('notes', notes))
        .toString();
  }
}

class RouteInterestInputBuilder
    implements Builder<RouteInterestInput, RouteInterestInputBuilder> {
  _$RouteInterestInput? _$v;

  String? _origin;
  String? get origin => _$this._origin;
  set origin(String? origin) => _$this._origin = origin;

  String? _destination;
  String? get destination => _$this._destination;
  set destination(String? destination) => _$this._destination = destination;

  String? _outboundTime;
  String? get outboundTime => _$this._outboundTime;
  set outboundTime(String? outboundTime) => _$this._outboundTime = outboundTime;

  String? _returnTime;
  String? get returnTime => _$this._returnTime;
  set returnTime(String? returnTime) => _$this._returnTime = returnTime;

  ListBuilder<int>? _travelDays;
  ListBuilder<int> get travelDays => _$this._travelDays ??= ListBuilder<int>();
  set travelDays(ListBuilder<int>? travelDays) =>
      _$this._travelDays = travelDays;

  RouteInterestInputPlanEnum? _plan;
  RouteInterestInputPlanEnum? get plan => _$this._plan;
  set plan(RouteInterestInputPlanEnum? plan) => _$this._plan = plan;

  String? _notes;
  String? get notes => _$this._notes;
  set notes(String? notes) => _$this._notes = notes;

  RouteInterestInputBuilder() {
    RouteInterestInput._defaults(this);
  }

  RouteInterestInputBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _origin = $v.origin;
      _destination = $v.destination;
      _outboundTime = $v.outboundTime;
      _returnTime = $v.returnTime;
      _travelDays = $v.travelDays.toBuilder();
      _plan = $v.plan;
      _notes = $v.notes;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(RouteInterestInput other) {
    _$v = other as _$RouteInterestInput;
  }

  @override
  void update(void Function(RouteInterestInputBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  RouteInterestInput build() => _build();

  _$RouteInterestInput _build() {
    _$RouteInterestInput _$result;
    try {
      _$result = _$v ??
          _$RouteInterestInput._(
            origin: BuiltValueNullFieldError.checkNotNull(
                origin, r'RouteInterestInput', 'origin'),
            destination: BuiltValueNullFieldError.checkNotNull(
                destination, r'RouteInterestInput', 'destination'),
            outboundTime: BuiltValueNullFieldError.checkNotNull(
                outboundTime, r'RouteInterestInput', 'outboundTime'),
            returnTime: BuiltValueNullFieldError.checkNotNull(
                returnTime, r'RouteInterestInput', 'returnTime'),
            travelDays: travelDays.build(),
            plan: BuiltValueNullFieldError.checkNotNull(
                plan, r'RouteInterestInput', 'plan'),
            notes: notes,
          );
    } catch (_) {
      late String _$failedField;
      try {
        _$failedField = 'travelDays';
        travelDays.build();
      } catch (e) {
        throw BuiltValueNestedFieldError(
            r'RouteInterestInput', _$failedField, e.toString());
      }
      rethrow;
    }
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
