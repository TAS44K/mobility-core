// GitHub-side control plane. No PostgreSQL client, installer URL or fallback.
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  approvalName,
  buildCommand,
  repository,
  requireRelease,
  runCommand,
  taskName,
  validateRequest,
} from './approval.mjs';

function id(value) {
  requireRelease(typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value));
  return value;
}

class PermanentReadFailure extends Error {}
class PhaseFailure extends Error {}

export function failureMessage(error) {
  if (error instanceof PhaseFailure)
    return 'Database release failed at phase ' + error.message + '.';
  return 'Database release blocked. Check the pinned Render workflow, approval and run status before starting a new release.';
}

function checkTaskFailure(run) {
  if (run.status !== 'failed') return;
  // Render can wrap the task error. Never log its text, even on a partial match.
  for (const detail of [run.error, run.attempts?.[0]?.error]) {
    if (typeof detail !== 'string') continue;
    const match = /\bdatabase_release_failed:(approval|install|journal|verify)(?![\w-])/.exec(
      detail,
    );
    if (match) throw new PhaseFailure(match[1]);
  }
}

async function render(path, body) {
  const key = process.env.RENDER_API_KEY;
  requireRelease(key);
  const response = await fetch('https://api.render.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (
    !body &&
    response.status >= 400 &&
    response.status < 500 &&
    ![408, 429].includes(response.status)
  ) {
    throw new PermanentReadFailure();
  }
  requireRelease(response.ok);
  return response.json();
}

// Bound waits within the release job. Mutating requests are never repeated.
async function waitUntilSettled(initial, pending, read, minutes, pause) {
  const end = Date.now() + minutes * 60000;
  let failures = 0;
  let current = initial;
  // The version POST gives us the first status. The task needs an immediate GET.
  while (current === undefined || pending.includes(current.status)) {
    if (current !== undefined || failures > 0) await pause(5000);
    requireRelease(Date.now() < end);
    try {
      current = await read();
    } catch (error) {
      if (error instanceof PermanentReadFailure || ++failures > 3) throw error;
      continue;
    }
    requireRelease(typeof current?.status === 'string');
    failures = 0;
  }
  return current;
}

export async function start(
  { workflowId, manifest, runtime, request },
  api = render,
  pause = delay,
) {
  validateRequest(request);
  const workflow = await api('workflows/' + id(workflowId));
  const service = await api('services/' + id(manifest.render.apiServiceId));
  const build = workflow.buildConfig;
  requireRelease(
    workflow.id === workflowId &&
      service.id === manifest.render.apiServiceId &&
      service.ownerId &&
      workflow.ownerId === service.ownerId &&
      workflow.region === manifest.render.region &&
      workflow.autoDeployTrigger === 'off' &&
      build.repo.replace(/\.git$/, '').toLowerCase() ===
        'https://github.com/' + repository.toLowerCase() &&
      build.branch === 'main' &&
      (!build.rootDir || build.rootDir === '.') &&
      build.runtime === 'node' &&
      build.buildCommand === buildCommand &&
      workflow.runCommand === runCommand,
  );
  const slug = id(workflow.slug);
  const created = await api('workflowversions', { workflowId, commit: request.sha });
  const versionId = id(created.id);
  const version = await waitUntilSettled(
    created,
    ['created', 'building', 'registering'],
    () => api('workflowversions/' + versionId),
    10,
    pause,
  );
  requireRelease(
    version.id === versionId &&
      version.workflowId === workflowId &&
      version.status === 'ready' &&
      version.commitId === request.sha,
  );
  requireRelease(typeof version.name === 'string' && /^[a-zA-Z0-9_.-]+$/.test(version.name));
  const run = await api('task-runs', {
    task: slug + '/' + taskName + ':' + version.name,
    input: [request],
    idempotencyKey: 'production-db-' + request.runId,
  });
  const runId = id(run.id);
  checkTaskFailure(run);
  const task = await api('tasks/' + id(run.taskId));
  // A task can start before this read. It has no authority until the following
  // GitHub step publishes a marker for this exact run and these inputs.
  requireRelease(
    task.id === run.taskId &&
      task.name === taskName &&
      task.workflowId === workflowId &&
      task.workflowVersionId === versionId &&
      ['pending', 'running'].includes(run.status) &&
      run.retries === 0 &&
      !run.parentTaskRunId &&
      (!run.rootTaskRunId || run.rootTaskRunId === runId),
  );
  return {
    runId,
    taskId: run.taskId,
    approval: approvalName(runId, request, manifest.database, runtime),
  };
}

export async function finish({ runId, taskId, approval }, api = render, pause = delay) {
  const read = () => api('task-runs/' + id(runId));
  const run = await waitUntilSettled(undefined, ['pending', 'running'], read, 12, pause);
  requireRelease(run.id === runId && run.taskId === taskId);
  checkTaskFailure(run);
  const success = ['completed', 'succeeded'];
  requireRelease(
    !run.parentTaskRunId &&
      (!run.rootTaskRunId || run.rootTaskRunId === runId) &&
      success.includes(run.status) &&
      !run.error &&
      run.retries === 0 &&
      run.attempts.length === 1 &&
      run.attempts[0].attempt === 0 &&
      success.includes(run.attempts[0].status) &&
      !run.attempts[0].error &&
      run.results.length === 1 &&
      run.results[0] === approval,
  );
}

async function main(action, env) {
  const directory = resolve(env.RUNNER_TEMP, 'trotxi-production');
  const state = resolve(directory, 'database-task.json');
  if (action === 'finish') {
    await finish(JSON.parse(await readFile(state, 'utf8')));
    console.log('Render verified database, grants, migration inventory and journal.');
    return;
  }
  requireRelease(
    action === 'start' &&
      env.PRODUCTION_DEPLOY_ENABLED === 'true' &&
      env.GITHUB_REF === 'refs/heads/main' &&
      env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
      env.GITHUB_REPOSITORY === repository &&
      env.GITHUB_RUN_ATTEMPT === '1' &&
      ['true', 'false'].includes(env.INITIALIZE_JOURNAL),
  );
  const request = {
    sha: env.GITHUB_SHA,
    runId: env.GITHUB_RUN_ID,
    initialize: env.INITIALIZE_JOURNAL === 'true',
    mode: env.PRODUCTION_VALIDATION_MODE,
  };
  const read = async (file) => JSON.parse(await readFile(resolve(directory, file), 'utf8'));
  const ticket = await start({
    workflowId: env.RENDER_DATABASE_WORKFLOW_ID,
    manifest: await read('manifest.json'),
    runtime: await read('runtime.json'),
    request,
  });
  await writeFile(state, JSON.stringify(ticket), { mode: 0o600, flag: 'wx' });
  await writeFile(resolve(directory, 'approved-sha.txt'), request.sha, { mode: 0o600, flag: 'wx' });
  await appendFile(env.GITHUB_OUTPUT, 'approval=' + ticket.approval + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2], process.env).catch((error) => {
    console.error(failureMessage(error));
    process.exitCode = 1;
  });
}
