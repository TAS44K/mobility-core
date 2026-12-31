import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  approvalName,
  buildCommand,
  repository,
  requireApproval,
  runCommand,
  taskName,
} from './approval.mjs';
import { start, finish, failureMessage } from './dispatch.mjs';
import { releaseDatabase } from './workflow.mjs';
import { installDatabase } from '../production_backend.mjs';

const request = { sha: 'a'.repeat(40), runId: '123', initialize: false, mode: 'prepare' };
const metadata = { taskRunId: 'tr-test', rootTaskRunId: 'tr-test' };
const database = {
  host: 'db.example.invalid',
  name: 'db',
  ownerRole: 'owner',
  runtimeRole: 'runtime',
  workerRole: 'worker',
};
const manifest = { database, render: { apiServiceId: 'srv-api', region: 'frankfurt' } };
const workflowId = 'wf-test';
const connection = (role) =>
  'postgres://' + role + ':synthetic@db.example.invalid/db?sslmode=verify-full';
const key = () => randomBytes(32).toString('base64');
const runtime = {
  RUNTIME_DATABASE_URL: connection('runtime'),
  MAINTENANCE_USER_ID: randomUUID(),
  DEVICE_KEY: key(),
  ERASURE_JOURNAL_ACCOUNT_ID: 'account',
  ERASURE_JOURNAL_ACCESS_KEY_ID: 'journal',
  ERASURE_JOURNAL_SECRET_ACCESS_KEY: key(),
  ERASURE_JOURNAL_BUCKET: 'journal-test',
  ERASURE_JOURNAL_NAMESPACE: randomUUID(),
  ERASURE_JOURNAL_KEY: key(),
};
const env = {
  ...runtime,
  PRODUCTION_DATABASE_JSON: JSON.stringify(database),
  MIGRATION_DATABASE_URL: connection('owner'),
  PRODUCTION_WORKER_DATABASE_URL: connection('worker'),
  RENDER_GIT_COMMIT: request.sha,
};
const input = { workflowId, manifest, runtime, request };
const ticket = {
  runId: metadata.taskRunId,
  taskId: 'tsk-db',
  approval: approvalName(metadata.taskRunId, request, database, runtime),
};
const workflow = {
  id: workflowId,
  ownerId: 'workspace',
  region: 'frankfurt',
  slug: 'db',
  autoDeployTrigger: 'off',
  buildConfig: {
    repo: 'https://github.com/' + repository + '.git',
    branch: 'main',
    runtime: 'node',
    buildCommand,
  },
  runCommand,
};
const version = {
  id: 'wfv-version',
  workflowId,
  status: 'ready',
  name: 'v1',
  commitId: request.sha,
};
const run = { id: ticket.runId, taskId: ticket.taskId, status: 'pending', retries: 0 };
const task = { id: ticket.taskId, name: taskName, workflowId, workflowVersionId: version.id };
const success = {
  ...run,
  status: 'succeeded',
  attempts: [{ attempt: 0, status: 'succeeded' }],
  results: [ticket.approval],
};
const endpoints = {
  'workflows/wf-test': workflow,
  'services/srv-api': { id: 'srv-api', ownerId: 'workspace' },
  workflowversions: version,
  'task-runs': run,
  'tasks/tsk-db': task,
  'task-runs/tr-test': success,
};

test('pin exact workflow version, send only release metadata and require the matching receipt', async () => {
  const writes = [];
  const api = async (path, body) => {
    if (body) writes.push([path, body]);
    return endpoints[path];
  };
  const actual = await start(input, api);
  assert.deepEqual(actual, ticket);
  assert.deepEqual(writes, [
    ['workflowversions', { workflowId, commit: request.sha }],
    [
      'task-runs',
      { task: 'db/releaseDatabase:v1', input: [request], idempotencyKey: 'production-db-123' },
    ],
  ]);
  await finish(actual, api);
});

const noWait = async () => {};

test('both status reads recover after a failed GET, with one POST per operation', async () => {
  const writes = [];
  let versions = 0,
    runs = 0;
  const api = async (path, body) => {
    if (body) writes.push(path);
    if (path === 'workflowversions') return { ...version, status: 'building' };
    if (path === 'workflowversions/' + version.id) {
      if (++versions === 1) throw new Error('temporary read failure');
      return version;
    }
    if (path === 'task-runs/' + run.id && ++runs === 1) throw new Error('temporary read failure');
    return endpoints[path];
  };
  const result = await start(input, api, noWait);
  await finish(result, api, noWait);
  assert.deepEqual([versions, runs], [2, 2]);
  assert.deepEqual(writes, ['workflowversions', 'task-runs']);
});

test('a valid pending response resets the failure budget and outages are bounded', async () => {
  let reads = 0;
  await finish(
    ticket,
    async () => {
      reads++;
      if (reads === 4) return run;
      if (reads === 8) return success;
      throw new Error('outage');
    },
    noWait,
  );
  assert.equal(reads, 8);
  reads = 0;
  await assert.rejects(
    finish(
      ticket,
      async () => {
        reads++;
        throw new Error('outage');
      },
      noWait,
    ),
  );
  assert.equal(reads, 4);
});

test('a failed POST is never repeated', async () => {
  for (const operation of ['workflowversions', 'task-runs']) {
    let writes = 0;
    await assert.rejects(
      start(
        input,
        async (path, body) => {
          if (path === operation && body) {
            writes++;
            throw new Error('unknown write outcome');
          }
          return endpoints[path];
        },
        noWait,
      ),
    );
    assert.equal(writes, 1);
  }
});

test('reject missing configuration, changed workflow, incorrect build or task before authorizing', async () => {
  const never = () => assert.fail('unexpected provider call');
  await assert.rejects(start({ ...input, workflowId: '' }, never), /refused/);
  await assert.rejects(start({ ...input, request: { ...request, sha: 'main' } }, never), /refused/);
  for (const [path, change] of [
    ['workflows/wf-test', { ownerId: 'other' }],
    ['workflows/wf-test', { region: 'other' }],
    ['workflows/wf-test', { autoDeployTrigger: 'commit' }],
    ['workflows/wf-test', { runCommand: 'different' }],
    ['workflows/wf-test', { buildConfig: { ...workflow.buildConfig, branch: 'feature' } }],
    [
      'workflows/wf-test',
      { buildConfig: { ...workflow.buildConfig, repo: 'https://example.invalid/fork' } },
    ],
    ['workflowversions', { commitId: 'b'.repeat(40) }],
    ['workflowversions', { status: 'build_failed' }],
    ['task-runs', { parentTaskRunId: 'parent' }],
    ['task-runs', { retries: 1 }],
    ['tasks/tsk-db', { workflowVersionId: 'wrong' }],
    ['tasks/tsk-db', { workflowId: 'other' }],
    ['tasks/tsk-db', { name: 'other' }],
  ]) {
    const writes = [];
    await assert.rejects(
      start(input, async (p, body) => {
        if (body) writes.push(p);
        return p === path ? { ...endpoints[p], ...change } : endpoints[p];
      }),
      /refused/,
    );
    if (path === 'workflows/wf-test') assert.equal(writes.length, 0);
    if (path === 'workflowversions') assert.deepEqual(writes, ['workflowversions']);
  }
});

test('block API deployment on any failed, unconfirmed, repeated or mismatched task', async () => {
  for (const change of [
    { id: 'other' },
    { taskId: 'wrong' },
    { status: 'failed' },
    { status: 'canceled' },
    { error: 'error' },
    { attempts: [] },
    { attempts: [{ attempt: 0, status: 'failed' }] },
    { retries: 1 },
    { results: ['other'] },
    { results: [] },
  ]) {
    await assert.rejects(
      finish(ticket, async () => ({ ...success, ...change })),
      /refused/,
    );
  }
});

const repo = { id: 1266926403, full_name: repository };
const githubRun = {
  id: 123,
  repository: repo,
  head_repository: repo,
  event: 'workflow_dispatch',
  path: '.github/workflows/production-release.yml',
  run_attempt: 1,
  head_branch: 'main',
  head_sha: request.sha,
  status: 'in_progress',
};
const artifact = { name: ticket.approval, expired: false };
const github =
  (runChange = {}, marker = artifact) =>
  async (path) => {
    if (path === request.runId) return { ...githubRun, ...runChange };
    assert.equal(path, request.runId + '/artifacts?name=' + ticket.approval);
    return { total_count: 1, artifacts: [marker] };
  };

test('missing Actions read token blocks approval before any anonymous GitHub request', async (t) => {
  const previous = process.env.RELEASE_ACTIONS_READ_TOKEN;
  delete process.env.RELEASE_ACTIONS_READ_TOKEN;
  t.after(() => {
    if (previous !== undefined) process.env.RELEASE_ACTIONS_READ_TOKEN = previous;
  });
  const http = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected request'));
  await assert.rejects(requireApproval(request, ticket.approval), /refused/);
  assert.equal(http.mock.callCount(), 0);
});

test('require a live original protected release and one unexpired task-specific marker', async () => {
  await requireApproval(request, ticket.approval, github());
  for (const change of [
    { id: 4 },
    { head_repository: { id: 42 } },
    { event: 'push' },
    { path: 'another.yml' },
    { run_attempt: 2 },
    { head_branch: 'other' },
    { head_sha: 'other' },
    { status: 'completed' },
  ]) {
    await assert.rejects(requireApproval(request, ticket.approval, github(change)), /refused/);
  }
  for (const change of [{ expired: true }, { name: 'other' }]) {
    await assert.rejects(
      requireApproval(request, ticket.approval, github({}, { ...artifact, ...change })),
      /refused/,
    );
  }
  await assert.rejects(
    requireApproval(
      request,
      ticket.approval,
      async () => ({ total_count: 0 }),
      async () => {},
    ),
    /expired/,
  );
});

test('another task, mode, journal choice, database or runtime cannot reuse an approval', () => {
  const name = (id = metadata.taskRunId, options = {}, db = {}, values = {}) =>
    approvalName(id, { ...request, ...options }, { ...database, ...db }, { ...runtime, ...values });
  for (const value of [
    name('tr-other'),
    name(undefined, { initialize: true }),
    name(undefined, { mode: 'active' }),
    name(undefined, { runId: '456' }),
    name(undefined, { sha: 'b'.repeat(40) }),
  ])
    assert.notEqual(value, ticket.approval);
  for (const k of Object.keys(database))
    assert.notEqual(name(undefined, {}, { [k]: 'other' }), ticket.approval);
  for (const k of Object.keys(runtime))
    assert.notEqual(name(undefined, {}, {}, { [k]: 'other' }), ticket.approval);
});

test('run the installer, optionally initialize once, then require readiness with the same runtime', async () => {
  for (const initialize of [false, true]) {
    const events = [];
    const options = { ...request, initialize };
    const approval = approvalName(ticket.runId, options, database, runtime);
    const actual = await releaseDatabase({ taskRunId: ticket.runId }, options, env, {
      requireApproval: async (req, marker) => {
        assert.equal(req, options);
        assert.equal(marker, approval);
        events.push('approve');
      },
      installDatabase: async (target, config, values, installer) => {
        assert.deepEqual(target, { database });
        assert.equal(config.maintenanceUserId, runtime.MAINTENANCE_USER_ID);
        assert.ok(config.keys.device.equals(Buffer.from(runtime.DEVICE_KEY, 'base64')));
        assert.equal(config.erasureJournal.namespace, runtime.ERASURE_JOURNAL_NAMESPACE);
        assert.equal(values.RUNTIME_DATABASE_URL, connection('runtime'));
        assert.equal(installer.MIGRATION_DATABASE_URL, connection('owner'));
        assert.equal(installer.PRODUCTION_WORKER_DATABASE_URL, connection('worker'));
        events.push('install');
      },
      initializeJournal: async (target, config, url) => {
        assert.equal(url, connection('owner'));
        events.push('initialize');
      },
      verifyDatabase: async (target, config, values) => {
        assert.deepEqual(target, { database });
        assert.equal(values.RUNTIME_DATABASE_URL, connection('runtime'));
        events.push('verify');
      },
    });
    assert.equal(actual, approval);
    assert.deepEqual(
      events,
      initialize
        ? ['approve', 'install', 'initialize', 'verify']
        : ['approve', 'install', 'verify'],
    );
  }
});

test('only fixed failure phases reach the GitHub log', async () => {
  for (const phase of ['approval', 'install', 'journal', 'verify']) {
    const marker = 'database_release_failed:' + phase;
    for (const details of [
      { error: 'Error: ' + marker + ' private details' },
      { attempts: [{ attempt: 0, status: 'failed', error: marker }] },
    ]) {
      await assert.rejects(
        finish(ticket, async () => ({ ...run, status: 'failed', ...details })),
        (error) => failureMessage(error) === 'Database release failed at phase ' + phase + '.',
      );
    }
  }
  for (const error of [
    'private details',
    'database_release_failed:unknown',
    'database_release_failed:installExtra',
  ]) {
    await assert.rejects(
      finish(ticket, async () => ({ ...run, status: 'failed', error })),
      (e) => failureMessage(e) === failureMessage(new Error('unknown')),
    );
  }
});

test('no writes for an unapproved run and no successful receipt after any failed phase', async () => {
  for (const [meta, settings] of [
    [{ ...metadata, parentTaskRunId: 'parent' }, env],
    [{ ...metadata, rootTaskRunId: 'other' }, env],
    [metadata, { ...env, RENDER_GIT_COMMIT: 'wrong' }],
  ]) {
    await assert.rejects(
      releaseDatabase(meta, request, settings, {}),
      /^Error: database_release_failed:approval$/,
    );
  }
  const steps = ['requireApproval', 'installDatabase', 'initializeJournal', 'verifyDatabase'];
  const phases = ['approval', 'install', 'journal', 'verify'];
  for (const stop of steps) {
    const called = [];
    const ops = Object.fromEntries(
      steps.map((step) => [
        step,
        async () => {
          called.push(step);
          if (step === stop) throw new Error('blocked');
        },
      ]),
    );
    await assert.rejects(releaseDatabase(metadata, { ...request, initialize: true }, env, ops), {
      message: 'database_release_failed:' + phases[steps.indexOf(stop)],
    });
    assert.deepEqual(called, steps.slice(0, steps.indexOf(stop) + 1));
  }
});

test('all three Render logins require the same verified public target before creating even one pool', async () => {
  let opened = false;
  const ops = {
    requireApproval: async () => {},
    installDatabase: (...args) =>
      installDatabase(...args, {
        createPool: () => {
          opened = true;
          assert.fail('unexpected connection');
        },
      }),
  };
  for (const k of [
    'RUNTIME_DATABASE_URL',
    'MIGRATION_DATABASE_URL',
    'PRODUCTION_WORKER_DATABASE_URL',
  ]) {
    for (const raw of [
      env[k].replace('verify-full', 'require'),
      env[k].replace(database.host, 'internal'),
      env[k] + '&sslmode=disable',
    ]) {
      await assert.rejects(releaseDatabase(metadata, request, { ...env, [k]: raw }, ops), {
        message: 'database_release_failed:install',
      });
      assert.equal(opened, false);
    }
  }
});
