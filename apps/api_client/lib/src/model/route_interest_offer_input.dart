//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/commute_leg.dart';
import 'package:trotxi_api_client/src/model/standby_offer_input.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'route_interest_offer_input.g.dart';

/// RouteInterestOfferInput
///
/// Properties:
/// * [routeId]
/// * [legs]
/// * [offer]
@BuiltValue()
abstract class RouteInterestOfferInput
    implements Built<RouteInterestOfferInput, RouteInterestOfferInputBuilder> {
  @BuiltValueField(wireName: r'routeId')
  String get routeId;

  @BuiltValueField(wireName: r'legs')
  BuiltList<CommuteLeg> get legs;

  @BuiltValueField(wireName: r'offer')
  StandbyOfferInput get offer;

  RouteInterestOfferInput._();

  factory RouteInterestOfferInput(
          [void updates(RouteInterestOfferInputBuilder b)]) =
      _$RouteInterestOfferInput;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(RouteInterestOfferInputBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<RouteInterestOfferInput> get serializer =>
      _$RouteInterestOfferInputSerializer();
}

class _$RouteInterestOfferInputSerializer
    implements PrimitiveSerializer<RouteInterestOfferInput> {
  @override
  final Iterable<Type> types = const [
    RouteInterestOfferInput,
    _$RouteInterestOfferInput
  ];

  @override
  final String wireName = r'RouteInterestOfferInput';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    RouteInterestOfferInput object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'routeId';
    yield serializers.serialize(
      object.routeId,
      specifiedType: const FullType(String),
    );
    yield r'legs';
    yield serializers.serialize(
      object.legs,
      specifiedType: const FullType(BuiltList, [FullType(CommuteLeg)]),
    );
    yield r'offer';
    yield serializers.serialize(
      object.offer,
      specifiedType: const FullType(StandbyOfferInput),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    RouteInterestOfferInput object, {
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
    required RouteInterestOfferInputBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'routeId':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.routeId = valueDes;
          break;
        case r'legs':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(BuiltList, [FullType(CommuteLeg)]),
          ) as BuiltList<CommuteLeg>;
          result.legs.replace(valueDes);
          break;
        case r'offer':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(StandbyOfferInput),
          ) as StandbyOfferInput;
          result.offer.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  RouteInterestOfferInput deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = RouteInterestOfferInputBuilder();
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
