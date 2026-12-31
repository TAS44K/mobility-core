import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

class CachedValue {
  const CachedValue(this.value, this.savedAt);
  final Object value;
  final DateTime savedAt;
}

/// A copy on this phone of data anybody may read, so a screen can show something
/// before the network answers.
///
/// Public data only: never a rider, trip, pass, message or payment. Files are
/// plain JSON, survive sign-out, and the system may delete them at any time. A
/// missing, damaged or old copy is a miss, never an error the rider sees.
class PublicCache {
  PublicCache({
    required this.scope,
    Future<Directory> Function()? directory,
    DateTime Function()? now,
    this.maxAge = const Duration(days: 7),
  }) : _directory = directory ?? getApplicationCacheDirectory,
       _now = now ?? DateTime.now;

  /// The API this copy came from. Another environment's data is a miss.
  final String scope;
  final Duration maxAge;
  final Future<Directory> Function() _directory;
  final DateTime Function() _now;
  Future<void> _writes = Future.value();

  static const _format = 1;
  static const _maxLength = 4 * 1024 * 1024;

  Future<File> _file(String key) async {
    if (!RegExp(r'^[a-z0-9-]{1,64}$').hasMatch(key)) {
      throw ArgumentError.value(key, 'key');
    }
    return File('${(await _directory()).path}/public-cache/$key.json');
  }

  Future<CachedValue?> read(String key) async {
    try {
      final text = await (await _file(key)).readAsString();
      if (text.length > _maxLength) return null;
      final saved = jsonDecode(text) as Map<String, dynamic>;
      final savedAt = DateTime.parse(saved['savedAt'] as String);
      final age = _now().difference(savedAt);
      if (saved['format'] != _format ||
          saved['scope'] != scope ||
          // A clock moved backwards would otherwise keep a copy fresh forever.
          age.isNegative ||
          age > maxAge) {
        return null;
      }
      return CachedValue(saved['value'] as Object, savedAt);
    } catch (_) {
      return null;
    }
  }

  /// Best effort. A full disk must not turn a successful read into a failure.
  Future<void> write(String key, Object value) =>
      _writes = _writes.then((_) async {
        try {
          final text = jsonEncode({
            'format': _format,
            'scope': scope,
            'savedAt': _now().toUtc().toIso8601String(),
            'value': value,
          });
          if (text.length > _maxLength) return;
          final file = await _file(key);
          await file.parent.create(recursive: true);
          // Rename is atomic: closing the app mid-write keeps the last copy.
          final partial = File('${file.path}.tmp');
          await partial.writeAsString(text, flush: true);
          await partial.rename(file.path);
        } catch (_) {
          // The next successful load tries again.
        }
      });
}
