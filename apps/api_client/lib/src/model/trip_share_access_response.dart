//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/trip_share_access.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'trip_share_access_response.g.dart';

/// TripShareAccessResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class TripShareAccessResponse
    implements Built<TripShareAccessResponse, TripShareAccessResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  TripShareAccess get data;

  TripShareAccessResponse._();

  factory TripShareAccessResponse(
          [void updates(TripShareAccessResponseBuilder b)]) =
      _$TripShareAccessResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(TripShareAccessResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<TripShareAccessResponse> get serializer =>
      _$TripShareAccessResponseSerializer();
}

class _$TripShareAccessResponseSerializer
    implements PrimitiveSerializer<TripShareAccessResponse> {
  @override
  final Iterable<Type> types = const [
    TripShareAccessResponse,
    _$TripShareAccessResponse
  ];

  @override
  final String wireName = r'TripShareAccessResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    TripShareAccessResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(TripShareAccess),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    TripShareAccessResponse object, {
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
    required TripShareAccessResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(TripShareAccess),
          ) as TripShareAccess;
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
  TripShareAccessResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = TripShareAccessResponseBuilder();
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
