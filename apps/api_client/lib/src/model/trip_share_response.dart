//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/trip_share.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'trip_share_response.g.dart';

/// TripShareResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class TripShareResponse
    implements Built<TripShareResponse, TripShareResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  TripShare get data;

  TripShareResponse._();

  factory TripShareResponse([void updates(TripShareResponseBuilder b)]) =
      _$TripShareResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(TripShareResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<TripShareResponse> get serializer =>
      _$TripShareResponseSerializer();
}

class _$TripShareResponseSerializer
    implements PrimitiveSerializer<TripShareResponse> {
  @override
  final Iterable<Type> types = const [TripShareResponse, _$TripShareResponse];

  @override
  final String wireName = r'TripShareResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    TripShareResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(TripShare),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    TripShareResponse object, {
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
    required TripShareResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(TripShare),
          ) as TripShare;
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
  TripShareResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = TripShareResponseBuilder();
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
