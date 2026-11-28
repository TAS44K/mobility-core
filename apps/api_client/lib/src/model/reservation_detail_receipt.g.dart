// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'reservation_detail_receipt.dart';

// **************************************************************************
// BuiltValueGenerator
// **************************************************************************

const ReservationDetailReceiptPlanEnum
    _$reservationDetailReceiptPlanEnum_weekly =
    const ReservationDetailReceiptPlanEnum._('weekly');
const ReservationDetailReceiptPlanEnum
    _$reservationDetailReceiptPlanEnum_biweekly =
    const ReservationDetailReceiptPlanEnum._('biweekly');
const ReservationDetailReceiptPlanEnum
    _$reservationDetailReceiptPlanEnum_monthly =
    const ReservationDetailReceiptPlanEnum._('monthly');
const ReservationDetailReceiptPlanEnum
    _$reservationDetailReceiptPlanEnum_annual =
    const ReservationDetailReceiptPlanEnum._('annual');

ReservationDetailReceiptPlanEnum _$reservationDetailReceiptPlanEnumValueOf(
    String name) {
  switch (name) {
    case 'weekly':
      return _$reservationDetailReceiptPlanEnum_weekly;
    case 'biweekly':
      return _$reservationDetailReceiptPlanEnum_biweekly;
    case 'monthly':
      return _$reservationDetailReceiptPlanEnum_monthly;
    case 'annual':
      return _$reservationDetailReceiptPlanEnum_annual;
    default:
      throw ArgumentError(name);
  }
}

final BuiltSet<ReservationDetailReceiptPlanEnum>
    _$reservationDetailReceiptPlanEnumValues = BuiltSet<
        ReservationDetailReceiptPlanEnum>(const <ReservationDetailReceiptPlanEnum>[
  _$reservationDetailReceiptPlanEnum_weekly,
  _$reservationDetailReceiptPlanEnum_biweekly,
  _$reservationDetailReceiptPlanEnum_monthly,
  _$reservationDetailReceiptPlanEnum_annual,
]);

Serializer<ReservationDetailReceiptPlanEnum>
    _$reservationDetailReceiptPlanEnumSerializer =
    _$ReservationDetailReceiptPlanEnumSerializer();

class _$ReservationDetailReceiptPlanEnumSerializer
    implements PrimitiveSerializer<ReservationDetailReceiptPlanEnum> {
  static const Map<String, Object> _toWire = const <String, Object>{
    'weekly': 'weekly',
    'biweekly': 'biweekly',
    'monthly': 'monthly',
    'annual': 'annual',
  };
  static const Map<Object, String> _fromWire = const <Object, String>{
    'weekly': 'weekly',
    'biweekly': 'biweekly',
    'monthly': 'monthly',
    'annual': 'annual',
  };

  @override
  final Iterable<Type> types = const <Type>[ReservationDetailReceiptPlanEnum];
  @override
  final String wireName = 'ReservationDetailReceiptPlanEnum';

  @override
  Object serialize(
          Serializers serializers, ReservationDetailReceiptPlanEnum object,
          {FullType specifiedType = FullType.unspecified}) =>
      _toWire[object.name] ?? object.name;

  @override
  ReservationDetailReceiptPlanEnum deserialize(
          Serializers serializers, Object serialized,
          {FullType specifiedType = FullType.unspecified}) =>
      ReservationDetailReceiptPlanEnum.valueOf(
          _fromWire[serialized] ?? (serialized is String ? serialized : ''));
}

class _$ReservationDetailReceipt extends ReservationDetailReceipt {
  @override
  final String reference;
  @override
  final ReservationDetailReceiptPlanEnum plan;
  @override
  final DateTime rideDeductedAt;
  @override
  final DateTime tripCompletedAt;
  @override
  final int ridesUsed;
  @override
  final int ridesRemainingAfter;

  factory _$ReservationDetailReceipt(
          [void Function(ReservationDetailReceiptBuilder)? updates]) =>
      (ReservationDetailReceiptBuilder()..update(updates))._build();

  _$ReservationDetailReceipt._(
      {required this.reference,
      required this.plan,
      required this.rideDeductedAt,
      required this.tripCompletedAt,
      required this.ridesUsed,
      required this.ridesRemainingAfter})
      : super._();
  @override
  ReservationDetailReceipt rebuild(
          void Function(ReservationDetailReceiptBuilder) updates) =>
      (toBuilder()..update(updates)).build();

  @override
  ReservationDetailReceiptBuilder toBuilder() =>
      ReservationDetailReceiptBuilder()..replace(this);

  @override
  bool operator ==(Object other) {
    if (identical(other, this)) return true;
    return other is ReservationDetailReceipt &&
        reference == other.reference &&
        plan == other.plan &&
        rideDeductedAt == other.rideDeductedAt &&
        tripCompletedAt == other.tripCompletedAt &&
        ridesUsed == other.ridesUsed &&
        ridesRemainingAfter == other.ridesRemainingAfter;
  }

  @override
  int get hashCode {
    var _$hash = 0;
    _$hash = $jc(_$hash, reference.hashCode);
    _$hash = $jc(_$hash, plan.hashCode);
    _$hash = $jc(_$hash, rideDeductedAt.hashCode);
    _$hash = $jc(_$hash, tripCompletedAt.hashCode);
    _$hash = $jc(_$hash, ridesUsed.hashCode);
    _$hash = $jc(_$hash, ridesRemainingAfter.hashCode);
    _$hash = $jf(_$hash);
    return _$hash;
  }

  @override
  String toString() {
    return (newBuiltValueToStringHelper(r'ReservationDetailReceipt')
          ..add('reference', reference)
          ..add('plan', plan)
          ..add('rideDeductedAt', rideDeductedAt)
          ..add('tripCompletedAt', tripCompletedAt)
          ..add('ridesUsed', ridesUsed)
          ..add('ridesRemainingAfter', ridesRemainingAfter))
        .toString();
  }
}

class ReservationDetailReceiptBuilder
    implements
        Builder<ReservationDetailReceipt, ReservationDetailReceiptBuilder> {
  _$ReservationDetailReceipt? _$v;

  String? _reference;
  String? get reference => _$this._reference;
  set reference(String? reference) => _$this._reference = reference;

  ReservationDetailReceiptPlanEnum? _plan;
  ReservationDetailReceiptPlanEnum? get plan => _$this._plan;
  set plan(ReservationDetailReceiptPlanEnum? plan) => _$this._plan = plan;

  DateTime? _rideDeductedAt;
  DateTime? get rideDeductedAt => _$this._rideDeductedAt;
  set rideDeductedAt(DateTime? rideDeductedAt) =>
      _$this._rideDeductedAt = rideDeductedAt;

  DateTime? _tripCompletedAt;
  DateTime? get tripCompletedAt => _$this._tripCompletedAt;
  set tripCompletedAt(DateTime? tripCompletedAt) =>
      _$this._tripCompletedAt = tripCompletedAt;

  int? _ridesUsed;
  int? get ridesUsed => _$this._ridesUsed;
  set ridesUsed(int? ridesUsed) => _$this._ridesUsed = ridesUsed;

  int? _ridesRemainingAfter;
  int? get ridesRemainingAfter => _$this._ridesRemainingAfter;
  set ridesRemainingAfter(int? ridesRemainingAfter) =>
      _$this._ridesRemainingAfter = ridesRemainingAfter;

  ReservationDetailReceiptBuilder() {
    ReservationDetailReceipt._defaults(this);
  }

  ReservationDetailReceiptBuilder get _$this {
    final $v = _$v;
    if ($v != null) {
      _reference = $v.reference;
      _plan = $v.plan;
      _rideDeductedAt = $v.rideDeductedAt;
      _tripCompletedAt = $v.tripCompletedAt;
      _ridesUsed = $v.ridesUsed;
      _ridesRemainingAfter = $v.ridesRemainingAfter;
      _$v = null;
    }
    return this;
  }

  @override
  void replace(ReservationDetailReceipt other) {
    _$v = other as _$ReservationDetailReceipt;
  }

  @override
  void update(void Function(ReservationDetailReceiptBuilder)? updates) {
    if (updates != null) updates(this);
  }

  @override
  ReservationDetailReceipt build() => _build();

  _$ReservationDetailReceipt _build() {
    final _$result = _$v ??
        _$ReservationDetailReceipt._(
          reference: BuiltValueNullFieldError.checkNotNull(
              reference, r'ReservationDetailReceipt', 'reference'),
          plan: BuiltValueNullFieldError.checkNotNull(
              plan, r'ReservationDetailReceipt', 'plan'),
          rideDeductedAt: BuiltValueNullFieldError.checkNotNull(
              rideDeductedAt, r'ReservationDetailReceipt', 'rideDeductedAt'),
          tripCompletedAt: BuiltValueNullFieldError.checkNotNull(
              tripCompletedAt, r'ReservationDetailReceipt', 'tripCompletedAt'),
          ridesUsed: BuiltValueNullFieldError.checkNotNull(
              ridesUsed, r'ReservationDetailReceipt', 'ridesUsed'),
          ridesRemainingAfter: BuiltValueNullFieldError.checkNotNull(
              ridesRemainingAfter,
              r'ReservationDetailReceipt',
              'ridesRemainingAfter'),
        );
    replace(_$result);
    return _$result;
  }
}

// ignore_for_file: deprecated_member_use_from_same_package,type=lint
