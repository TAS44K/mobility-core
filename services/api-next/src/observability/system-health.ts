import type { PoolClient } from 'pg';
import { SchedulerStateReader, SCHEDULER_GROUPS } from './scheduler-state.js';

/** Read-only aggregate evidence. No recipients, credentials, payloads or provider IDs. */
export async function readSystemHealth(
  client: PoolClient,
  enabled: boolean,
  now: Date,
  startedAt: Date,
) {
  const states = await new SchedulerStateReader(client, startedAt).read(now);
  const queues = (
    await client.query<{
      name: string;
      pending: number;
      failed: number;
      unknown: number;
      oldest_pending_at: Date | null;
    }>(`
    SELECT 'email' AS name, count(*) FILTER (WHERE state='pending')::int AS pending,
      count(*) FILTER (WHERE state='failed')::int AS failed,
      count(*) FILTER (WHERE state='unknown')::int AS unknown,
      min(created_at) FILTER (WHERE state='pending') AS oldest_pending_at FROM app.email_outbox
    UNION ALL
    SELECT 'push', count(*) FILTER (WHERE state='pending')::int,
      count(*) FILTER (WHERE state='failed')::int, 0,
      min(created_at) FILTER (WHERE state='pending') FROM app.push_deliveries
    UNION ALL
    SELECT 'driver_sms', count(*) FILTER (WHERE state IN ('pending','sending'))::int,
      count(*) FILTER (WHERE state='failed')::int,
      count(*) FILTER (WHERE state='unknown')::int,
      min(created_at) FILTER (WHERE state IN ('pending','sending')) FROM app.driver_sms_outbox
    UNION ALL
    SELECT 'payment_events', count(*) FILTER (WHERE state='ready')::int,
      count(*) FILTER (WHERE state='quarantined')::int, 0,
      min(received_at) FILTER (WHERE state='ready') FROM app.payment_events
  `)
  ).rows;
  return {
    generatedAt: now.toISOString(),
    schedulerEnabled: enabled,
    groups: states.map((state) => {
      const policy = SCHEDULER_GROUPS[state.name];
      let next: number;
      if ('intervalSeconds' in policy)
        next =
          (Math.floor(now.getTime() / (policy.intervalSeconds * 1000)) + 1) *
          policy.intervalSeconds *
          1000;
      else {
        next = Date.parse(now.toISOString().slice(0, 10)) + policy.utcMinute * 60_000;
        if (next <= now.getTime()) next += 86_400_000;
      }
      const running =
        state.lastStartedSeconds > Math.max(state.lastSuccessSeconds, state.lastFailureSeconds);
      return {
        name: state.name,
        state: !enabled
          ? 'disabled'
          : state.failed
            ? 'failed'
            : state.overdue
              ? 'overdue'
              : running
                ? 'running'
                : state.lastSuccessSeconds
                  ? 'healthy'
                  : 'waiting',
        lastStartedAt: state.lastStartedSeconds
          ? new Date(state.lastStartedSeconds * 1000).toISOString()
          : null,
        lastSucceededAt: state.lastSuccessSeconds
          ? new Date(state.lastSuccessSeconds * 1000).toISOString()
          : null,
        lastFailedAt: state.lastFailureSeconds
          ? new Date(state.lastFailureSeconds * 1000).toISOString()
          : null,
        nextWindowAt: enabled ? new Date(next).toISOString() : null,
      };
    }),
    queues: queues.map((queue) => ({
      name: queue.name,
      pending: queue.pending,
      failed: queue.failed,
      unknown: queue.unknown,
      oldestPendingAt: queue.oldest_pending_at?.toISOString() ?? null,
    })),
  };
}
