import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { changedPaths, mobileAppsForPaths, scopeForPaths } from './ci-scope.mjs';

const full = { backend: true, node: true, mobile: true };

test('mobile workflow keeps four queue builds and inspections regardless of cache hits', () => {
  const workflow = parseYaml(
    readFileSync(new URL('../workflows/mobile-artifacts.yml', import.meta.url), 'utf8'),
  );
  const packaging = workflow.jobs.package;
  assert.equal(packaging['continue-on-error'], undefined);
  const iosRunner = workflow.on.workflow_dispatch.inputs.ios_runner;
  assert.equal(iosRunner.default, 'default');
  assert.deepEqual(iosRunner.options, ['default', 'github', 'self-hosted']);
  assert.equal(
    packaging['runs-on'].replace(/\s+/g, ' '),
    [
      "\${{ (github.event_name == 'merge_group' && github.event.repository.private == false &&",
      "startsWith(github.ref, 'refs/heads/gh-readonly-queue/main/pr-573-') &&",
      "matrix.platform == 'ios' && 'macos-26-intel') ||",
      "matrix.platform == 'ios' &&",
      'github.event.repository.private == true &&',
      "(github.event_name == 'merge_group' || github.ref == 'refs/heads/main') &&",
      "(inputs.ios_runner == 'self-hosted' ||",
      "(inputs.ios_runner != 'github' && vars.UNSIGNED_IOS_MAC_RUNNER == 'true')) &&",
      `fromJSON('["self-hosted","macOS","ARM64","trotxi-unsigned-ios"]') || (matrix.platform == 'ios' && 'macos-26-intel' || 'ubuntu-latest') }}`,
    ].join(' '),
  );
  const matrix = packaging.strategy.matrix;
  // A pull request builds Android only; every other event (the merge queue and
  // main included) forces both platforms, so the queue always builds all four.
  // The runner is derived in runs-on above: ubuntu for Android, macos-26-intel
  // for the hosted iOS leg (the ARM pool could not reliably supply two at once).
  assert.match(
    matrix.platform,
    /^\$\{\{ fromJSON\(github\.event_name == 'pull_request' && '\["android"\]' \|\| '\["android","ios"\]'\) \}\}$/,
  );
  assert.equal(matrix.exclude, undefined, 'queue must never exclude an app/platform');
  assert.equal(matrix.include, undefined, 'the runner is derived in runs-on, not an include');
  assert.match(
    matrix.app,
    /^\$\{\{ fromJSON\(github\.event_name == 'pull_request' && needs\.scope\.outputs\.mobile_apps \|\| '\["commuter","driver"\]'\) \}\}$/,
  );
  assert.equal(workflow.jobs.required.name, 'Required mobile CI');
  assert.deepEqual(workflow.jobs.required.needs, ['scope', 'guards', 'package']);
  assert.match(
    workflow.jobs.required.steps.find((step) => step.run).run,
    /-f \.github\/scripts\/mobile-artifacts-required\.jq/,
  );
  const build = packaging.steps.find((step) => step.name?.startsWith('Package and inspect'));
  assert.match(build.run, /python3 tool\/mobile_package\.py/);
  assert.equal(build.if, undefined);
  assert.doesNotMatch(packaging.if, /CACHE-HIT|cache-hit/);
  for (const step of packaging.steps) {
    assert.doesNotMatch(step.if ?? '', /CACHE-HIT|cache-hit/);
    assert.equal(step['continue-on-error'], undefined);
  }
});

test('mobile workflow caches the selected toolchain and dependencies without caching app archives', () => {
  const workflow = parseYaml(
    readFileSync(new URL('../workflows/mobile-artifacts.yml', import.meta.url), 'utf8'),
  );
  const steps = workflow.jobs.package.steps;
  const flutter = steps.find((step) => step.uses?.startsWith('subosito/flutter-action@'));
  assert.equal(String(flutter.with.cache), 'true');
  assert.equal(String(flutter.with['pub-cache']), 'true');
  assert.match(flutter.with['pub-cache-key'], /matrix.app/);
  assert.match(flutter.with['pub-cache-key'], /pubspec.lock/);
  const gradle = steps.find((step) => step.uses?.startsWith('actions/setup-java@'));
  assert.equal(gradle.with.cache, 'gradle');
  assert.match(gradle.with['cache-dependency-path'], /gradle-wrapper.properties/);
  assert.match(gradle.with['cache-dependency-path'], /pubspec.lock/);
  const swift = steps.find((step) => step.name === 'Cache Swift packages');
  assert.equal(swift.if, "matrix.platform == 'ios'");
  assert.match(swift.uses, /^actions\/cache@[a-f0-9]{40}$/);
  assert.equal(swift.with.path, 'apps/trotxi_${{ matrix.app }}/build/ios/SourcePackages');
  for (const input of [
    'runner.os',
    'runner.arch',
    'matrix.app',
    'steps.flutter.outputs.VERSION',
    'steps.xcode-cache.outputs.version',
    'pubspec.lock',
    'Package.resolved',
  ])
    assert.ok(swift.with.key.includes(input), input);
});

test('mobile PRs package only their own app, and shared inputs expand to both', () => {
  for (const app of ['commuter', 'driver'])
    for (const suffix of [
      'lib/main.dart',
      'test/widget_test.dart',
      'ios/Runner/Info.plist',
      'android/app/build.gradle.kts',
      'assets/logo.png',
      'config/staging.json',
      'pubspec.lock',
    ])
      assert.deepEqual(mobileAppsForPaths([`apps/trotxi_${app}/${suffix}`]), [app]);
  assert.deepEqual(
    mobileAppsForPaths(['apps/trotxi_driver/lib/main.dart', 'apps/trotxi_commuter/lib/main.dart']),
    ['commuter', 'driver'],
  );
  assert.deepEqual(
    mobileAppsForPaths([
      'services/api-next/src/notifications/inbox.ts',
      'apps/trotxi_driver/lib/main.dart',
    ]),
    ['driver'],
  );
  for (const path of [
    'apps/api_client/lib/src/model/bootstrap.dart',
    'apps/trotxi_client/lib/trotxi_client.dart',
    'apps/trotxi_diagnostics/lib/crashes.dart',
    'apps/trotxi_map/lib/map.dart',
    'services/api-next/src/http/contract.json',
    'services/api-next/src/boarding/proofs.ts',
    'docs/design/contracts/target-contract.mjs',
    'maps/styles.json',
    'tool/mobile_package.py',
    '.github/workflows/mobile-artifacts.yml',
    'apps/a-new-app/lib/main.dart',
  ])
    assert.deepEqual(mobileAppsForPaths([path]), ['commuter', 'driver'], path);
  for (const paths of [null, []])
    assert.deepEqual(mobileAppsForPaths(paths), ['commuter', 'driver']);
  assert.deepEqual(
    mobileAppsForPaths([
      'docs/development.md',
      'apps/ops/src/App.tsx',
      'services/api-next/src/notifications/inbox.ts',
    ]),
    [],
  );
});

test('mobile required gate rejects failed builds, incomplete queue selection and corrupt scope', () => {
  const gate = fileURLToPath(new URL('./mobile-artifacts-required.jq', import.meta.url));
  const result = (
    apps,
    mobile = apps.length ? 'true' : 'false',
    packageResult = apps.length ? 'success' : 'skipped',
  ) => ({
    scope: { result: 'success', outputs: { mobile, mobile_apps: JSON.stringify(apps) } },
    guards: { result: 'success' },
    package: { result: packageResult },
  });
  const accepts = (body, event = 'pull_request') => {
    const run = spawnSync('jq', ['-e', '--arg', 'event', event, '-f', gate], {
      input: JSON.stringify(body),
      encoding: 'utf8',
    });
    assert.equal(run.error, undefined);
    return run.status === 0;
  };
  for (const apps of [[], ['commuter'], ['driver'], ['commuter', 'driver']])
    assert.equal(accepts(result(apps)), true);
  assert.equal(accepts(result(['commuter', 'driver']), 'merge_group'), true);
  for (const apps of [[], ['commuter'], ['driver'], ['driver', 'driver'], ['unreviewed']])
    assert.equal(accepts(result(apps), 'merge_group'), false, JSON.stringify(apps));
  for (const status of ['failure', 'cancelled', 'skipped', ''])
    assert.equal(accepts(result(['driver'], 'true', status)), false, status);
  for (const apps of [['driver', 'driver'], ['unreviewed'], ['driver', 'commuter']])
    assert.equal(accepts(result(apps)), false);
  assert.equal(accepts(result([], 'true')), false);
  assert.equal(accepts(result(['driver'], 'false')), false);
  assert.equal(accepts(result([], 'false', 'failure')), false);
  for (const job of ['scope', 'guards']) {
    const failed = result(['commuter', 'driver']);
    failed[job].result = 'failure';
    assert.equal(accepts(failed), false);
  }
  for (const value of ['', 'null', '{invalid', '["driver",7]']) {
    const corrupt = result(['driver']);
    corrupt.scope.outputs.mobile_apps = value;
    assert.equal(accepts(corrupt), false);
  }
  const missing = result(['driver']);
  delete missing.scope.outputs.mobile_apps;
  assert.equal(accepts(missing), false);
});

test('PR scope includes affected suites and expands to full CI on shared or unknown inputs', () => {
  const backend = 'services/api-next/src/notifications/inbox.ts';
  const mobile = 'apps/trotxi_client/lib/trotxi_client.dart';
  assert.deepEqual(scopeForPaths([backend]), { backend: true, node: true, mobile: false });
  assert.deepEqual(scopeForPaths(['apps/ops/src/App.tsx']), {
    backend: false,
    node: true,
    mobile: false,
  });
  assert.deepEqual(scopeForPaths([mobile]), { backend: false, node: false, mobile: true });
  assert.deepEqual(scopeForPaths([backend, mobile]), full);
  assert.deepEqual(scopeForPaths(['docs/development.md']), {
    backend: false,
    node: false,
    mobile: false,
  });
  for (const path of [
    '.github/workflows/ci.yml',
    'services/api-next/src/http/contract.json',
    'services/api-next/src/boarding/proofs.ts',
    'docs/design/contracts/target-contract.mjs',
    'maps/styles.json',
    'pnpm-lock.yaml',
    'tool/mobile_package.py',
    'apps/a-new-app/lib/main.dart',
  ])
    assert.deepEqual(scopeForPaths([path]), full, path);
  assert.deepEqual(scopeForPaths([]), full);
  assert.deepEqual(scopeForPaths(null), full);
});

test('actual PR diff sees a backend move even when its destination is documentation', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'trotxi-ci-diff-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=CI Fixture',
        '-c',
        'user.email=ci@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ).trim();
  const original = 'services/api-next/src/inbox.ts';
  const moved = 'docs/inbox draft\npart.md';
  git('init', '-q');
  mkdirSync(join(cwd, 'services/api-next/src'), { recursive: true });
  mkdirSync(join(cwd, 'docs'));
  writeFileSync(join(cwd, original), 'export const inbox = true;\n');
  git('add', '.');
  git('commit', '-qm', 'Base');
  const base = git('rev-parse', 'HEAD');
  renameSync(join(cwd, original), join(cwd, moved));
  git('add', '-A');
  git('commit', '-qm', 'Move backend file');
  const diff = changedPaths(base, cwd);
  assert.deepEqual([...diff].sort(), [moved, original].sort());
  assert.deepEqual(scopeForPaths(diff), { backend: true, node: true, mobile: false });
  assert.equal(
    changedPaths(git('rev-parse', 'HEAD'), cwd),
    null,
    'A stale event must use full CI.',
  );

  const script = fileURLToPath(new URL('./ci-scope.mjs', import.meta.url));
  const scope = execFileSync(process.execPath, [script, base], {
    cwd,
    env: { ...process.env, GITHUB_EVENT_NAME: 'merge_group' },
    encoding: 'utf8',
  });
  assert.equal(
    scope.trim(),
    'backend=true\nnode=true\nmobile=true\nmobile_apps=["commuter","driver"]',
  );
  const prScope = execFileSync(process.execPath, [script, base], {
    cwd,
    env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request' },
    encoding: 'utf8',
  });
  assert.equal(prScope.trim(), 'backend=true\nnode=true\nmobile=false\nmobile_apps=[]');
});

test('actual PR snapshots select one app, both sides of an app move, and full queue builds', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'trotxi-ci-mobile-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=CI Fixture',
        '-c',
        'user.email=ci@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();
  const driver = 'apps/trotxi_driver/lib/main.dart';
  const commuter = 'apps/trotxi_commuter/lib/moved.dart';
  git('init', '-q');
  for (const app of ['driver', 'commuter'])
    mkdirSync(join(cwd, `apps/trotxi_${app}/lib`), { recursive: true });
  writeFileSync(join(cwd, driver), 'void main() {}\n');
  git('add', '.');
  git('commit', '-qm', 'Base');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(join(cwd, driver), 'void main() { print("changed"); }\n');
  git('add', '.');
  git('commit', '-qm', 'Driver change');
  const script = fileURLToPath(new URL('./ci-scope.mjs', import.meta.url));
  const selected = (event, comparedWith) =>
    Object.fromEntries(
      execFileSync(process.execPath, [script, comparedWith], {
        cwd,
        env: { ...process.env, GITHUB_EVENT_NAME: event },
        encoding: 'utf8',
      })
        .trim()
        .split('\n')
        .map((line) => line.split('=')),
    );
  assert.equal(selected('pull_request', base).mobile_apps, '["driver"]');
  assert.equal(selected('merge_group', base).mobile_apps, '["commuter","driver"]');
  assert.equal(selected('push', base).mobile_apps, '["commuter","driver"]');
  assert.equal(selected('workflow_dispatch', base).mobile_apps, '["commuter","driver"]');
  const movedBase = git('rev-parse', 'HEAD');
  renameSync(join(cwd, driver), join(cwd, commuter));
  git('add', '-A');
  git('commit', '-qm', 'Move between apps');
  assert.equal(selected('pull_request', movedBase).mobile_apps, '["commuter","driver"]');
  assert.equal(
    selected('pull_request', base).mobile_apps,
    '["commuter","driver"]',
    'stale base expands to full builds',
  );
});
