//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/optional_trip_share.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'optional_trip_share_response.g.dart';

/// OptionalTripShareResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class OptionalTripShareResponse
    implements
        Built<OptionalTripShareResponse, OptionalTripShareResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  OptionalTripShare get data;

  OptionalTripShareResponse._();

  factory OptionalTripShareResponse(
          [void updates(OptionalTripShareResponseBuilder b)]) =
      _$OptionalTripShareResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(OptionalTripShareResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<OptionalTripShareResponse> get serializer =>
      _$OptionalTripShareResponseSerializer();
}

class _$OptionalTripShareResponseSerializer
    implements PrimitiveSerializer<OptionalTripShareResponse> {
  @override
  final Iterable<Type> types = const [
    OptionalTripShareResponse,
    _$OptionalTripShareResponse
  ];

  @override
  final String wireName = r'OptionalTripShareResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    OptionalTripShareResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(OptionalTripShare),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    OptionalTripShareResponse object, {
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
    required OptionalTripShareResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(OptionalTripShare),
          ) as OptionalTripShare;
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
  OptionalTripShareResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = OptionalTripShareResponseBuilder();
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
