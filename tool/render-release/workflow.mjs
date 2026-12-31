// Dedicated Render task. This module is never started in the API container.
import { task } from '@renderinc/sdk/workflows';
import { readErasureJournalConfiguration } from '../../services/api-next/src/runtime/config.ts';
import { initializeJournal, installDatabase, verifyDatabase } from '../production_backend.mjs';
import { approvalName, requireApproval, requireRelease, taskName } from './approval.mjs';

export async function releaseDatabase(
  metadata,
  request,
  env,
  ops = { requireApproval, installDatabase, initializeJournal, verifyDatabase },
) {
  let phase = 'approval';
  try {
    const { taskRunId, parentTaskRunId, rootTaskRunId } = metadata;
    requireRelease((!rootTaskRunId || taskRunId === rootTaskRunId) && !parentTaskRunId);
    const database = JSON.parse(env.PRODUCTION_DATABASE_JSON);
    const manifest = { database };
    const approval = approvalName(taskRunId, request, database, env);
    requireRelease(!env.RENDER_GIT_COMMIT || env.RENDER_GIT_COMMIT === request.sha);
    await ops.requireApproval(request, approval);

    // Only the release-specific subset of the GitHub-validated runtime values is
    // present here. The owner and worker are checked separately by installDatabase.
    const deviceKey = env.DEVICE_KEY.trim();
    const device = Buffer.from(deviceKey, /^[a-fA-F0-9]{64}$/.test(deviceKey) ? 'hex' : 'base64');
    const config = {
      keys: { device },
      erasureJournal: readErasureJournalConfiguration(env),
      maintenanceUserId: env.MAINTENANCE_USER_ID.trim().toLowerCase(),
    };
    requireRelease(device.length === 32 && config.erasureJournal);
    const values = { RUNTIME_DATABASE_URL: env.RUNTIME_DATABASE_URL };
    phase = 'install';
    await ops.installDatabase(manifest, config, values, {
      MIGRATION_DATABASE_URL: env.MIGRATION_DATABASE_URL,
      PRODUCTION_WORKER_DATABASE_URL: env.PRODUCTION_WORKER_DATABASE_URL,
    });
    if (request.initialize) {
      phase = 'journal';
      await ops.initializeJournal(manifest, config, env.MIGRATION_DATABASE_URL);
    }
    phase = 'verify';
    await ops.verifyDatabase(manifest, config, values);
    return approval;
  } catch {
    // The SDK retains task failures. Never include the provider error or cause.
    throw new Error('database_release_failed:' + phase);
  }
}

// Registration only. No work on import, no retries or scheduled trigger.
task(
  {
    name: taskName,
    plan: 'flex',
    timeoutSeconds: 600,
    retry: { maxRetries: 0, waitDurationMs: 1000, backoffScaling: 1 },
  },
  async (ctx, request) => releaseDatabase(ctx.metadata, request, process.env),
);
