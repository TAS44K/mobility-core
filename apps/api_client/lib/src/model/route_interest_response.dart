//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/route_interest.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'route_interest_response.g.dart';

/// RouteInterestResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class RouteInterestResponse
    implements Built<RouteInterestResponse, RouteInterestResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  RouteInterest get data;

  RouteInterestResponse._();

  factory RouteInterestResponse(
      [void updates(RouteInterestResponseBuilder b)]) = _$RouteInterestResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(RouteInterestResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<RouteInterestResponse> get serializer =>
      _$RouteInterestResponseSerializer();
}

class _$RouteInterestResponseSerializer
    implements PrimitiveSerializer<RouteInterestResponse> {
  @override
  final Iterable<Type> types = const [
    RouteInterestResponse,
    _$RouteInterestResponse
  ];

  @override
  final String wireName = r'RouteInterestResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    RouteInterestResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(RouteInterest),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    RouteInterestResponse object, {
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
    required RouteInterestResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(RouteInterest),
          ) as RouteInterest;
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
  RouteInterestResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = RouteInterestResponseBuilder();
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
