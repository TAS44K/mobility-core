//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'reservation_allocation_input.g.dart';

/// ReservationAllocationInput
///
/// Properties:
/// * [tripId]
@BuiltValue()
abstract class ReservationAllocationInput
    implements
        Built<ReservationAllocationInput, ReservationAllocationInputBuilder> {
  @BuiltValueField(wireName: r'tripId')
  String get tripId;

  ReservationAllocationInput._();

  factory ReservationAllocationInput(
          [void updates(ReservationAllocationInputBuilder b)]) =
      _$ReservationAllocationInput;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(ReservationAllocationInputBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<ReservationAllocationInput> get serializer =>
      _$ReservationAllocationInputSerializer();
}

class _$ReservationAllocationInputSerializer
    implements PrimitiveSerializer<ReservationAllocationInput> {
  @override
  final Iterable<Type> types = const [
    ReservationAllocationInput,
    _$ReservationAllocationInput
  ];

  @override
  final String wireName = r'ReservationAllocationInput';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    ReservationAllocationInput object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'tripId';
    yield serializers.serialize(
      object.tripId,
      specifiedType: const FullType(String),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    ReservationAllocationInput object, {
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
    required ReservationAllocationInputBuilder result,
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
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  ReservationAllocationInput deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = ReservationAllocationInputBuilder();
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
