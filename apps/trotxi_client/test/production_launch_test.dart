import 'dart:convert';
import 'dart:io';
import 'package:test/test.dart';

void main() {
  test(
    'generated production inputs pass native guards only after policy review',
    () async {
      final root = Directory.current.path.endsWith('trotxi_client')
          ? '../..'
          : '.';
      final fixture = Directory.systemTemp.createTempSync(
        'trotxi-production-policy-',
      );
      addTearDown(() => fixture.deleteSync(recursive: true));
      for (final path in [
        'apps/trotxi_client/lib/mobile_build_config.dart',
        'apps/trotxi_client/lib/approved_firebase_options.dart',
        'tool/validate_mobile_build.dart',
      ]) {
        final target = File('${fixture.path}/$path');
        target.parent.createSync(recursive: true);
        File('$root/$path').copySync(target.path);
      }

      // Exercise first-time approval in the fixture even after the real app
      // policy has been approved. Preserve staging and the installer markers.
      final policyFile = File(
        '${fixture.path}/apps/trotxi_client/lib/mobile_build_config.dart',
      );
      final policy = policyFile.readAsStringSync();
      const startMarker = '  // BEGIN GENERATED PRODUCTION POLICY';
      const endMarker = '  // END GENERATED PRODUCTION POLICY';
      final start = policy.indexOf(startMarker);
      final end = policy.indexOf(endMarker);
      expect(start, greaterThanOrEqualTo(0));
      expect(end, greaterThan(start));
      policyFile.writeAsStringSync(
        policy.replaceRange(start + startMarker.length, end, '\n'),
      );

      final template =
          jsonDecode(
                File(
                  '$root/ops/production/manifest.template.json',
                ).readAsStringSync(),
              )
              as Map<String, dynamic>;
      template.addAll({
        'apiOrigin': 'https://api.production.trotxi.com',
        'opsOrigin': 'https://ops.trotxi.com',
        'realm': 'production-test',
        'googleClientId': '123456789012-reviewed.apps.googleusercontent.com',
      });
      template['render'].addAll({
        'apiServiceId': 'srv-${List.filled(20, 'a').join()}',
      });
      template['database'].addAll({
        'host': 'production-database.render.com',
        'name': 'trotxi',
        'ownerRole': 'trotxi',
      });
      template['firebase'].addAll({
        'projectId': 'trotxi-production',
        'senderId': '123456789012',
      });
      for (final app in ['commuter', 'driver']) {
        final suffix = app == 'commuter' ? 'a' : 'b';
        for (final platform in ['android', 'ios']) {
          template['firebase']['apps'][app]['${platform}AppId'] =
              '1:123456789012:$platform:${List.filled(16, suffix).join()}';
          template['firebase']['apps'][app]['${platform}ApiKey'] = [
            'AI',
            'za',
            List.filled(35, suffix).join(),
          ].join();
        }
      }
      final manifest = File('${fixture.path}/manifest.json')
        ..writeAsStringSync(jsonEncode(template));
      final output = '${fixture.path}/bundle';
      final generated = await Process.run('python3', [
        '$root/tool/production_launch.py',
        'generate',
        '--manifest',
        manifest.path,
        '--output',
        output,
      ]);
      expect(
        generated.exitCode,
        0,
        reason: '${generated.stdout}${generated.stderr}',
      );
      final flutterRoot = Platform.environment['FLUTTER_ROOT'];
      final dart = flutterRoot == null
          ? 'dart'
          : '$flutterRoot/bin/cache/dart-sdk/bin/dart';
      Future<ProcessResult> guard(String app) => Process.run(dart, [
        '${fixture.path}/tool/validate_mobile_build.dart',
        '${fixture.path}/apps/trotxi_$app',
        'release',
        '$output/$app/production.json',
      ]);
      for (final app in ['commuter', 'driver']) {
        final provider = File(
          '${fixture.path}/apps/trotxi_$app/config/production/google-services.json',
        );
        provider.parent.createSync(recursive: true);
        File('$output/$app/google-services.json').copySync(provider.path);
        expect(
          (await guard(app)).exitCode,
          1,
          reason: 'Generation must not approve production implicitly.',
        );
      }
      final installed = await Process.run('python3', [
        '-c',
        'import sys; sys.path.insert(0, sys.argv[1]); import production_launch as p; p.install_policy(p.load(sys.argv[2]), root=sys.argv[3])',
        Directory('$root/tool').absolute.path,
        manifest.path,
        fixture.path,
      ]);
      expect(
        installed.exitCode,
        0,
        reason: '${installed.stdout}${installed.stderr}',
      );
      for (final app in ['commuter', 'driver']) {
        final accepted = await guard(app);
        expect(
          accepted.exitCode,
          0,
          reason: '${accepted.stdout}${accepted.stderr}',
        );
        final file = File('$output/$app/production.json');
        final config =
            jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;
        config['FIREBASE_IOS_API_KEY'] = 'incorrect-public-client-key';
        file.writeAsStringSync(jsonEncode(config));
        expect((await guard(app)).exitCode, 1);
      }
    },
    timeout: const Timeout(Duration(minutes: 1)),
  );
}
