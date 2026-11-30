import 'dart:math' as math;
import 'dart:ui' show Size;

import 'package:maplibre_gl/maplibre_gl.dart';

/// Calculates the route camera in Dart instead of relying on MapLibre's native
/// iOS bounds fitting while the platform view is still settling.
CameraPosition routeCamera(
  List<LatLng> points,
  Size viewport, {
  double padding = 28,
}) {
  assert(points.isNotEmpty);
  var south = points.first.latitude,
      north = south,
      west = points.first.longitude,
      east = west;
  for (final point in points.skip(1)) {
    if (point.latitude < south) south = point.latitude;
    if (point.latitude > north) north = point.latitude;
    if (point.longitude < west) west = point.longitude;
    if (point.longitude > east) east = point.longitude;
  }

  // Give a single point and very short corridors a little breathing room.
  south -= .001;
  north += .001;
  west -= .001;
  east += .001;

  double worldY(double latitude) {
    final radians = latitude.clamp(-85.0511, 85.0511) * math.pi / 180;
    final sine = math.sin(radians).clamp(-.9999, .9999);
    return .5 - math.log((1 + sine) / (1 - sine)) / (4 * math.pi);
  }

  final longitudeFraction = (east - west).abs() / 360;
  final latitudeFraction = (worldY(north) - worldY(south)).abs();
  final width = math.max(1.0, viewport.width - padding * 2);
  final height = math.max(1.0, viewport.height - padding * 2);
  // MapLibre measures zoom against a 512px world at zoom zero.
  double zoomFor(double pixels, double fraction) =>
      fraction <= 0 ? 16 : math.log(pixels / 512 / fraction) / math.ln2;
  final zoom = math
      .min(zoomFor(width, longitudeFraction), zoomFor(height, latitudeFraction))
      .clamp(1.0, 16.0)
      .toDouble();

  return CameraPosition(
    target: LatLng((south + north) / 2, (west + east) / 2),
    zoom: zoom,
  );
}
