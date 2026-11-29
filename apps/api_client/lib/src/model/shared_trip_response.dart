//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/shared_trip.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'shared_trip_response.g.dart';

/// SharedTripResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class SharedTripResponse
    implements Built<SharedTripResponse, SharedTripResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  SharedTrip get data;

  SharedTripResponse._();

  factory SharedTripResponse([void updates(SharedTripResponseBuilder b)]) =
      _$SharedTripResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(SharedTripResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<SharedTripResponse> get serializer =>
      _$SharedTripResponseSerializer();
}

class _$SharedTripResponseSerializer
    implements PrimitiveSerializer<SharedTripResponse> {
  @override
  final Iterable<Type> types = const [SharedTripResponse, _$SharedTripResponse];

  @override
  final String wireName = r'SharedTripResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    SharedTripResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(SharedTrip),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    SharedTripResponse object, {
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
    required SharedTripResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(SharedTrip),
          ) as SharedTrip;
          result.data.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  SharedTripResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = SharedTripResponseBuilder();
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
