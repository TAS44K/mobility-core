//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'driver_contact.g.dart';

/// DriverContact
///
/// Properties:
/// * [available]
/// * [name]
/// * [phone]
/// * [reason]
@BuiltValue()
abstract class DriverContact
    implements Built<DriverContact, DriverContactBuilder> {
  @BuiltValueField(wireName: r'available')
  bool get available;

  @BuiltValueField(wireName: r'name')
  String? get name;

  @BuiltValueField(wireName: r'phone')
  String? get phone;

  @BuiltValueField(wireName: r'reason')
  DriverContactReasonEnum? get reason;
  // enum reasonEnum {  not_assigned,  not_available,  journey_ended,  };

  DriverContact._();

  factory DriverContact([void updates(DriverContactBuilder b)]) =
      _$DriverContact;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(DriverContactBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<DriverContact> get serializer =>
      _$DriverContactSerializer();
}

class _$DriverContactSerializer implements PrimitiveSerializer<DriverContact> {
  @override
  final Iterable<Type> types = const [DriverContact, _$DriverContact];

  @override
  final String wireName = r'DriverContact';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    DriverContact object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'available';
    yield serializers.serialize(
      object.available,
      specifiedType: const FullType(bool),
    );
    yield r'name';
    yield object.name == null
        ? null
        : serializers.serialize(
            object.name,
            specifiedType: const FullType.nullable(String),
          );
    yield r'phone';
    yield object.phone == null
        ? null
        : serializers.serialize(
            object.phone,
            specifiedType: const FullType.nullable(String),
          );
    yield r'reason';
    yield object.reason == null
        ? null
        : serializers.serialize(
            object.reason,
            specifiedType: const FullType.nullable(DriverContactReasonEnum),
          );
  }

  @override
  Object serialize(
    Serializers serializers,
    DriverContact object, {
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
    required DriverContactBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'available':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(bool),
          ) as bool;
          result.available = valueDes;
          break;
        case r'name':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(String),
          ) as String?;
          if (valueDes == null) continue;
          result.name = valueDes;
          break;
        case r'phone':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(String),
          ) as String?;
          if (valueDes == null) continue;
          result.phone = valueDes;
          break;
        case r'reason':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DriverContactReasonEnum),
          ) as DriverContactReasonEnum?;
          if (valueDes == null) continue;
          result.reason = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  DriverContact deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = DriverContactBuilder();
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

class DriverContactReasonEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'not_assigned')
  static const DriverContactReasonEnum notAssigned =
      _$driverContactReasonEnum_notAssigned;
  @BuiltValueEnumConst(wireName: r'not_available')
  static const DriverContactReasonEnum notAvailable =
      _$driverContactReasonEnum_notAvailable;
  @BuiltValueEnumConst(wireName: r'journey_ended')
  static const DriverContactReasonEnum journeyEnded =
      _$driverContactReasonEnum_journeyEnded;

  static Serializer<DriverContactReasonEnum> get serializer =>
      _$driverContactReasonEnumSerializer;

  const DriverContactReasonEnum._(String name) : super(name);

  static BuiltSet<DriverContactReasonEnum> get values =>
      _$driverContactReasonEnumValues;
  static DriverContactReasonEnum valueOf(String name) =>
      _$driverContactReasonEnumValueOf(name);
}
