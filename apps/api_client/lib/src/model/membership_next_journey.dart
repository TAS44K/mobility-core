//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/date.dart';
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'membership_next_journey.g.dart';

/// Next undecided journey covered by the plan, including runs awaiting a vehicle.
///
/// Properties:
/// * [tripId]
/// * [travelDate]
/// * [direction]
/// * [scheduledAt]
@BuiltValue()
abstract class MembershipNextJourney
    implements Built<MembershipNextJourney, MembershipNextJourneyBuilder> {
  @BuiltValueField(wireName: r'tripId')
  String get tripId;

  @BuiltValueField(wireName: r'travelDate')
  Date get travelDate;

  @BuiltValueField(wireName: r'direction')
  MembershipNextJourneyDirectionEnum get direction;
  // enum directionEnum {  outbound,  return,  };

  @BuiltValueField(wireName: r'scheduledAt')
  DateTime get scheduledAt;

  MembershipNextJourney._();

  factory MembershipNextJourney(
      [void updates(MembershipNextJourneyBuilder b)]) = _$MembershipNextJourney;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(MembershipNextJourneyBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<MembershipNextJourney> get serializer =>
      _$MembershipNextJourneySerializer();
}

class _$MembershipNextJourneySerializer
    implements PrimitiveSerializer<MembershipNextJourney> {
  @override
  final Iterable<Type> types = const [
    MembershipNextJourney,
    _$MembershipNextJourney
  ];

  @override
  final String wireName = r'MembershipNextJourney';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    MembershipNextJourney object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'tripId';
    yield serializers.serialize(
      object.tripId,
      specifiedType: const FullType(String),
    );
    yield r'travelDate';
    yield serializers.serialize(
      object.travelDate,
      specifiedType: const FullType(Date),
    );
    yield r'direction';
    yield serializers.serialize(
      object.direction,
      specifiedType: const FullType(MembershipNextJourneyDirectionEnum),
    );
    yield r'scheduledAt';
    yield serializers.serialize(
      object.scheduledAt,
      specifiedType: const FullType(DateTime),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    MembershipNextJourney object, {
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
    required MembershipNextJourneyBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'tripId':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.tripId = valueDes;
          break;
        case r'travelDate':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(Date),
          ) as Date;
          result.travelDate = valueDes;
          break;
        case r'direction':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(MembershipNextJourneyDirectionEnum),
          ) as MembershipNextJourneyDirectionEnum;
          result.direction = valueDes;
          break;
        case r'scheduledAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.scheduledAt = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  MembershipNextJourney deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = MembershipNextJourneyBuilder();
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

class MembershipNextJourneyDirectionEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'outbound')
  static const MembershipNextJourneyDirectionEnum outbound =
      _$membershipNextJourneyDirectionEnum_outbound;
  @BuiltValueEnumConst(wireName: r'return')
  static const MembershipNextJourneyDirectionEnum return_ =
      _$membershipNextJourneyDirectionEnum_return_;

  static Serializer<MembershipNextJourneyDirectionEnum> get serializer =>
      _$membershipNextJourneyDirectionEnumSerializer;

  const MembershipNextJourneyDirectionEnum._(String name) : super(name);

  static BuiltSet<MembershipNextJourneyDirectionEnum> get values =>
      _$membershipNextJourneyDirectionEnumValues;
  static MembershipNextJourneyDirectionEnum valueOf(String name) =>
      _$membershipNextJourneyDirectionEnumValueOf(name);
}
