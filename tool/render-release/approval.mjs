import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export const repository = 'TAS44K/mobility-core';
export const taskName = 'releaseDatabase';
export const buildCommand =
  'pnpm install --frozen-lockfile --ignore-scripts --prod=false --filter mobility-core --filter @trotxi/api-next';
export const runCommand =
  'cd services/api-next && node --import tsx ../../tool/render-release/workflow.mjs';

export function requireRelease(condition) {
  if (!condition) throw new Error('database_release_refused');
}

export function validateRequest(request) {
  const { sha, runId, initialize, mode } = request;
  requireRelease(typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha));
  requireRelease(typeof runId === 'string' && /^[1-9][0-9]{0,19}$/.test(runId));
  requireRelease(typeof initialize === 'boolean' && ['prepare', 'active'].includes(mode));
}

// Bind approval to the Render execution and to the same target and runtime
// checked in GitHub. Never include credentials in the task arguments or result.
export function approvalName(taskRunId, request, database, runtime) {
  validateRequest(request);
  const { sha, runId, initialize, mode } = request;
  requireRelease(typeof taskRunId === 'string' && /^[a-zA-Z0-9_-]+$/.test(taskRunId));
  const target = ['host', 'name', 'ownerRole', 'runtimeRole', 'workerRole'].map((k) => database[k]);
  const values = [
    'RUNTIME_DATABASE_URL',
    'MAINTENANCE_USER_ID',
    'DEVICE_KEY',
    'ERASURE_JOURNAL_ACCOUNT_ID',
    'ERASURE_JOURNAL_ACCESS_KEY_ID',
    'ERASURE_JOURNAL_SECRET_ACCESS_KEY',
    'ERASURE_JOURNAL_BUCKET',
    'ERASURE_JOURNAL_NAMESPACE',
    'ERASURE_JOURNAL_KEY',
  ].map((k) => runtime[k]);
  requireRelease([...target, ...values].every((v) => typeof v === 'string' && v.trim().length));
  const approval = JSON.stringify([taskRunId, sha, runId, initialize, mode, target, values]);
  return 'database-approval-' + createHash('sha256').update(approval).digest('hex');
}

async function github(path) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (process.env.RELEASE_ACTIONS_READ_TOKEN) {
    headers.Authorization = 'Bearer ' + process.env.RELEASE_ACTIONS_READ_TOKEN;
  }
  const response = await fetch(
    'https://api.github.com/repos/' + repository + '/actions/runs/' + path,
    { headers, redirect: 'error', signal: AbortSignal.timeout(10000) },
  );
  requireRelease(response.ok);
  return response.json();
}

export async function requireApproval(request, name, get = github, pause = delay) {
  // The dispatch step returns the task ID before GitHub publishes the marker.
  // Only allow a short propagation window. Never retry a database operation.
  for (let attempt = 0; attempt < 12; attempt++) {
    const page = await get(request.runId + '/artifacts?name=' + name);
    if (page.total_count === 0) {
      await pause(5000);
      continue;
    }
    requireRelease(page.total_count === 1 && page.artifacts.length === 1);
    const [artifact] = page.artifacts;
    requireRelease(artifact.name === name && artifact.expired === false);
    const run = await get(request.runId);
    requireRelease(
      String(run.id) === request.runId &&
        run.repository.id === 1266926403 &&
        run.repository.full_name === repository &&
        run.head_repository.id === run.repository.id &&
        run.event === 'workflow_dispatch' &&
        run.path === '.github/workflows/production-release.yml' &&
        run.run_attempt === 1 &&
        run.head_branch === 'main' &&
        run.head_sha === request.sha &&
        run.status === 'in_progress',
    );
    return;
  }
  throw new Error('database_approval_expired');
}
