//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:trotxi_api_client/src/model/trip_share_access.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'trip_share.g.dart';

/// TripShare
///
/// Properties:
/// * [id]
/// * [reservationId]
/// * [shareUrl]
/// * [editToken]
/// * [state]
/// * [expiresAt]
/// * [revokedAt]
/// * [requests]
/// * [createdAt]
/// * [updatedAt]
/// * [version]
@BuiltValue()
abstract class TripShare implements Built<TripShare, TripShareBuilder> {
  @BuiltValueField(wireName: r'id')
  String get id;

  @BuiltValueField(wireName: r'reservationId')
  String get reservationId;

  @BuiltValueField(wireName: r'shareUrl')
  String? get shareUrl;

  @BuiltValueField(wireName: r'editToken')
  String get editToken;

  @BuiltValueField(wireName: r'state')
  TripShareStateEnum get state;
  // enum stateEnum {  active,  revoked,  expired,  ended,  };

  @BuiltValueField(wireName: r'expiresAt')
  DateTime get expiresAt;

  @BuiltValueField(wireName: r'revokedAt')
  DateTime? get revokedAt;

  @BuiltValueField(wireName: r'requests')
  BuiltList<TripShareAccess> get requests;

  @BuiltValueField(wireName: r'createdAt')
  DateTime get createdAt;

  @BuiltValueField(wireName: r'updatedAt')
  DateTime get updatedAt;

  @BuiltValueField(wireName: r'version')
  int get version;

  TripShare._();

  factory TripShare([void updates(TripShareBuilder b)]) = _$TripShare;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(TripShareBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<TripShare> get serializer => _$TripShareSerializer();
}

class _$TripShareSerializer implements PrimitiveSerializer<TripShare> {
  @override
  final Iterable<Type> types = const [TripShare, _$TripShare];

  @override
  final String wireName = r'TripShare';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    TripShare object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'id';
    yield serializers.serialize(
      object.id,
      specifiedType: const FullType(String),
    );
    yield r'reservationId';
    yield serializers.serialize(
      object.reservationId,
      specifiedType: const FullType(String),
    );
    yield r'shareUrl';
    yield object.shareUrl == null
        ? null
        : serializers.serialize(
            object.shareUrl,
            specifiedType: const FullType.nullable(String),
          );
    yield r'editToken';
    yield serializers.serialize(
      object.editToken,
      specifiedType: const FullType(String),
    );
    yield r'state';
    yield serializers.serialize(
      object.state,
      specifiedType: const FullType(TripShareStateEnum),
    );
    yield r'expiresAt';
    yield serializers.serialize(
      object.expiresAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'revokedAt';
    yield object.revokedAt == null
        ? null
        : serializers.serialize(
            object.revokedAt,
            specifiedType: const FullType.nullable(DateTime),
          );
    yield r'requests';
    yield serializers.serialize(
      object.requests,
      specifiedType: const FullType(BuiltList, [FullType(TripShareAccess)]),
    );
    yield r'createdAt';
    yield serializers.serialize(
      object.createdAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'updatedAt';
    yield serializers.serialize(
      object.updatedAt,
      specifiedType: const FullType(DateTime),
    );
    yield r'version';
    yield serializers.serialize(
      object.version,
      specifiedType: const FullType(int),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    TripShare object, {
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
    required TripShareBuilder result,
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
        case r'reservationId':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.reservationId = valueDes;
          break;
        case r'shareUrl':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(String),
          ) as String?;
          if (valueDes == null) continue;
          result.shareUrl = valueDes;
          break;
        case r'editToken':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.editToken = valueDes;
          break;
        case r'state':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(TripShareStateEnum),
          ) as TripShareStateEnum;
          result.state = valueDes;
          break;
        case r'expiresAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.expiresAt = valueDes;
          break;
        case r'revokedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.revokedAt = valueDes;
          break;
        case r'requests':
          final valueDes = serializers.deserialize(
            value,
            specifiedType:
                const FullType(BuiltList, [FullType(TripShareAccess)]),
          ) as BuiltList<TripShareAccess>;
          result.requests.replace(valueDes);
          break;
        case r'createdAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.createdAt = valueDes;
          break;
        case r'updatedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(DateTime),
          ) as DateTime;
          result.updatedAt = valueDes;
          break;
        case r'version':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(int),
          ) as int;
          result.version = valueDes;
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  TripShare deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = TripShareBuilder();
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

class TripShareStateEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'active')
  static const TripShareStateEnum active = _$tripShareStateEnum_active;
  @BuiltValueEnumConst(wireName: r'revoked')
  static const TripShareStateEnum revoked = _$tripShareStateEnum_revoked;
  @BuiltValueEnumConst(wireName: r'expired')
  static const TripShareStateEnum expired = _$tripShareStateEnum_expired;
  @BuiltValueEnumConst(wireName: r'ended')
  static const TripShareStateEnum ended = _$tripShareStateEnum_ended;

  static Serializer<TripShareStateEnum> get serializer =>
      _$tripShareStateEnumSerializer;

  const TripShareStateEnum._(String name) : super(name);

  static BuiltSet<TripShareStateEnum> get values => _$tripShareStateEnumValues;
  static TripShareStateEnum valueOf(String name) =>
      _$tripShareStateEnumValueOf(name);
}
