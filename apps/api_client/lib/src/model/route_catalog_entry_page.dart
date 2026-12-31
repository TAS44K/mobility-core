//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/commute_request_page_page.dart';
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/route_catalog_entry.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'route_catalog_entry_page.g.dart';

/// RouteCatalogEntryPage
///
/// Properties:
/// * [data]
/// * [page]
@BuiltValue()
abstract class RouteCatalogEntryPage
    implements Built<RouteCatalogEntryPage, RouteCatalogEntryPageBuilder> {
  @BuiltValueField(wireName: r'data')
  BuiltList<RouteCatalogEntry> get data;

  @BuiltValueField(wireName: r'page')
  CommuteRequestPagePage get page;

  RouteCatalogEntryPage._();

  factory RouteCatalogEntryPage(
      [void updates(RouteCatalogEntryPageBuilder b)]) = _$RouteCatalogEntryPage;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(RouteCatalogEntryPageBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<RouteCatalogEntryPage> get serializer =>
      _$RouteCatalogEntryPageSerializer();
}

class _$RouteCatalogEntryPageSerializer
    implements PrimitiveSerializer<RouteCatalogEntryPage> {
  @override
  final Iterable<Type> types = const [
    RouteCatalogEntryPage,
    _$RouteCatalogEntryPage
  ];

  @override
  final String wireName = r'RouteCatalogEntryPage';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    RouteCatalogEntryPage object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(BuiltList, [FullType(RouteCatalogEntry)]),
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
    RouteCatalogEntryPage object, {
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
    required RouteCatalogEntryPageBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType:
                const FullType(BuiltList, [FullType(RouteCatalogEntry)]),
          ) as BuiltList<RouteCatalogEntry>;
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
  RouteCatalogEntryPage deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = RouteCatalogEntryPageBuilder();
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
