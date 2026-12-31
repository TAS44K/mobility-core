import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/commuter_trip_tracking.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/trip_map_canvas.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_map/trotxi_map.dart';

import 'home_parity_test.dart' show parityFixture, parityLive, parityStops;

class _Camera extends Fake implements MapLibreMapController {
  final moves = <CameraUpdate>[];

  @override
  Future<void> addImage(
    String name,
    Uint8List bytes, [
    bool sdf = false,
  ]) async {}

  @override
  Future<void> setSymbolIconAllowOverlap(bool enable) async {}

  @override
  Future<void> clearLines() async {}

  @override
  Future<void> clearCircles() async {}

  @override
  Future<Circle> addCircle(
    CircleOptions options, [
    Map<String, dynamic>? data,
  ]) async => Circle('stop', options, data);

  @override
  Future<bool?> animateCamera(
    CameraUpdate cameraUpdate, {
    Duration? duration,
  }) async {
    moves.add(cameraUpdate);
    return true;
  }
}

void main() {
  testWidgets('late stops reframe a position-only map exactly once', (
    tester,
  ) async {
    final f = parityFixture('in-trip');
    addTearDown(f.api.dispose);
    final codec = f.transport.serializers;
    final stops = parityStops()
        .map((s) => codec.deserializeWith(wire.StopOccurrence.serializer, s)!)
        .toList();
    final map = _Camera();
    Future<void> show({required bool hasStops, bool moved = false}) async {
      final live = codec.deserializeWith(
        wire.LiveTrip.serializer,
        parityLive('in-trip', far: moved),
      )!;
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: TripMapCanvas(
              style: TrotxiMapStyle.none,
              snapshot: CommuterTripSnapshot(
                trip: live.trip,
                live: live,
                elapsed: () => Duration.zero,
                stops: hasStops ? stops : const [],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    await show(hasStops: false);
    final view = tester.widget<TrotxiMapView>(find.byType(TrotxiMapView));
    view.onMapReady!(map);
    view.onStyleReloaded!(map);
    await tester.pumpAndSettle();
    expect(map.moves, hasLength(1));
    await show(hasStops: true);
    expect(map.moves, hasLength(2));
    expect(map.moves.last.toJson(), isNot(equals(map.moves.first.toJson())));
    await show(hasStops: true, moved: true);
    expect(map.moves, hasLength(2));
  });
}
