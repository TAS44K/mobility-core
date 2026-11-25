//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'ops_system_health_queues_inner.g.dart';

/// OpsSystemHealthQueuesInner
///
/// Properties:
/// * [name]
/// * [pending]
/// * [failed]
/// * [unknown]
/// * [oldestPendingAt]
@BuiltValue()
abstract class OpsSystemHealthQueuesInner
    implements
        Built<OpsSystemHealthQueuesInner, OpsSystemHealthQueuesInnerBuilder> {
  @BuiltValueField(wireName: r'name')
  OpsSystemHealthQueuesInnerNameEnum get name;
  // enum nameEnum {  email,  push,  driver_sms,  payment_events,  };

  @BuiltValueField(wireName: r'pending')
  int get pending;

  @BuiltValueField(wireName: r'failed')
  int get failed;

  @BuiltValueField(wireName: r'unknown')
  int get unknown;

  @BuiltValueField(wireName: r'oldestPendingAt')
  DateTime? get oldestPendingAt;

  OpsSystemHealthQueuesInner._();

  factory OpsSystemHealthQueuesInner(
          [void updates(OpsSystemHealthQueuesInnerBuilder b)]) =
      _$OpsSystemHealthQueuesInner;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(OpsSystemHealthQueuesInnerBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<OpsSystemHealthQueuesInner> get serializer =>
      _$OpsSystemHealthQueuesInnerSerializer();
}

class _$OpsSystemHealthQueuesInnerSerializer
    implements PrimitiveSerializer<OpsSystemHealthQueuesInner> {
  @override
  final Iterable<Type> types = const [
    OpsSystemHealthQueuesInner,
    _$OpsSystemHealthQueuesInner
  ];

  @override
  final String wireName = r'OpsSystemHealthQueuesInner';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    OpsSystemHealthQueuesInner object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'name';
    yield serializers.serialize(
      object.name,
      specifiedType: const FullType(OpsSystemHealthQueuesInnerNameEnum),
    );
    yield r'pending';
    yield serializers.serialize(
      object.pending,
      specifiedType: const FullType(int),
    );
    yield r'failed';
    yield serializers.serialize(
      object.failed,
      specifiedType: const FullType(int),
    );
    yield r'unknown';
    yield serializers.serialize(
      object.unknown,
      specifiedType: const FullType(int),
    );
    yield r'oldestPendingAt';
    yield object.oldestPendingAt == null
        ? null
        : serializers.serialize(
            object.oldestPendingAt,
            specifiedType: const FullType.nullable(DateTime),
          );
  }

  @override
  Object serialize(
    Serializers serializers,
    OpsSystemHealthQueuesInner object, {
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
    required OpsSystemHealthQueuesInnerBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'name':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(OpsSystemHealthQueuesInnerNameEnum),
          ) as OpsSystemHealthQueuesInnerNameEnum;
          result.name = valueDes;
          break;
        case r'pending':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(int),
          ) as int;
          result.pending = valueDes;
          break;
        case r'failed':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(int),
          ) as int;
          result.failed = valueDes;
          break;
        case r'unknown':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(int),
          ) as int;
          result.unknown = valueDes;
          break;
        case r'oldestPendingAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.oldestPendingAt = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  OpsSystemHealthQueuesInner deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = OpsSystemHealthQueuesInnerBuilder();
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

class OpsSystemHealthQueuesInnerNameEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'email')
  static const OpsSystemHealthQueuesInnerNameEnum email =
      _$opsSystemHealthQueuesInnerNameEnum_email;
  @BuiltValueEnumConst(wireName: r'push')
  static const OpsSystemHealthQueuesInnerNameEnum push =
      _$opsSystemHealthQueuesInnerNameEnum_push;
  @BuiltValueEnumConst(wireName: r'driver_sms')
  static const OpsSystemHealthQueuesInnerNameEnum driverSms =
      _$opsSystemHealthQueuesInnerNameEnum_driverSms;
  @BuiltValueEnumConst(wireName: r'payment_events')
  static const OpsSystemHealthQueuesInnerNameEnum paymentEvents =
      _$opsSystemHealthQueuesInnerNameEnum_paymentEvents;

  static Serializer<OpsSystemHealthQueuesInnerNameEnum> get serializer =>
      _$opsSystemHealthQueuesInnerNameEnumSerializer;

  const OpsSystemHealthQueuesInnerNameEnum._(String name) : super(name);

  static BuiltSet<OpsSystemHealthQueuesInnerNameEnum> get values =>
      _$opsSystemHealthQueuesInnerNameEnumValues;
  static OpsSystemHealthQueuesInnerNameEnum valueOf(String name) =>
      _$opsSystemHealthQueuesInnerNameEnumValueOf(name);
}
