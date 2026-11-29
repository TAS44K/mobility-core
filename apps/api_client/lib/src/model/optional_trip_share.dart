//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/optional_trip_share_share.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'optional_trip_share.g.dart';

/// OptionalTripShare
///
/// Properties:
/// * [share]
@BuiltValue()
abstract class OptionalTripShare
    implements Built<OptionalTripShare, OptionalTripShareBuilder> {
  @BuiltValueField(wireName: r'share')
  OptionalTripShareShare? get share;

  OptionalTripShare._();

  factory OptionalTripShare([void updates(OptionalTripShareBuilder b)]) =
      _$OptionalTripShare;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(OptionalTripShareBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<OptionalTripShare> get serializer =>
      _$OptionalTripShareSerializer();
}

class _$OptionalTripShareSerializer
    implements PrimitiveSerializer<OptionalTripShare> {
  @override
  final Iterable<Type> types = const [OptionalTripShare, _$OptionalTripShare];

  @override
  final String wireName = r'OptionalTripShare';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    OptionalTripShare object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'share';
    yield object.share == null
        ? null
        : serializers.serialize(
            object.share,
            specifiedType: const FullType.nullable(OptionalTripShareShare),
          );
  }

  @override
  Object serialize(
    Serializers serializers,
    OptionalTripShare object, {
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
    required OptionalTripShareBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'share':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(OptionalTripShareShare),
          ) as OptionalTripShareShare?;
          if (valueDes == null) continue;
          result.share.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  OptionalTripShare deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = OptionalTripShareBuilder();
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
