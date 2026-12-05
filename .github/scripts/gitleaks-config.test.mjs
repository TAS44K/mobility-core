import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('Gitleaks exceptions cover only reviewed public identifiers and SDK inventory prose', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'trotxi-gitleaks-'));
  const write = (path, content) => {
    const target = join(fixture, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  try {
    // Generated scanner fixtures, never working provider credentials.
    const google = ['AI', 'za'].join('') + randomBytes(27).toString('base64url').slice(0, 35);
    const payment = ['sk', 'live', randomBytes(24).toString('hex')].join('_');
    const fields = {
      FIREBASE_ANDROID_API_KEY: google,
      FIREBASE_IOS_API_KEY: google,
    };
    const json = (value) => JSON.stringify(value, null, 2);
    const nativeFiles = [];
    for (const app of ['commuter', 'driver']) {
      for (const directory of ['android/app', 'config/staging']) {
        const path = `apps/trotxi_${app}/${directory}/google-services.json`;
        nativeFiles.push(path);
        write(path, json({ current_key: google, SERVER_API_KEY: google, PAYMENT_TOKEN: payment }));
      }
      const path = `apps/trotxi_${app}/lib/firebase_options.dart`;
      nativeFiles.push(path);
      write(
        path,
        `apiKey: '${google}',\nSERVER_API_KEY: '${google}',\nPAYMENT_TOKEN: '${payment}',\n`,
      );
    }
    for (const approvedIos of [
      'apps/trotxi_client/lib/approved_firebase_options.dart',
      'apps/trotxi_client/lib/mobile_build_config.dart',
    ]) {
      nativeFiles.push(approvedIos);
      write(
        approvedIos,
        `iosApiKey: '${google}',\nSERVER_API_KEY: '${google}',\nPAYMENT_TOKEN: '${payment}',\n`,
      );
    }
    // Unreviewed app names and plist files are not exempted by filename.
    write('apps/unreviewed/google-services.json', json({ current_key: google }));
    write(
      'apps/trotxi_commuter/ios/Runner/GoogleService-Info.plist',
      `<plist><dict><key>SERVER_API_KEY</key><string>\n${google}\n</string></dict></plist>`,
    );
    write('apps/trotxi_commuter/config/staging.json', json(fields));
    write('apps/trotxi_commuter/config/production.json', json(fields));
    write('apps/unreviewed/config/staging.json', json(fields));
    // A different provider's secret is still caught in an approved field/path.
    write(
      'apps/trotxi_driver/config/staging.json',
      json({
        FIREBASE_ANDROID_API_KEY: payment,
        FIREBASE_IOS_API_KEY: google,
        SERVER_API_KEY: google,
      }),
    );
    const row = readFileSync(join(root, 'docs/mobile-release-readiness.md'), 'utf8')
      .split('\n')
      .find((line) => line.startsWith('| Analytics,'));
    assert.ok(row, 'SDK inventory row must exist');
    const historical = row
      .replace('Analytics,', 'Analytics, Crashlytics, Performance,')
      .replace(
        'No collection through these absent SDKs',
        'No mobile collection through these removed SDKs',
      );
    write(
      'docs/mobile-release-readiness.md',
      `${row}\n${historical}\nSERVER_API_KEY="${google}"\n`,
    );
    write('docs/unreviewed.md', row);
    const renderServiceId = ['srv-', 'd8suhkn7', 'f7vs73bigd40'].join('');
    const renderTarget = ['apiServiceId', JSON.stringify(renderServiceId)].join(' = ');
    const launchTestPath = 'tool/tests/test_mobile_production_launch.py';
    write(
      launchTestPath,
      `${renderTarget}\nSERVER_API_KEY="${google}"\nPAYMENT_TOKEN="${payment}"\n`,
    );
    write('tool/tests/unreviewed.py', renderTarget);

    const figmaFileKey = ['3QUXXUA', 'Flm9fQl5gPnzZBC'].join('');
    const unreviewedFileKey = randomBytes(32).toString('hex');
    const figmaInventoryPath = 'apps/ops/review/desktop-states.json';
    write(
      figmaInventoryPath,
      `"fileKey": "${figmaFileKey}",\n` +
        `"fileKey": "${unreviewedFileKey}",\n` +
        `"SERVER_API_KEY": "${google}",\n` +
        `"PAYMENT_TOKEN": "${payment}"\n`,
    );
    write('apps/ops/review/unreviewed.json', json({ fileKey: figmaFileKey }));

    const checkpoint = 'apps/ops/review/checkpoints/2026-12-03/support-case-calls.json';
    const checksumLine = (value) => JSON.stringify({ 'api-type.log': value });
    const approvedDigest = readFileSync(join(root, checkpoint), 'utf8')
      .split('\n')
      .find((line) => line.includes('"api-type.log":'));
    assert.ok(approvedDigest);
    write(checkpoint, approvedDigest + '\n' + checksumLine(randomBytes(32).toString('hex')) + '\n');

    const docker = process.env.GITLEAKS_DOCKER === '1';
    const prefix = docker
      ? [
          'run',
          '--rm',
          '-v',
          `${fixture}:/repo`,
          '-v',
          `${join(root, '.gitleaks.toml')}:/gitleaks.toml:ro`,
          '-w',
          '/repo',
          'ghcr.io/gitleaks/gitleaks:latest',
        ]
      : [];
    const scan = spawnSync(
      docker ? 'docker' : 'gitleaks',
      [
        ...prefix,
        'detect',
        '--no-git',
        '--source',
        '.',
        '--config',
        docker ? '/gitleaks.toml' : join(root, '.gitleaks.toml'),
        '--redact',
        '--report-format=json',
        '--report-path=-',
        '--no-banner',
        '--log-level=error',
      ],
      { encoding: 'utf8', cwd: fixture },
    );
    assert.equal(scan.error, undefined, 'Gitleaks must be installed');
    assert.equal(scan.status, 1, 'Negative controls must be detected');
    const findings = JSON.parse(scan.stdout);
    const found = (suffix, rule) =>
      findings.filter((f) => f.File.endsWith(suffix) && f.RuleID === rule);
    for (const path of nativeFiles) {
      assert.equal(found(path, 'gcp-api-key').length, 1, `${path}: server key still detected`);
      assert.ok(
        findings.some(
          (f) =>
            f.File.endsWith(path) &&
            f.RuleID !== 'gcp-api-key' &&
            f.StartLine === (path.endsWith('.json') ? 4 : 3),
        ),
        `${path}: unrelated payment secret still detected`,
      );
    }
    assert.equal(found('apps/unreviewed/google-services.json', 'gcp-api-key').length, 1);
    assert.equal(
      found('apps/trotxi_commuter/ios/Runner/GoogleService-Info.plist', 'gcp-api-key').length,
      1,
    );
    assert.equal(found('apps/trotxi_commuter/config/staging.json', 'gcp-api-key').length, 0);
    assert.equal(found('apps/trotxi_driver/config/staging.json', 'gcp-api-key').length, 1);
    assert.ok(
      findings.some(
        (f) =>
          f.File.endsWith('apps/trotxi_driver/config/staging.json') && f.RuleID !== 'gcp-api-key',
      ),
    );
    assert.equal(found('apps/trotxi_commuter/config/production.json', 'gcp-api-key').length, 2);
    assert.equal(found('apps/unreviewed/config/staging.json', 'gcp-api-key').length, 2);
    assert.equal(
      found('docs/mobile-release-readiness.md', 'generic-api-key').filter((f) => f.StartLine <= 2)
        .length,
      0,
    );
    assert.equal(found('docs/mobile-release-readiness.md', 'gcp-api-key').length, 1);
    assert.equal(found('docs/unreviewed.md', 'generic-api-key').length, 1);
    assert.equal(
      found(launchTestPath, 'generic-api-key').filter((f) => f.StartLine === 1).length,
      0,
    );
    assert.equal(
      found(launchTestPath, 'gcp-api-key').length,
      1,
      'Server key in the same test still detected',
    );
    assert.ok(
      findings.some(
        (f) => f.File.endsWith(launchTestPath) && f.RuleID !== 'gcp-api-key' && f.StartLine === 3,
      ),
      'Payment secret in the same test still detected',
    );
    assert.equal(
      found('tool/tests/unreviewed.py', 'generic-api-key').length,
      1,
      'Resource ID exception does not cover other paths',
    );
    const checkpointFindings = found(checkpoint, 'generic-api-key');
    assert.deepEqual(
      checkpointFindings.map((f) => f.StartLine),
      [2],
    );
    const figmaFindings = found(figmaInventoryPath, 'generic-api-key');
    assert.equal(
      figmaFindings.filter((f) => f.StartLine === 1).length,
      0,
      'Reviewed public Figma file identifier is allowed at its inventory field',
    );
    assert.equal(
      figmaFindings.filter((f) => f.StartLine === 2).length,
      1,
      'A different key in the same field and path is still detected',
    );
    assert.equal(
      found(figmaInventoryPath, 'gcp-api-key').length,
      1,
      'Server credentials in the same inventory are still detected',
    );
    assert.ok(
      findings.some((f) => f.File.endsWith(figmaInventoryPath) && f.StartLine === 4),
      'Payment credentials in the same inventory are still detected',
    );
    assert.equal(
      found('apps/ops/review/unreviewed.json', 'generic-api-key').length,
      1,
      'Figma identifier exception does not cover other paths',
    );
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
