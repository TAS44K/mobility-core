import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_driver/data/bundled_basemap.dart';
import 'package:trotxi_driver/data/config_repository.dart';
import 'package:trotxi_driver/core/state/config_controller.dart';
import 'package:trotxi_map/trotxi_map.dart';

class _Assets extends CachingAssetBundle {
  final Map<String, List<int>> files = {};
  int archiveReads = 0;
  _Assets({bool corrupt = false, bool escape = false}) {
    final style = {
      'version': 8,
      'sources': {
        'openmaptiles': {'type': 'vector', 'url': 'pmtiles://basemap.pmtiles'},
      },
      'glyphs': 'fonts/{fontstack}/{range}.pbf',
      'layers': [],
    };
    final payload = <String, List<int>>{
      'basemap.pmtiles': utf8.encode('synthetic archive'),
      'style.light.json': utf8.encode(jsonEncode(style)),
      'style.dark.json': utf8.encode(jsonEncode(style)),
    };
    if (escape) payload['../outside'] = [1];
    final manifest = {
      'schemaVersion': 1,
      'bundleId': 'a' * 64,
      'bounds': [-.65, 5.35, .25, 6.05],
      'attribution': '© OpenStreetMap contributors · © OpenMapTiles',
      'files': {
        for (final e in payload.entries)
          e.key: {
            'bytes': e.value.length,
            'sha256': sha256.convert(e.value).toString(),
          },
      },
    };
    files['${BundledBasemap.assetRoot}/manifest.json'] = utf8.encode(
      jsonEncode(manifest),
    );
    for (final e in payload.entries) {
      files['${BundledBasemap.assetRoot}/${e.key}'] = e.value;
    }
    if (corrupt) files['${BundledBasemap.assetRoot}/basemap.pmtiles'] = [0];
  }
  @override
  Future<ByteData> load(String key) async {
    if (key.endsWith('/basemap.pmtiles')) archiveReads++;
    return ByteData.sublistView(Uint8List.fromList(files[key]!));
  }
}

class _Config implements ConfigRepository {
  final Completer<AppConfig> result = Completer();
  @override
  Future<AppConfig?> cached() async => null;
  @override
  Future<AppConfig> load() => result.future;
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}

const _online = TrotxiMapStyle(
  lightUrl: 'https://tiles.example.test/light',
  darkUrl: 'https://tiles.example.test/dark',
  attribution: '© OpenStreetMap',
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late Directory directory;
  setUp(() async {
    directory = await Directory.systemTemp.createTemp('trotxi maps ');
  });
  tearDown(() async {
    await directory.delete(recursive: true);
  });

  test(
    'real bundled tiles, styles and fonts install with only local resource URLs',
    () async {
      final map = await BundledBasemap.prepare(
        supportDirectory: () async => directory,
      );
      for (final styleUrl in [map.style.lightUrl!, map.style.darkUrl!]) {
        final style = jsonDecode(styleUrl) as Map;
        final tileUrl = style['sources']['openmaptiles']['url'] as String;
        expect(tileUrl, startsWith('pmtiles://file:///'));
        expect(
          await File.fromUri(
            Uri.parse(tileUrl.substring('pmtiles://'.length)),
          ).length(),
          greaterThan(18000000),
        );
        final glyph = (style['glyphs'] as String)
            .replaceAll('{fontstack}', 'Noto%20Sans%20Regular')
            .replaceAll('{range}', '0-255');
        expect(Uri.parse(glyph).scheme, 'file');
        expect(await File.fromUri(Uri.parse(glyph)).exists(), isTrue);
      }
      expect(map.covers([const LatLng(5.67, -.16)]), isTrue);
      expect(map.covers([const LatLng(6.69, -1.62)]), isFalse);
      expect(map.style.attribution, contains('OpenStreetMap'));
    },
  );
  test(
    'verified files are reused; corrupted copies are repaired and old versions removed',
    () async {
      final assets = _Assets();
      final first = await BundledBasemap.prepare(
        assets: assets,
        supportDirectory: () async => directory,
      );
      await BundledBasemap.prepare(
        assets: assets,
        supportDirectory: () async => directory,
      );
      expect(assets.archiveReads, 1);
      final style = jsonDecode(first.style.lightUrl!) as Map;
      final archive = File.fromUri(
        Uri.parse(
          (style['sources']['openmaptiles']['url'] as String).substring(
            'pmtiles://'.length,
          ),
        ),
      );
      await archive.writeAsString('broken');
      final old = Directory('${directory.path}/driver-basemaps/${'b' * 64}');
      await old.create();
      await BundledBasemap.prepare(
        assets: assets,
        supportDirectory: () async => directory,
      );
      expect(assets.archiveReads, 2);
      expect(await archive.readAsString(), 'synthetic archive');
      expect(await old.exists(), isFalse);
    },
  );
  test(
    'truncated assets and paths escaping the map directory are refused',
    () async {
      for (final assets in [_Assets(corrupt: true), _Assets(escape: true)]) {
        // Separate directories prevent a previous good cache masking corrupt input.
        final target = await Directory(
          '${directory.path}/${assets.hashCode}',
        ).create();
        await expectLater(
          BundledBasemap.prepare(
            assets: assets,
            supportDirectory: () async => target,
          ),
          throwsFormatException,
        );
      }
      expect(
        await File('${directory.path}/driver-basemaps/outside').exists(),
        isFalse,
      );
    },
  );
  test(
    'offline map does not wait for bootstrap and survives failed refresh; other regions stay online',
    () async {
      final config = _Config();
      final map = await BundledBasemap.prepare(
        assets: _Assets(),
        supportDirectory: () async => directory,
      );
      var copies = 0;
      final controller = ConfigController(
        config: config,
        bundledMap: () async {
          copies++;
          return map;
        },
      );
      final load = controller.load();
      await Future.wait([
        controller.prepareOfflineMap(),
        controller.prepareOfflineMap(),
      ]);
      expect(copies, 1);
      expect(
        controller.mapStyleFor([const LatLng(5.67, -.16)]),
        same(map.style),
      );
      config.result.completeError(Exception('Offline'));
      await load;
      expect(
        controller.mapStyleFor([const LatLng(5.67, -.16)]),
        same(map.style),
      );
      controller.dispose();
      final onlineConfig = _Config()
        ..result.complete(
          const AppConfig(
            operations: OperationsContact.empty,
            mapStyle: _online,
          ),
        );
      final online = ConfigController(
        config: onlineConfig,
        bundledMap: () async => map,
      );
      await online.load();
      await online.prepareOfflineMap();
      expect(online.mapStyleFor([const LatLng(6.69, -1.62)]), same(_online));
      expect(
        online.mapStyleFor([
          const LatLng(5.67, -.16),
          const LatLng(6.69, -1.62),
        ]),
        same(_online),
      );
      online.dispose();
    },
  );
  test(
    'map storage failure leaves online maps and app settings usable',
    () async {
      final config = _Config()
        ..result.complete(
          const AppConfig(
            operations: OperationsContact(email: 'ops@example.test'),
            mapStyle: _online,
          ),
        );
      final controller = ConfigController(
        config: config,
        bundledMap: () async => throw const FileSystemException('No space'),
      );
      await controller.prepareOfflineMap();
      await controller.load();
      expect(controller.mapStyleFor([const LatLng(5.67, -.16)]), same(_online));
      expect(controller.operations.email, 'ops@example.test');
      controller.dispose();
    },
  );
}
