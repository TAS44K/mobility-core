//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'ops_system_health_groups_inner.g.dart';

/// OpsSystemHealthGroupsInner
///
/// Properties:
/// * [name]
/// * [state]
/// * [lastStartedAt]
/// * [lastSucceededAt]
/// * [lastFailedAt]
/// * [nextWindowAt]
@BuiltValue()
abstract class OpsSystemHealthGroupsInner
    implements
        Built<OpsSystemHealthGroupsInner, OpsSystemHealthGroupsInnerBuilder> {
  @BuiltValueField(wireName: r'name')
  OpsSystemHealthGroupsInnerNameEnum get name;
  // enum nameEnum {  push,  messages,  report-schedules,  payments,  privacy,  timetable,  no-shows-catch-up,  defaults,  nightly,  asks,  no-shows,  };

  @BuiltValueField(wireName: r'state')
  OpsSystemHealthGroupsInnerStateEnum get state;
  // enum stateEnum {  disabled,  waiting,  running,  healthy,  overdue,  failed,  };

  @BuiltValueField(wireName: r'lastStartedAt')
  DateTime? get lastStartedAt;

  @BuiltValueField(wireName: r'lastSucceededAt')
  DateTime? get lastSucceededAt;

  @BuiltValueField(wireName: r'lastFailedAt')
  DateTime? get lastFailedAt;

  @BuiltValueField(wireName: r'nextWindowAt')
  DateTime? get nextWindowAt;

  OpsSystemHealthGroupsInner._();

  factory OpsSystemHealthGroupsInner(
          [void updates(OpsSystemHealthGroupsInnerBuilder b)]) =
      _$OpsSystemHealthGroupsInner;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(OpsSystemHealthGroupsInnerBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<OpsSystemHealthGroupsInner> get serializer =>
      _$OpsSystemHealthGroupsInnerSerializer();
}

class _$OpsSystemHealthGroupsInnerSerializer
    implements PrimitiveSerializer<OpsSystemHealthGroupsInner> {
  @override
  final Iterable<Type> types = const [
    OpsSystemHealthGroupsInner,
    _$OpsSystemHealthGroupsInner
  ];

  @override
  final String wireName = r'OpsSystemHealthGroupsInner';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    OpsSystemHealthGroupsInner object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'name';
    yield serializers.serialize(
      object.name,
      specifiedType: const FullType(OpsSystemHealthGroupsInnerNameEnum),
    );
    yield r'state';
    yield serializers.serialize(
      object.state,
      specifiedType: const FullType(OpsSystemHealthGroupsInnerStateEnum),
    );
    yield r'lastStartedAt';
    yield object.lastStartedAt == null
        ? null
        : serializers.serialize(
            object.lastStartedAt,
            specifiedType: const FullType.nullable(DateTime),
          );
    yield r'lastSucceededAt';
    yield object.lastSucceededAt == null
        ? null
        : serializers.serialize(
            object.lastSucceededAt,
            specifiedType: const FullType.nullable(DateTime),
          );
    yield r'lastFailedAt';
    yield object.lastFailedAt == null
        ? null
        : serializers.serialize(
            object.lastFailedAt,
            specifiedType: const FullType.nullable(DateTime),
          );
    yield r'nextWindowAt';
    yield object.nextWindowAt == null
        ? null
        : serializers.serialize(
            object.nextWindowAt,
            specifiedType: const FullType.nullable(DateTime),
          );
  }

  @override
  Object serialize(
    Serializers serializers,
    OpsSystemHealthGroupsInner object, {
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
    required OpsSystemHealthGroupsInnerBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'name':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(OpsSystemHealthGroupsInnerNameEnum),
          ) as OpsSystemHealthGroupsInnerNameEnum;
          result.name = valueDes;
          break;
        case r'state':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(OpsSystemHealthGroupsInnerStateEnum),
          ) as OpsSystemHealthGroupsInnerStateEnum;
          result.state = valueDes;
          break;
        case r'lastStartedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.lastStartedAt = valueDes;
          break;
        case r'lastSucceededAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.lastSucceededAt = valueDes;
          break;
        case r'lastFailedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.lastFailedAt = valueDes;
          break;
        case r'nextWindowAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.nextWindowAt = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  OpsSystemHealthGroupsInner deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = OpsSystemHealthGroupsInnerBuilder();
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

class OpsSystemHealthGroupsInnerNameEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'push')
  static const OpsSystemHealthGroupsInnerNameEnum push =
      _$opsSystemHealthGroupsInnerNameEnum_push;
  @BuiltValueEnumConst(wireName: r'messages')
  static const OpsSystemHealthGroupsInnerNameEnum messages =
      _$opsSystemHealthGroupsInnerNameEnum_messages;
  @BuiltValueEnumConst(wireName: r'report-schedules')
  static const OpsSystemHealthGroupsInnerNameEnum reportSchedules =
      _$opsSystemHealthGroupsInnerNameEnum_reportSchedules;
  @BuiltValueEnumConst(wireName: r'payments')
  static const OpsSystemHealthGroupsInnerNameEnum payments =
      _$opsSystemHealthGroupsInnerNameEnum_payments;
  @BuiltValueEnumConst(wireName: r'privacy')
  static const OpsSystemHealthGroupsInnerNameEnum privacy =
      _$opsSystemHealthGroupsInnerNameEnum_privacy;
  @BuiltValueEnumConst(wireName: r'timetable')
  static const OpsSystemHealthGroupsInnerNameEnum timetable =
      _$opsSystemHealthGroupsInnerNameEnum_timetable;
  @BuiltValueEnumConst(wireName: r'no-shows-catch-up')
  static const OpsSystemHealthGroupsInnerNameEnum noShowsCatchUp =
      _$opsSystemHealthGroupsInnerNameEnum_noShowsCatchUp;
  @BuiltValueEnumConst(wireName: r'defaults')
  static const OpsSystemHealthGroupsInnerNameEnum defaults =
      _$opsSystemHealthGroupsInnerNameEnum_defaults;
  @BuiltValueEnumConst(wireName: r'nightly')
  static const OpsSystemHealthGroupsInnerNameEnum nightly =
      _$opsSystemHealthGroupsInnerNameEnum_nightly;
  @BuiltValueEnumConst(wireName: r'asks')
  static const OpsSystemHealthGroupsInnerNameEnum asks =
      _$opsSystemHealthGroupsInnerNameEnum_asks;
  @BuiltValueEnumConst(wireName: r'no-shows')
  static const OpsSystemHealthGroupsInnerNameEnum noShows =
      _$opsSystemHealthGroupsInnerNameEnum_noShows;

  static Serializer<OpsSystemHealthGroupsInnerNameEnum> get serializer =>
      _$opsSystemHealthGroupsInnerNameEnumSerializer;

  const OpsSystemHealthGroupsInnerNameEnum._(String name) : super(name);

  static BuiltSet<OpsSystemHealthGroupsInnerNameEnum> get values =>
      _$opsSystemHealthGroupsInnerNameEnumValues;
  static OpsSystemHealthGroupsInnerNameEnum valueOf(String name) =>
      _$opsSystemHealthGroupsInnerNameEnumValueOf(name);
}

class OpsSystemHealthGroupsInnerStateEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'disabled')
  static const OpsSystemHealthGroupsInnerStateEnum disabled =
      _$opsSystemHealthGroupsInnerStateEnum_disabled;
  @BuiltValueEnumConst(wireName: r'waiting')
  static const OpsSystemHealthGroupsInnerStateEnum waiting =
      _$opsSystemHealthGroupsInnerStateEnum_waiting;
  @BuiltValueEnumConst(wireName: r'running')
  static const OpsSystemHealthGroupsInnerStateEnum running =
      _$opsSystemHealthGroupsInnerStateEnum_running;
  @BuiltValueEnumConst(wireName: r'healthy')
  static const OpsSystemHealthGroupsInnerStateEnum healthy =
      _$opsSystemHealthGroupsInnerStateEnum_healthy;
  @BuiltValueEnumConst(wireName: r'overdue')
  static const OpsSystemHealthGroupsInnerStateEnum overdue =
      _$opsSystemHealthGroupsInnerStateEnum_overdue;
  @BuiltValueEnumConst(wireName: r'failed')
  static const OpsSystemHealthGroupsInnerStateEnum failed =
      _$opsSystemHealthGroupsInnerStateEnum_failed;

  static Serializer<OpsSystemHealthGroupsInnerStateEnum> get serializer =>
      _$opsSystemHealthGroupsInnerStateEnumSerializer;

  const OpsSystemHealthGroupsInnerStateEnum._(String name) : super(name);

  static BuiltSet<OpsSystemHealthGroupsInnerStateEnum> get values =>
      _$opsSystemHealthGroupsInnerStateEnumValues;
  static OpsSystemHealthGroupsInnerStateEnum valueOf(String name) =>
      _$opsSystemHealthGroupsInnerStateEnumValueOf(name);
}
