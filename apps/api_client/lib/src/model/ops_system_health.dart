//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/ops_system_health_queues_inner.dart';
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/ops_system_health_groups_inner.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'ops_system_health.g.dart';

/// OpsSystemHealth
///
/// Properties:
/// * [generatedAt]
/// * [schedulerEnabled]
/// * [groups]
/// * [queues]
@BuiltValue()
abstract class OpsSystemHealth
    implements Built<OpsSystemHealth, OpsSystemHealthBuilder> {
  @BuiltValueField(wireName: r'generatedAt')
  DateTime get generatedAt;

  @BuiltValueField(wireName: r'schedulerEnabled')
  bool get schedulerEnabled;

  @BuiltValueField(wireName: r'groups')
  BuiltList<OpsSystemHealthGroupsInner> get groups;

  @BuiltValueField(wireName: r'queues')
  BuiltList<OpsSystemHealthQueuesInner> get queues;

  OpsSystemHealth._();

  factory OpsSystemHealth([void updates(OpsSystemHealthBuilder b)]) =
      _$OpsSystemHealth;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(OpsSystemHealthBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<OpsSystemHealth> get serializer =>
      _$OpsSystemHealthSerializer();
}

class _$OpsSystemHealthSerializer
    implements PrimitiveSerializer<OpsSystemHealth> {
  @override
  final Iterable<Type> types = const [OpsSystemHealth, _$OpsSystemHealth];

  @override
  final String wireName = r'OpsSystemHealth';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    OpsSystemHealth object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'generatedAt';
    yield serializers.serialize(
      object.generatedAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'schedulerEnabled';
    yield serializers.serialize(
      object.schedulerEnabled,
      specifiedType: const FullType(bool),
    );
    yield r'groups';
    yield serializers.serialize(
      object.groups,
      specifiedType:
          const FullType(BuiltList, [FullType(OpsSystemHealthGroupsInner)]),
    );
    yield r'queues';
    yield serializers.serialize(
      object.queues,
      specifiedType:
          const FullType(BuiltList, [FullType(OpsSystemHealthQueuesInner)]),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    OpsSystemHealth object, {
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
    required OpsSystemHealthBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'generatedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.generatedAt = valueDes;
          break;
        case r'schedulerEnabled':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(bool),
          ) as bool;
          result.schedulerEnabled = valueDes;
          break;
        case r'groups':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(
                BuiltList, [FullType(OpsSystemHealthGroupsInner)]),
          ) as BuiltList<OpsSystemHealthGroupsInner>;
          result.groups.replace(valueDes);
          break;
        case r'queues':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(
                BuiltList, [FullType(OpsSystemHealthQueuesInner)]),
          ) as BuiltList<OpsSystemHealthQueuesInner>;
          result.queues.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  OpsSystemHealth deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = OpsSystemHealthBuilder();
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
