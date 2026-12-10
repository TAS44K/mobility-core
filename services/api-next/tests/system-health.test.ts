import assert from 'node:assert/strict';
import { readSystemHealth } from '../src/observability/system-health.js';
import { SCHEDULER_GROUPS } from '../src/observability/scheduler-state.js';
import test from 'node:test';
import type { PoolClient } from 'pg';

test('system health preserves exact UTC eligibility across midnight and fails closed without evidence', async () => {
  const now = new Date('2026-11-24T23:59:59.500Z');
  const client = {
    query: async (sql: string) => {
      if (sql.includes('activation_seconds'))
        return { rows: [{ activation_seconds: now.getTime() / 1000 - 86400 }] };
      if (sql.includes('SELECT e.name'))
        return {
          rows: Object.keys(SCHEDULER_GROUPS).map((name) => ({
            name,
            last_started: now.getTime() / 1000 - 90,
            last_success: now.getTime() / 1000 - 60,
            last_failure: 0,
            incomplete_started: 0,
            slot_completed: true,
          })),
        };
      return {
        rows: [
          {
            name: 'email',
            pending: 1,
            failed: 2,
            unknown: 3,
            oldest_pending_at: new Date('2026-11-24T23:00:00Z'),
          },
        ],
      };
    },
  };
  const health = await readSystemHealth(
    client as unknown as PoolClient,
    true,
    now,
    new Date('2026-11-23T00:00:00Z'),
  );
  assert.deepEqual(health.groups.map((g) => g.name).sort(), Object.keys(SCHEDULER_GROUPS).sort());
  for (const group of health.groups) {
    assert.equal(group.state, 'healthy');
    assert.ok(group.nextWindowAt! > now.toISOString());
  }
  for (const name of [
    'push',
    'messages',
    'report-schedules',
    'payments',
    'privacy',
    'timetable',
    'defaults',
    'no-shows-catch-up',
  ])
    assert.equal(
      health.groups.find((g) => g.name === name)!.nextWindowAt,
      '2026-11-25T00:00:00.000Z',
    );
  assert.equal(
    health.groups.find((g) => g.name === 'nightly')!.nextWindowAt,
    '2026-11-25T01:30:00.000Z',
  );
  assert.equal(
    health.groups.find((g) => g.name === 'asks')!.nextWindowAt,
    '2026-11-25T21:00:00.000Z',
  );
  assert.equal(
    health.groups.find((g) => g.name === 'no-shows')!.nextWindowAt,
    '2026-11-25T23:30:00.000Z',
  );
  assert.equal(health.queues[0]!.oldestPendingAt, '2026-11-24T23:00:00.000Z');
  const disabled = await readSystemHealth(
    client as unknown as PoolClient,
    false,
    now,
    new Date('2026-11-23T00:00:00Z'),
  );
  assert.ok(disabled.groups.every((g) => g.state === 'disabled' && g.nextWindowAt === null));
  await assert.rejects(
    () =>
      readSystemHealth(
        {
          query: async () => {
            throw new Error('Evidence unavailable');
          },
        } as unknown as PoolClient,
        true,
        now,
        now,
      ),
    /Evidence unavailable/,
  );
});
