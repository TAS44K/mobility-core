//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/notification_unread_count.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'notification_unread_count_response.g.dart';

/// NotificationUnreadCountResponse
///
/// Properties:
/// * [data]
@BuiltValue()
abstract class NotificationUnreadCountResponse
    implements
        Built<NotificationUnreadCountResponse,
            NotificationUnreadCountResponseBuilder> {
  @BuiltValueField(wireName: r'data')
  NotificationUnreadCount get data;

  NotificationUnreadCountResponse._();

  factory NotificationUnreadCountResponse(
          [void updates(NotificationUnreadCountResponseBuilder b)]) =
      _$NotificationUnreadCountResponse;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(NotificationUnreadCountResponseBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<NotificationUnreadCountResponse> get serializer =>
      _$NotificationUnreadCountResponseSerializer();
}

class _$NotificationUnreadCountResponseSerializer
    implements PrimitiveSerializer<NotificationUnreadCountResponse> {
  @override
  final Iterable<Type> types = const [
    NotificationUnreadCountResponse,
    _$NotificationUnreadCountResponse
  ];

  @override
  final String wireName = r'NotificationUnreadCountResponse';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    NotificationUnreadCountResponse object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'data';
    yield serializers.serialize(
      object.data,
      specifiedType: const FullType(NotificationUnreadCount),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    NotificationUnreadCountResponse object, {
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
    required NotificationUnreadCountResponseBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'data':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(NotificationUnreadCount),
          ) as NotificationUnreadCount;
          result.data.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  NotificationUnreadCountResponse deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = NotificationUnreadCountResponseBuilder();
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
