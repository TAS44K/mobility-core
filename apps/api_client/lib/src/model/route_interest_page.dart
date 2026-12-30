//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/commute_request_page_page.dart';
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/route_interest.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'route_interest_page.g.dart';

/// RouteInterestPage
///
/// Properties:
/// * [data]
/// * [page]
@BuiltValue()
abstract class RouteInterestPage
    implements Built<RouteInterestPage, RouteInterestPageBuilder> {
  @BuiltValueField(wireName: r'data')
  BuiltList<RouteInterest> get data;

  @BuiltValueField(wireName: r'page')
  CommuteRequestPagePage get page;

  RouteInterestPage._();

  factory RouteInterestPage([void updates(RouteInterestPageBuilder b)]) =
      _$RouteInterestPage;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(RouteInterestPageBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<RouteInterestPage> get serializer =>
      _$RouteInterestPageSerializer();
}

class _$RouteInterestPageSerializer
    implements PrimitiveSerializer<RouteInterestPage> {
  @override
  final Iterable<Type> types = const [RouteInterestPage, _$RouteInterestPage];

  @override
  final String wireName = r'RouteInterestPage';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    RouteInterestPage object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(BuiltList, [FullType(RouteInterest)]),
    );
    yield r'page';
    yield serializers.serialize(
      object.page,
      specifiedType: const FullType(CommuteRequestPagePage),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    RouteInterestPage object, {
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
    required RouteInterestPageBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(BuiltList, [FullType(RouteInterest)]),
          ) as BuiltList<RouteInterest>;
          result.data.replace(valueDes);
          break;
        case r'page':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(CommuteRequestPagePage),
          ) as CommuteRequestPagePage;
          result.page.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  RouteInterestPage deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = RouteInterestPageBuilder();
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
