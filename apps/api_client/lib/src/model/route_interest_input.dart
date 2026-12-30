//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'route_interest_input.g.dart';

/// RouteInterestInput
///
/// Properties:
/// * [origin]
/// * [destination]
/// * [outboundTime]
/// * [returnTime]
/// * [travelDays]
/// * [plan]
/// * [notes]
@BuiltValue()
abstract class RouteInterestInput
    implements Built<RouteInterestInput, RouteInterestInputBuilder> {
  @BuiltValueField(wireName: r'origin')
  String get origin;

  @BuiltValueField(wireName: r'destination')
  String get destination;

  @BuiltValueField(wireName: r'outboundTime')
  String get outboundTime;

  @BuiltValueField(wireName: r'returnTime')
  String get returnTime;

  @BuiltValueField(wireName: r'travelDays')
  BuiltList<int> get travelDays;

  @BuiltValueField(wireName: r'plan')
  RouteInterestInputPlanEnum get plan;
  // enum planEnum {  weekly,  biweekly,  monthly,  };

  @BuiltValueField(wireName: r'notes')
  String? get notes;

  RouteInterestInput._();

  factory RouteInterestInput([void updates(RouteInterestInputBuilder b)]) =
      _$RouteInterestInput;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(RouteInterestInputBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<RouteInterestInput> get serializer =>
      _$RouteInterestInputSerializer();
}

class _$RouteInterestInputSerializer
    implements PrimitiveSerializer<RouteInterestInput> {
  @override
  final Iterable<Type> types = const [RouteInterestInput, _$RouteInterestInput];

  @override
  final String wireName = r'RouteInterestInput';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    RouteInterestInput object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'origin';
    yield serializers.serialize(
      object.origin,
      specifiedType: const FullType(String),
    );
    yield r'destination';
    yield serializers.serialize(
      object.destination,
      specifiedType: const FullType(String),
    );
    yield r'outboundTime';
    yield serializers.serialize(
      object.outboundTime,
      specifiedType: const FullType(String),
    );
    yield r'returnTime';
    yield serializers.serialize(
      object.returnTime,
      specifiedType: const FullType(String),
    );
    yield r'travelDays';
    yield serializers.serialize(
      object.travelDays,
      specifiedType: const FullType(BuiltList, [FullType(int)]),
    );
    yield r'plan';
    yield serializers.serialize(
      object.plan,
      specifiedType: const FullType(RouteInterestInputPlanEnum),
    );
    if (object.notes != null) {
      yield r'notes';
      yield serializers.serialize(
        object.notes,
        specifiedType: const FullType(String),
      );
    }
  }

  @override
  Object serialize(
    Serializers serializers,
    RouteInterestInput object, {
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
    required RouteInterestInputBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'origin':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.origin = valueDes;
          break;
        case r'destination':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.destination = valueDes;
          break;
        case r'outboundTime':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.outboundTime = valueDes;
          break;
        case r'returnTime':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.returnTime = valueDes;
          break;
        case r'travelDays':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(BuiltList, [FullType(int)]),
          ) as BuiltList<int>;
          result.travelDays.replace(valueDes);
          break;
        case r'plan':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(RouteInterestInputPlanEnum),
          ) as RouteInterestInputPlanEnum;
          result.plan = valueDes;
          break;
        case r'notes':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.notes = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  RouteInterestInput deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = RouteInterestInputBuilder();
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

class RouteInterestInputPlanEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'weekly')
  static const RouteInterestInputPlanEnum weekly =
      _$routeInterestInputPlanEnum_weekly;
  @BuiltValueEnumConst(wireName: r'biweekly')
  static const RouteInterestInputPlanEnum biweekly =
      _$routeInterestInputPlanEnum_biweekly;
  @BuiltValueEnumConst(wireName: r'monthly')
  static const RouteInterestInputPlanEnum monthly =
      _$routeInterestInputPlanEnum_monthly;

  static Serializer<RouteInterestInputPlanEnum> get serializer =>
      _$routeInterestInputPlanEnumSerializer;

  const RouteInterestInputPlanEnum._(String name) : super(name);

  static BuiltSet<RouteInterestInputPlanEnum> get values =>
      _$routeInterestInputPlanEnumValues;
  static RouteInterestInputPlanEnum valueOf(String name) =>
      _$routeInterestInputPlanEnumValueOf(name);
}
