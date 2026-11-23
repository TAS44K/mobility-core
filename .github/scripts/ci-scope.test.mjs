import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changedPaths, mobileAppsForPaths, scopeForPaths } from './ci-scope.mjs';

const full = { backend: true, node: true, mobile: true };

test('mobile workflow keeps four queue builds and inspections regardless of cache hits', () => {
  const workflow = readFileSync(
    new URL('../workflows/mobile-artifacts.yml', import.meta.url),
    'utf8',
  );
  assert.match(workflow, /platform: \[android, ios\]/);
  assert.match(
    workflow,
    /app: \$\{\{ fromJSON\(github\.event_name == 'pull_request' && needs\.scope\.outputs\.mobile_apps \|\| '\["commuter","driver"\]'\) \}\}/,
  );
  assert.match(workflow, /-f \.github\/scripts\/mobile-artifacts-required\.jq/);
  assert.match(workflow, /name: Required mobile CI/);
  assert.match(workflow, /needs: \[scope, guards, package\]/);
  assert.doesNotMatch(workflow, /if:.*(?:CACHE-HIT|cache-hit)/);
  const packaging = workflow.split('- name: Package and inspect')[1].split('- uses:')[0];
  assert.match(packaging, /run: python3 tool\/mobile_package\.py/);
  assert.doesNotMatch(packaging, /^\s+if:/m);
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
