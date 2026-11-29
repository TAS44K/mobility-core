//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:built_collection/built_collection.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'trip_share_access.g.dart';

/// TripShareAccess
///
/// Properties:
/// * [id]
/// * [recipientName]
/// * [recipientHint]
/// * [editToken]
/// * [state]
/// * [approvedAt]
/// * [decidedAt]
/// * [createdAt]
/// * [updatedAt]
/// * [version]
@BuiltValue()
abstract class TripShareAccess
    implements Built<TripShareAccess, TripShareAccessBuilder> {
  @BuiltValueField(wireName: r'id')
  String get id;

  @BuiltValueField(wireName: r'recipientName')
  String get recipientName;

  @BuiltValueField(wireName: r'recipientHint')
  String get recipientHint;

  @BuiltValueField(wireName: r'editToken')
  String get editToken;

  @BuiltValueField(wireName: r'state')
  TripShareAccessStateEnum get state;
  // enum stateEnum {  pending,  approved,  declined,  revoked,  withdrawn,  };

  @BuiltValueField(wireName: r'approvedAt')
  DateTime? get approvedAt;

  @BuiltValueField(wireName: r'decidedAt')
  DateTime? get decidedAt;

  @BuiltValueField(wireName: r'createdAt')
  DateTime get createdAt;

  @BuiltValueField(wireName: r'updatedAt')
  DateTime get updatedAt;

  @BuiltValueField(wireName: r'version')
  int get version;

  TripShareAccess._();

  factory TripShareAccess([void updates(TripShareAccessBuilder b)]) =
      _$TripShareAccess;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(TripShareAccessBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<TripShareAccess> get serializer =>
      _$TripShareAccessSerializer();
}

class _$TripShareAccessSerializer
    implements PrimitiveSerializer<TripShareAccess> {
  @override
  final Iterable<Type> types = const [TripShareAccess, _$TripShareAccess];

  @override
  final String wireName = r'TripShareAccess';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    TripShareAccess object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'id';
    yield serializers.serialize(
      object.id,
      specifiedType: const FullType(String),
    );
    yield r'recipientName';
    yield serializers.serialize(
      object.recipientName,
      specifiedType: const FullType(String),
    );
    yield r'recipientHint';
    yield serializers.serialize(
      object.recipientHint,
      specifiedType: const FullType(String),
    );
    yield r'editToken';
    yield serializers.serialize(
      object.editToken,
      specifiedType: const FullType(String),
    );
    yield r'state';
    yield serializers.serialize(
      object.state,
      specifiedType: const FullType(TripShareAccessStateEnum),
    );
    yield r'approvedAt';
    yield object.approvedAt == null
        ? null
        : serializers.serialize(
            object.approvedAt,
            specifiedType: const FullType.nullable(DateTime),
          );
    yield r'decidedAt';
    yield object.decidedAt == null
        ? null
        : serializers.serialize(
            object.decidedAt,
            specifiedType: const FullType.nullable(DateTime),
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
    TripShareAccess object, {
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
    required TripShareAccessBuilder result,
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
        case r'recipientName':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.recipientName = valueDes;
          break;
        case r'recipientHint':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.recipientHint = valueDes;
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
            specifiedType: const FullType(TripShareAccessStateEnum),
          ) as TripShareAccessStateEnum;
          result.state = valueDes;
          break;
        case r'approvedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.approvedAt = valueDes;
          break;
        case r'decidedAt':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(DateTime),
          ) as DateTime?;
          if (valueDes == null) continue;
          result.decidedAt = valueDes;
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
  TripShareAccess deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = TripShareAccessBuilder();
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

class TripShareAccessStateEnum extends EnumClass {
  @BuiltValueEnumConst(wireName: r'pending')
  static const TripShareAccessStateEnum pending =
      _$tripShareAccessStateEnum_pending;
  @BuiltValueEnumConst(wireName: r'approved')
  static const TripShareAccessStateEnum approved =
      _$tripShareAccessStateEnum_approved;
  @BuiltValueEnumConst(wireName: r'declined')
  static const TripShareAccessStateEnum declined =
      _$tripShareAccessStateEnum_declined;
  @BuiltValueEnumConst(wireName: r'revoked')
  static const TripShareAccessStateEnum revoked =
      _$tripShareAccessStateEnum_revoked;
  @BuiltValueEnumConst(wireName: r'withdrawn')
  static const TripShareAccessStateEnum withdrawn =
      _$tripShareAccessStateEnum_withdrawn;

  static Serializer<TripShareAccessStateEnum> get serializer =>
      _$tripShareAccessStateEnumSerializer;

  const TripShareAccessStateEnum._(String name) : super(name);

  static BuiltSet<TripShareAccessStateEnum> get values =>
      _$tripShareAccessStateEnumValues;
  static TripShareAccessStateEnum valueOf(String name) =>
      _$tripShareAccessStateEnumValueOf(name);
}
