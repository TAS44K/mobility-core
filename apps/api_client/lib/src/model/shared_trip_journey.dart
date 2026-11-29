//
// AUTO-GENERATED FILE, DO NOT MODIFY!
//

// ignore_for_file: unused_element
import 'package:trotxi_api_client/src/model/reservation_detail_pickup_stop.dart';
import 'package:trotxi_api_client/src/model/live_trip.dart';
import 'package:built_value/built_value.dart';
import 'package:built_value/serializer.dart';

part 'shared_trip_journey.g.dart';

/// SharedTripJourney
///
/// Properties:
/// * [routeName]
/// * [ownerName]
/// * [vehiclePlate]
/// * [pickupStop]
/// * [dropoffStop]
/// * [live]
@BuiltValue()
abstract class SharedTripJourney
    implements Built<SharedTripJourney, SharedTripJourneyBuilder> {
  @BuiltValueField(wireName: r'routeName')
  String get routeName;

  @BuiltValueField(wireName: r'ownerName')
  String get ownerName;

  @BuiltValueField(wireName: r'vehiclePlate')
  String? get vehiclePlate;

  @BuiltValueField(wireName: r'pickupStop')
  ReservationDetailPickupStop? get pickupStop;

  @BuiltValueField(wireName: r'dropoffStop')
  ReservationDetailPickupStop? get dropoffStop;

  @BuiltValueField(wireName: r'live')
  LiveTrip get live;

  SharedTripJourney._();

  factory SharedTripJourney([void updates(SharedTripJourneyBuilder b)]) =
      _$SharedTripJourney;

  @BuiltValueHook(initializeBuilder: true)
  static void _defaults(SharedTripJourneyBuilder b) => b;

  @BuiltValueSerializer(custom: true)
  static Serializer<SharedTripJourney> get serializer =>
      _$SharedTripJourneySerializer();
}

class _$SharedTripJourneySerializer
    implements PrimitiveSerializer<SharedTripJourney> {
  @override
  final Iterable<Type> types = const [SharedTripJourney, _$SharedTripJourney];

  @override
  final String wireName = r'SharedTripJourney';

  Iterable<Object?> _serializeProperties(
    Serializers serializers,
    SharedTripJourney object, {
    FullType specifiedType = FullType.unspecified,
  }) sync* {
    yield r'routeName';
    yield serializers.serialize(
      object.routeName,
      specifiedType: const FullType(String),
    );
    yield r'ownerName';
    yield serializers.serialize(
      object.ownerName,
      specifiedType: const FullType(String),
    );
    yield r'vehiclePlate';
    yield object.vehiclePlate == null
        ? null
        : serializers.serialize(
            object.vehiclePlate,
            specifiedType: const FullType.nullable(String),
          );
    yield r'pickupStop';
    yield object.pickupStop == null
        ? null
        : serializers.serialize(
            object.pickupStop,
            specifiedType: const FullType.nullable(ReservationDetailPickupStop),
          );
    yield r'dropoffStop';
    yield object.dropoffStop == null
        ? null
        : serializers.serialize(
            object.dropoffStop,
            specifiedType: const FullType.nullable(ReservationDetailPickupStop),
          );
    yield r'live';
    yield serializers.serialize(
      object.live,
      specifiedType: const FullType(LiveTrip),
    );
  }

  @override
  Object serialize(
    Serializers serializers,
    SharedTripJourney object, {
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
    required SharedTripJourneyBuilder result,
    required List<Object?> unhandled,
  }) {
    for (var i = 0; i < serializedList.length; i += 2) {
      final key = serializedList[i] as String;
      final value = serializedList[i + 1];
      switch (key) {
        case r'routeName':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.routeName = valueDes;
          break;
        case r'ownerName':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(String),
          ) as String;
          result.ownerName = valueDes;
          break;
        case r'vehiclePlate':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(String),
          ) as String?;
          if (valueDes == null) continue;
          result.vehiclePlate = valueDes;
          break;
        case r'pickupStop':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(ReservationDetailPickupStop),
          ) as ReservationDetailPickupStop?;
          if (valueDes == null) continue;
          result.pickupStop.replace(valueDes);
          break;
        case r'dropoffStop':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType.nullable(ReservationDetailPickupStop),
          ) as ReservationDetailPickupStop?;
          if (valueDes == null) continue;
          result.dropoffStop.replace(valueDes);
          break;
        case r'live':
          final valueDes = serializers.deserialize(
            value,
            specifiedType: const FullType(LiveTrip),
          ) as LiveTrip;
          result.live.replace(valueDes);
          break;
        default:
          unhandled.add(key);
          unhandled.add(value);
          break;
      }
    }
  }

  @override
  SharedTripJourney deserialize(
    Serializers serializers,
    Object serialized, {
    FullType specifiedType = FullType.unspecified,
  }) {
    final result = SharedTripJourneyBuilder();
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
