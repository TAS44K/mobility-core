//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/route_interest_input.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'route_interest.g.dart';

/// RouteInterest
///
/// Properties:
/// * [id]
/// * [riderId]
/// * [riderName]
/// * [preferences]
/// * [createdAt]
/// * [state]
@BuiltValue()
abstract class RouteInterest
    implements Built<RouteInterest, RouteInterestBuilder> {
  @BuiltValueField(wireName: r'id')
  String get id;

  @BuiltValueField(wireName: r'riderId')
  String get riderId;

  @BuiltValueField(wireName: r'riderName')
  String get riderName;

  @BuiltValueField(wireName: r'preferences')
  RouteInterestInput get preferences;

  @BuiltValueField(wireName: r'createdAt')
  DateTime get createdAt;

  @BuiltValueField(wireName: r'state')
  RouteInterestStateEnum get state;
  // enum stateEnum {  pending,  withdrawn,  offered,  };

  RouteInterest._();

  factory RouteInterest([void updates(RouteInterestBuilder b)]) =
      _$RouteInterest;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(RouteInterestBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<RouteInterest> get serializer =>
      _$RouteInterestSerializer();
}

class _$RouteInterestSerializer implements PrimitiveSerializer<RouteInterest> {
  @override
  final Iterable<Type> types = const [RouteInterest, _$RouteInterest];

  @override
  final String wireName = r'RouteInterest';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    RouteInterest object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'id';
    yield serializers.serialize(
      object.id,
      specifiedType: const FullType(String),
    );
    yield r'riderId';
    yield serializers.serialize(
      object.riderId,
      specifiedType: const FullType(String),
    );
    yield r'riderName';
    yield serializers.serialize(
      object.riderName,
      specifiedType: const FullType(String),
    );
    yield r'preferences';
    yield serializers.serialize(
      object.preferences,
      specifiedType: const FullType(RouteInterestInput),
    );
    yield r'createdAt';
    yield serializers.serialize(
      object.createdAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'state';
    yield serializers.serialize(
      object.state,
      specifiedType: const FullType(RouteInterestStateEnum),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    RouteInterest object, {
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
    required RouteInterestBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'id':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.id = valueDes;
          break;
        case r'riderId':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.riderId = valueDes;
          break;
        case r'riderName':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.riderName = valueDes;
          break;
        case r'preferences':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(RouteInterestInput),
          ) as RouteInterestInput;
          result.preferences.replace(valueDes);
          break;
        case r'createdAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.createdAt = valueDes;
          break;
        case r'state':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(RouteInterestStateEnum),
          ) as RouteInterestStateEnum;
          result.state = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  RouteInterest deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = RouteInterestBuilder();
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

class RouteInterestStateEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'pending')
  static const RouteInterestStateEnum pending =
      _$routeInterestStateEnum_pending;
  @BuiltValueEnumConst(wireName: r'withdrawn')
  static const RouteInterestStateEnum withdrawn =
      _$routeInterestStateEnum_withdrawn;
  @BuiltValueEnumConst(wireName: r'offered')
  static const RouteInterestStateEnum offered =
      _$routeInterestStateEnum_offered;

  static Serializer<RouteInterestStateEnum> get serializer =>
      _$routeInterestStateEnumSerializer;

  const RouteInterestStateEnum._(String name) : super(name);

  static BuiltSet<RouteInterestStateEnum> get values =>
      _$routeInterestStateEnumValues;
  static RouteInterestStateEnum valueOf(String name) =>
      _$routeInterestStateEnumValueOf(name);
}
