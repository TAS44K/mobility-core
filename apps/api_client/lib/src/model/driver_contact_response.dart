//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/driver_contact.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'driver_contact_response.g.dart';

/// DriverContactResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class DriverContactResponse
    implements Built<DriverContactResponse, DriverContactResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  DriverContact get data;

  DriverContactResponse._();

  factory DriverContactResponse(
      [void updates(DriverContactResponseBuilder b)]) = _$DriverContactResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(DriverContactResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<DriverContactResponse> get serializer =>
      _$DriverContactResponseSerializer();
}

class _$DriverContactResponseSerializer
    implements PrimitiveSerializer<DriverContactResponse> {
  @override
  final Iterable<Type> types = const [
    DriverContactResponse,
    _$DriverContactResponse
  ];

  @override
  final String wireName = r'DriverContactResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    DriverContactResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(DriverContact),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    DriverContactResponse object, {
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
    required DriverContactResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DriverContact),
          ) as DriverContact;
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
  DriverContactResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = DriverContactResponseBuilder();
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
