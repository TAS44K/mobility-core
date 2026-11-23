import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:trotxi_map/trotxi_map.dart';

/// Public reference geography only. Trip data and GPS never enter this cache.
class BundledBasemap {
  const BundledBasemap({required this.style, required this.bounds});
  final TrotxiMapStyle style;

  /// West, south, east, north. A route outside this area uses online styles.
  final List<double> bounds;

  bool covers(Iterable<LatLng> points) => points.every(
    (p) =>
        p.longitude >= bounds[0] &&
        p.longitude <= bounds[2] &&
        p.latitude >= bounds[1] &&
        p.latitude <= bounds[3],
  );

  static const assetRoot = 'assets/maps/greater-accra';

  /// Copy the reviewed bundle to native-readable private files once per version.
  /// Native PMTiles/glyph readers consume file URIs, not Flutter asset keys.
  static Future<BundledBasemap> prepare({
    AssetBundle? assets,
    Future<Directory> Function()? supportDirectory,
  }) async {
    final source = assets ?? rootBundle;
    final manifest =
        jsonDecode(await source.loadString('$assetRoot/manifest.json'))
            as Map<String, dynamic>;
    final id = manifest['bundleId'] as String;
    final bounds = (manifest['bounds'] as List)
        .cast<num>()
        .map((n) => n.toDouble())
        .toList();
    final files = manifest['files'] as Map<String, dynamic>;
    if (manifest['schemaVersion'] != 1 ||
        !RegExp(r'^[a-f0-9]{64}$').hasMatch(id) ||
        bounds.length != 4 ||
        bounds.any((n) => !n.isFinite) ||
        bounds[0] >= bounds[2] ||
        bounds[1] >= bounds[3] ||
        files.length > 32 ||
        !files.keys.toSet().containsAll({
          'basemap.pmtiles',
          'style.light.json',
          'style.dark.json',
        })) {
      throw const FormatException('Invalid bundled basemap manifest');
    }
    final parent = await (supportDirectory ?? getApplicationSupportDirectory)();
    final base = Directory('${parent.path}/driver-basemaps');
    final directory = Directory('${base.path}/$id');
    await directory.create(recursive: true);
    var total = 0;
    for (final entry in files.entries) {
      final name = entry.key;
      final spec = entry.value as Map<String, dynamic>;
      final length = spec['bytes'] as int;
      final digest = spec['sha256'] as String;
      total += length;
      if (name.startsWith('/') ||
          name.split('/').any((p) => p.isEmpty || p == '.' || p == '..') ||
          !RegExp(r'^[A-Za-z0-9 _./-]+$').hasMatch(name) ||
          length <= 0 ||
          length > 32 * 1024 * 1024 ||
          total > 40 * 1024 * 1024 ||
          !RegExp(r'^[a-f0-9]{64}$').hasMatch(digest)) {
        throw const FormatException('Invalid bundled basemap file');
      }
      final file = File('${directory.path}/$name');
      if (await file.exists() &&
          await file.length() == length &&
          (await sha256.bind(file.openRead()).first).toString() == digest) {
        continue;
      }
      final data = await source.load('$assetRoot/$name');
      final bytes = data.buffer.asUint8List(
        data.offsetInBytes,
        data.lengthInBytes,
      );
      if (bytes.length != length ||
          sha256.convert(bytes).toString() != digest) {
        throw const FormatException('Bundled basemap integrity check failed');
      }
      await file.parent.create(recursive: true);
      final temporary = File('${file.path}.tmp');
      await temporary.writeAsBytes(bytes, flush: true);
      await temporary.rename(file.path);
    }
    final resolved = <String, String>{};
    for (final theme in ['light', 'dark']) {
      final style =
          jsonDecode(
                await File(
                  '${directory.path}/style.$theme.json',
                ).readAsString(),
              )
              as Map<String, dynamic>;
      final sources = style['sources'] as Map<String, dynamic>;
      if (style['sprite'] != null ||
          style['glyphs'] != 'fonts/{fontstack}/{range}.pbf' ||
          sources.keys.join() != 'openmaptiles' ||
          sources['openmaptiles']['url'] != 'pmtiles://basemap.pmtiles') {
        throw const FormatException(
          'Offline style contains unreviewed resources',
        );
      }
      sources['openmaptiles']['url'] =
          'pmtiles://${File('${directory.path}/basemap.pmtiles').uri}';
      style['glyphs'] =
          '${Directory('${directory.path}/fonts').uri}{fontstack}/{range}.pbf';
      // The Flutter plugin treats non-HTTP style paths as asset names on
      // Android. Supply JSON directly; tile/glyph readers use absolute files.
      resolved[theme] = jsonEncode(style);
    }
    // An app update replaces the snapshot. Keep storage bounded to this bundle.
    await for (final old in base.list(followLinks: false)) {
      final name = old.uri.pathSegments.where((s) => s.isNotEmpty).last;
      if (old is Directory &&
          name != id &&
          RegExp(r'^[a-f0-9]{64}$').hasMatch(name)) {
        try {
          await old.delete(recursive: true);
        } on FileSystemException {
          /* A stale cache must not hide a ready map. */
        }
      }
    }
    return BundledBasemap(
      style: TrotxiMapStyle(
        lightUrl: resolved['light'],
        darkUrl: resolved['dark'],
        attribution: manifest['attribution'] as String,
      ),
      bounds: bounds,
    );
  }
}
