//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'reservation_detail_receipt.g.dart';

/// ReservationDetailReceipt
///
/// Properties:
/// * [reference]
/// * [plan]
/// * [boardingRecordedAt]
/// * [tripCompletedAt]
/// * [ridesUsed]
/// * [ridesRemainingAfter]
@BuiltValue()
abstract class ReservationDetailReceipt
    implements
        Built<ReservationDetailReceipt, ReservationDetailReceiptBuilder> {
  @BuiltValueField(wireName: r'reference')
  String get reference;

  @BuiltValueField(wireName: r'plan')
  ReservationDetailReceiptPlanEnum get plan;
  // enum planEnum {  weekly,  biweekly,  monthly,  annual,  };

  @BuiltValueField(wireName: r'boardingRecordedAt')
  DateTime get boardingRecordedAt;

  @BuiltValueField(wireName: r'tripCompletedAt')
  DateTime get tripCompletedAt;

  @BuiltValueField(wireName: r'ridesUsed')
  int get ridesUsed;

  @BuiltValueField(wireName: r'ridesRemainingAfter')
  int get ridesRemainingAfter;

  ReservationDetailReceipt._();

  factory ReservationDetailReceipt(
          [void updates(ReservationDetailReceiptBuilder b)]) =
      _$ReservationDetailReceipt;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(ReservationDetailReceiptBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<ReservationDetailReceipt> get serializer =>
      _$ReservationDetailReceiptSerializer();
}

class _$ReservationDetailReceiptSerializer
    implements PrimitiveSerializer<ReservationDetailReceipt> {
  @override
  final Iterable<Type> types = const [
    ReservationDetailReceipt,
    _$ReservationDetailReceipt
  ];

  @override
  final String wireName = r'ReservationDetailReceipt';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    ReservationDetailReceipt object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'reference';
    yield serializers.serialize(
      object.reference,
      specifiedType: const FullType(String),
    );
    yield r'plan';
    yield serializers.serialize(
      object.plan,
      specifiedType: const FullType(ReservationDetailReceiptPlanEnum),
    );
    yield r'boardingRecordedAt';
    yield serializers.serialize(
      object.boardingRecordedAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'tripCompletedAt';
    yield serializers.serialize(
      object.tripCompletedAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'ridesUsed';
    yield serializers.serialize(
      object.ridesUsed,
      specifiedType: const FullType(int),
    );
    yield r'ridesRemainingAfter';
    yield serializers.serialize(
      object.ridesRemainingAfter,
      specifiedType: const FullType(int),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    ReservationDetailReceipt object, {
    FullType specifiedType = FullType.unspecified,
  }) {
    return _serializeProperties(serializers, object,
            specifiedType: specifiedType)
        .toList();
  }

  void _deserializeProperties(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
    required List<Object?> serializedList,
    required ReservationDetailReceiptBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'reference':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.reference = valueDes;
          break;
        case r'plan':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(ReservationDetailReceiptPlanEnum),
          ) as ReservationDetailReceiptPlanEnum;
          result.plan = valueDes;
          break;
        case r'boardingRecordedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.boardingRecordedAt = valueDes;
          break;
        case r'tripCompletedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.tripCompletedAt = valueDes;
          break;
        case r'ridesUsed':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(int),
          ) as int;
          result.ridesUsed = valueDes;
          break;
        case r'ridesRemainingAfter':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(int),
          ) as int;
          result.ridesRemainingAfter = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  ReservationDetailReceipt deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = ReservationDetailReceiptBuilder();
    final serializedList = (serialized as Iterable<Object?>).toList();
    final unhandled = <Object?>[];
    _deserializeProperties(
      serializers,
      serialized,
      specifiedType: specifiedType,
      serializedList: serializedList,
      unhandled: unhandled,
      result: result,
    );
    return result.build();
  }
}

class ReservationDetailReceiptPlanEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'weekly')
  static const ReservationDetailReceiptPlanEnum weekly =
      _$reservationDetailReceiptPlanEnum_weekly;
  @BuiltValueEnumConst(wireName: r'biweekly')
  static const ReservationDetailReceiptPlanEnum biweekly =
      _$reservationDetailReceiptPlanEnum_biweekly;
  @BuiltValueEnumConst(wireName: r'monthly')
  static const ReservationDetailReceiptPlanEnum monthly =
      _$reservationDetailReceiptPlanEnum_monthly;
  @BuiltValueEnumConst(wireName: r'annual')
  static const ReservationDetailReceiptPlanEnum annual =
      _$reservationDetailReceiptPlanEnum_annual;

  static Serializer<ReservationDetailReceiptPlanEnum> get serializer =>
      _$reservationDetailReceiptPlanEnumSerializer;

  const ReservationDetailReceiptPlanEnum._(String name) : super(name);

  static BuiltSet<ReservationDetailReceiptPlanEnum> get values =>
      _$reservationDetailReceiptPlanEnumValues;
  static ReservationDetailReceiptPlanEnum valueOf(String name) =>
      _$reservationDetailReceiptPlanEnumValueOf(name);
}
