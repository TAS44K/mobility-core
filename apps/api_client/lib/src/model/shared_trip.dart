//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/shared_trip_journey.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'shared_trip.g.dart';

/// SharedTrip
///
/// Properties:
/// * [id]
/// * [state]
/// * [ownerName]
/// * [createdAt]
/// * [expiresAt]
/// * [journey]
@BuiltValue()
abstract class SharedTrip implements Built<SharedTrip, SharedTripBuilder> {
  @BuiltValueField(wireName: r'id')
  String get id;

  @BuiltValueField(wireName: r'state')
  SharedTripStateEnum get state;
  // enum stateEnum {  pending,  approved,  declined,  revoked,  withdrawn,  expired,  ended,  unavailable,  };

  @BuiltValueField(wireName: r'ownerName')
  String? get ownerName;

  @BuiltValueField(wireName: r'createdAt')
  DateTime get createdAt;

  @BuiltValueField(wireName: r'expiresAt')
  DateTime get expiresAt;

  @BuiltValueField(wireName: r'journey')
  SharedTripJourney? get journey;

  SharedTrip._();

  factory SharedTrip([void updates(SharedTripBuilder b)]) = _$SharedTrip;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(SharedTripBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<SharedTrip> get serializer => _$SharedTripSerializer();
}

class _$SharedTripSerializer implements PrimitiveSerializer<SharedTrip> {
  @override
  final Iterable<Type> types = const [SharedTrip, _$SharedTrip];

  @override
  final String wireName = r'SharedTrip';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    SharedTrip object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'id';
    yield serializers.serialize(
      object.id,
      specifiedType: const FullType(String),
    );
    yield r'state';
    yield serializers.serialize(
      object.state,
      specifiedType: const FullType(SharedTripStateEnum),
    );
    yield r'ownerName';
    yield object.ownerName == null
        ? null
        : serializers.serialize(
            object.ownerName,
            specifiedType: const FullType.nullable(String),
          );
    yield r'createdAt';
    yield serializers.serialize(
      object.createdAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'expiresAt';
    yield serializers.serialize(
      object.expiresAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'journey';
    yield object.journey == null
        ? null
        : serializers.serialize(
            object.journey,
            specifiedType: const FullType.nullable(SharedTripJourney),
          );
  }

  @override
  Object serialize(
    Serializers serializers,
    SharedTrip object, {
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
    required SharedTripBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'id':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.id = valueDes;
          break;
        case r'state':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(SharedTripStateEnum),
          ) as SharedTripStateEnum;
          result.state = valueDes;
          break;
        case r'ownerName':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(String),
          ) as String?;
          if (valueDes == null) continue;
          result.ownerName = valueDes;
          break;
        case r'createdAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.createdAt = valueDes;
          break;
        case r'expiresAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.expiresAt = valueDes;
          break;
        case r'journey':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(SharedTripJourney),
          ) as SharedTripJourney?;
          if (valueDes == null) continue;
          result.journey.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  SharedTrip deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = SharedTripBuilder();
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

class SharedTripStateEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'pending')
  static const SharedTripStateEnum pending = _$sharedTripStateEnum_pending;
  @BuiltValueEnumConst(wireName: r'approved')
  static const SharedTripStateEnum approved = _$sharedTripStateEnum_approved;
  @BuiltValueEnumConst(wireName: r'declined')
  static const SharedTripStateEnum declined = _$sharedTripStateEnum_declined;
  @BuiltValueEnumConst(wireName: r'revoked')
  static const SharedTripStateEnum revoked = _$sharedTripStateEnum_revoked;
  @BuiltValueEnumConst(wireName: r'withdrawn')
  static const SharedTripStateEnum withdrawn = _$sharedTripStateEnum_withdrawn;
  @BuiltValueEnumConst(wireName: r'expired')
  static const SharedTripStateEnum expired = _$sharedTripStateEnum_expired;
  @BuiltValueEnumConst(wireName: r'ended')
  static const SharedTripStateEnum ended = _$sharedTripStateEnum_ended;
  @BuiltValueEnumConst(wireName: r'unavailable')
  static const SharedTripStateEnum unavailable =
      _$sharedTripStateEnum_unavailable;

  static Serializer<SharedTripStateEnum> get serializer =>
      _$sharedTripStateEnumSerializer;

  const SharedTripStateEnum._(String name) : super(name);

  static BuiltSet<SharedTripStateEnum> get values =>
      _$sharedTripStateEnumValues;
  static SharedTripStateEnum valueOf(String name) =>
      _$sharedTripStateEnumValueOf(name);
}
