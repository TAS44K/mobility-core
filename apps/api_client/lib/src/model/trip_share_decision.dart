//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'trip_share_decision.g.dart';

/// TripShareDecision
///
/// Properties:
/// * [decision]
@BuiltValue()
abstract class TripShareDecision
    implements Built<TripShareDecision, TripShareDecisionBuilder> {
  @BuiltValueField(wireName: r'decision')
  TripShareDecisionDecisionEnum get decision;
  // enum decisionEnum {  approve,  decline,  revoke,  };

  TripShareDecision._();

  factory TripShareDecision([void updates(TripShareDecisionBuilder b)]) =
      _$TripShareDecision;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(TripShareDecisionBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<TripShareDecision> get serializer =>
      _$TripShareDecisionSerializer();
}

class _$TripShareDecisionSerializer
    implements PrimitiveSerializer<TripShareDecision> {
  @override
  final Iterable<Type> types = const [TripShareDecision, _$TripShareDecision];

  @override
  final String wireName = r'TripShareDecision';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    TripShareDecision object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'decision';
    yield serializers.serialize(
      object.decision,
      specifiedType: const FullType(TripShareDecisionDecisionEnum),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    TripShareDecision object, {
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
    required TripShareDecisionBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'decision':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(TripShareDecisionDecisionEnum),
          ) as TripShareDecisionDecisionEnum;
          result.decision = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  TripShareDecision deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = TripShareDecisionBuilder();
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

class TripShareDecisionDecisionEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'approve')
  static const TripShareDecisionDecisionEnum approve =
      _$tripShareDecisionDecisionEnum_approve;
  @BuiltValueEnumConst(wireName: r'decline')
  static const TripShareDecisionDecisionEnum decline =
      _$tripShareDecisionDecisionEnum_decline;
  @BuiltValueEnumConst(wireName: r'revoke')
  static const TripShareDecisionDecisionEnum revoke =
      _$tripShareDecisionDecisionEnum_revoke;

  static Serializer<TripShareDecisionDecisionEnum> get serializer =>
      _$tripShareDecisionDecisionEnumSerializer;

  const TripShareDecisionDecisionEnum._(String name) : super(name);

  static BuiltSet<TripShareDecisionDecisionEnum> get values =>
      _$tripShareDecisionDecisionEnumValues;
  static TripShareDecisionDecisionEnum valueOf(String name) =>
      _$tripShareDecisionDecisionEnumValueOf(name);
}
