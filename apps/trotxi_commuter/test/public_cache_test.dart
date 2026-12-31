import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/core/cache/public_cache.dart';

void main() {
  late Directory directory;
  var now = DateTime.utc(2026, 10, 12, 8);
  PublicCache cache([String scope = 'https://api.example']) => PublicCache(
    scope: scope,
    directory: () async => directory,
    now: () => now,
  );
  File file() => File('${directory.path}/public-cache/routes.json');

  setUp(() async {
    now = DateTime.utc(2026, 10, 12, 8);
    directory = await Directory.systemTemp.createTemp('public-cache');
  });
  tearDown(() => directory.delete(recursive: true));

  test('returns what was saved, and when, after a restart', () async {
    await cache().write('routes', [
      {'name': 'Circle → Madina'},
    ]);
    now = now.add(const Duration(days: 6));
    final saved = await cache().read('routes');
    expect(saved!.value, [
      {'name': 'Circle → Madina'},
    ]);
    expect(saved.savedAt, DateTime.utc(2026, 10, 12, 8));
    expect(await cache().read('other'), isNull);
  });

  test(
    'another environment, an old copy and a wrong clock are misses',
    () async {
      await cache().write('routes', [1]);
      expect(await cache('https://staging.example').read('routes'), isNull);
      now = now.add(const Duration(days: 8));
      expect(await cache().read('routes'), isNull);
      now = now.subtract(const Duration(days: 9));
      expect(await cache().read('routes'), isNull);
    },
  );

  test(
    'a damaged or older-format file is a miss and can be replaced',
    () async {
      await cache().write('routes', [1]);
      final good = await file().readAsString();
      for (final bad in [
        '',
        good.substring(0, good.length ~/ 2),
        '[]',
        jsonEncode({...jsonDecode(good) as Map, 'format': 0}),
      ]) {
        await file().writeAsString(bad);
        expect(await cache().read('routes'), isNull);
      }
      await cache().write('routes', [2]);
      expect((await cache().read('routes'))!.value, [2]);
    },
  );

  test('writes in quick succession keep the last one', () async {
    final shared = cache();
    await Future.wait([
      for (var i = 0; i < 20; i++) shared.write('routes', [i]),
    ]);
    expect((await shared.read('routes'))!.value, [19]);
    expect(await File('${file().path}.tmp').exists(), isFalse);
  });

  test('storage that cannot be used never fails the caller', () async {
    final broken = PublicCache(
      scope: 'https://api.example',
      directory: () async => throw const FileSystemException('No storage'),
    );
    await broken.write('routes', [1]);
    expect(await broken.read('routes'), isNull);
    await cache().write('../escape', [1]);
    expect(await directory.list(recursive: true).isEmpty, isTrue);
  });
}
