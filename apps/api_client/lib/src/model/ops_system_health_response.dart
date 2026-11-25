//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/ops_system_health.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'ops_system_health_response.g.dart';

/// OpsSystemHealthResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class OpsSystemHealthResponse
    implements Built<OpsSystemHealthResponse, OpsSystemHealthResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  OpsSystemHealth get data;

  OpsSystemHealthResponse._();

  factory OpsSystemHealthResponse(
          [void updates(OpsSystemHealthResponseBuilder b)]) =
      _$OpsSystemHealthResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(OpsSystemHealthResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<OpsSystemHealthResponse> get serializer =>
      _$OpsSystemHealthResponseSerializer();
}

class _$OpsSystemHealthResponseSerializer
    implements PrimitiveSerializer<OpsSystemHealthResponse> {
  @override
  final Iterable<Type> types = const [
    OpsSystemHealthResponse,
    _$OpsSystemHealthResponse
  ];

  @override
  final String wireName = r'OpsSystemHealthResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    OpsSystemHealthResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(OpsSystemHealth),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    OpsSystemHealthResponse object, {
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
    required OpsSystemHealthResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(OpsSystemHealth),
          ) as OpsSystemHealth;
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
  OpsSystemHealthResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = OpsSystemHealthResponseBuilder();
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
