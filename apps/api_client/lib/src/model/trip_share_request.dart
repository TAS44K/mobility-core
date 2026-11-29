//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'trip_share_request.g.dart';

/// TripShareRequest
///
/// Properties:
/// * [token]
@BuiltValue()
abstract class TripShareRequest
    implements Built<TripShareRequest, TripShareRequestBuilder> {
  @BuiltValueField(wireName: r'token')
  String get token;

  TripShareRequest._();

  factory TripShareRequest([void updates(TripShareRequestBuilder b)]) =
      _$TripShareRequest;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(TripShareRequestBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<TripShareRequest> get serializer =>
      _$TripShareRequestSerializer();
}

class _$TripShareRequestSerializer
    implements PrimitiveSerializer<TripShareRequest> {
  @override
  final Iterable<Type> types = const [TripShareRequest, _$TripShareRequest];

  @override
  final String wireName = r'TripShareRequest';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    TripShareRequest object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'token';
    yield serializers.serialize(
      object.token,
      specifiedType: const FullType(String),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    TripShareRequest object, {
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
    required TripShareRequestBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'token':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.token = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  TripShareRequest deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = TripShareRequestBuilder();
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
