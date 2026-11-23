import 'dart:convert';
import 'dart:io';
import 'package:integration_test/integration_test_driver.dart';

Future<void> main() => integrationDriver(
  responseDataCallback: (data) async {
    if (data == null) throw StateError('Missing native map evidence');
    final platform = data['platform'];
    if (!['android', 'iOS'].contains(platform)) {
      throw StateError('Unexpected map platform');
    }
    final directory = Directory(
      '../../release-artifacts/offline-maps/$platform',
    );
    await directory.create(recursive: true);
    for (final theme in ['light', 'dark']) {
      final result = data[theme] as Map<String, dynamic>;
      final image = base64Decode(result.remove('snapshot') as String);
      await File('${directory.path}/$theme.png').writeAsBytes(image);
    }
    await File('${directory.path}/result.json').writeAsString(jsonEncode(data));
    stdout.writeln(
      'Saved native map evidence for $platform in ${directory.path}',
    );
  },
);
