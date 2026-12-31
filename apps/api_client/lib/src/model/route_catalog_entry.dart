//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/pattern.dart';
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/route.dart';
import 'package:trotxi_api_client/src/model/pattern_version.dart';
import 'package:trotxi_api_client/src/model/schedule.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'route_catalog_entry.g.dart';

/// A current route with its open departures and exactly the patterns and versions those departures name.
///
/// Properties:
/// * [route]
/// * [patterns]
/// * [versions]
/// * [schedules]
@BuiltValue()
abstract class RouteCatalogEntry
    implements Built<RouteCatalogEntry, RouteCatalogEntryBuilder> {
  @BuiltValueField(wireName: r'route')
  Route get route;

  @BuiltValueField(wireName: r'patterns')
  BuiltList<Pattern> get patterns;

  @BuiltValueField(wireName: r'versions')
  BuiltList<PatternVersion> get versions;

  @BuiltValueField(wireName: r'schedules')
  BuiltList<Schedule> get schedules;

  RouteCatalogEntry._();

  factory RouteCatalogEntry([void updates(RouteCatalogEntryBuilder b)]) =
      _$RouteCatalogEntry;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(RouteCatalogEntryBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<RouteCatalogEntry> get serializer =>
      _$RouteCatalogEntrySerializer();
}

class _$RouteCatalogEntrySerializer
    implements PrimitiveSerializer<RouteCatalogEntry> {
  @override
  final Iterable<Type> types = const [RouteCatalogEntry, _$RouteCatalogEntry];

  @override
  final String wireName = r'RouteCatalogEntry';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    RouteCatalogEntry object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'route';
    yield serializers.serialize(
      object.route,
      specifiedType: const FullType(Route),
    );
    yield r'patterns';
    yield serializers.serialize(
      object.patterns,
      specifiedType: const FullType(BuiltList, [FullType(Pattern)]),
    );
    yield r'versions';
    yield serializers.serialize(
      object.versions,
      specifiedType: const FullType(BuiltList, [FullType(PatternVersion)]),
    );
    yield r'schedules';
    yield serializers.serialize(
      object.schedules,
      specifiedType: const FullType(BuiltList, [FullType(Schedule)]),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    RouteCatalogEntry object, {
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
    required RouteCatalogEntryBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'route':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(Route),
          ) as Route;
          result.route.replace(valueDes);
          break;
        case r'patterns':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(BuiltList, [FullType(Pattern)]),
          ) as BuiltList<Pattern>;
          result.patterns.replace(valueDes);
          break;
        case r'versions':
          final valueDes = serializers.deserialize(
            value,
            specifiedType:
                const FullType(BuiltList, [FullType(PatternVersion)]),
          ) as BuiltList<PatternVersion>;
          result.versions.replace(valueDes);
          break;
        case r'schedules':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(BuiltList, [FullType(Schedule)]),
          ) as BuiltList<Schedule>;
          result.schedules.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  RouteCatalogEntry deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = RouteCatalogEntryBuilder();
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
