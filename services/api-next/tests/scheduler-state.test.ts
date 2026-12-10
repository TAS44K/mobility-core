import assert from 'node:assert/strict';
import test from 'node:test';
import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import type { Pool } from 'pg';
import {
  SCHEDULER_GROUPS,
  expectedSchedulerSlots,
  schedulerGroupState,
  type SchedulerGroup,
  type SchedulerRow,
} from '../src/observability/scheduler-state.js';
import { observeBusiness } from '../src/observability/metrics.js';
import { scheduledGroups } from '../src/runtime/job-schedule.js';
import { JOBS } from '../src/runtime/maintenance.js';

const now = new Date('2026-11-24T00:45:00Z');
const epoch = (value: string) => Date.parse(value) / 1000;
const empty = (name: SchedulerGroup): SchedulerRow => ({
  name,
  last_started: 0,
  last_success: 0,
  last_failure: 0,
  incomplete_started: 0,
  slot_completed: false,
});

test('monitoring covers every scheduled group and every worker with fixed labels', () => {
  const groups = scheduledGroups(new Date('2026-11-24T23:59:00Z'));
  assert.deepEqual(Object.keys(SCHEDULER_GROUPS).sort(), groups.map((group) => group.name).sort());
  assert.deepEqual(
    [...new Set(groups.flatMap((group) => group.jobs.map((job) => job.job)))].sort(),
    [...JOBS].sort(),
  );
  const slots = expectedSchedulerSlots(now);
  assert.equal(slots.asks, 'scheduler:asks:2026-11-23');
  assert.equal(slots.nightly, 'scheduler:nightly:2026-11-23');
  assert.equal(slots.defaults, 'scheduler:defaults:2026-11-24');
  assert.equal(slots['no-shows-catch-up'], 'scheduler:no-shows-catch-up:2026-11-23');
});

test('daily deadlines use the due slot, not a recent completion of another service day', () => {
  const activation = epoch('2026-11-23T12:00:00Z');
  assert.equal(schedulerGroupState(empty('asks'), now, activation).overdue, true);
  assert.equal(
    schedulerGroupState(
      { ...empty('asks'), last_success: now.getTime() / 1000 - 1 },
      now,
      activation,
    ).overdue,
    true,
  );
  assert.equal(
    schedulerGroupState({ ...empty('asks'), slot_completed: true }, now, activation).overdue,
    false,
  );
  assert.equal(
    schedulerGroupState(empty('asks'), now, epoch('2026-11-24T00:20:00Z')).overdue,
    false,
    "a first deployment does not owe yesterday's work",
  );
});

test('periodic grace, durable failures and interrupted work recover after a later success', () => {
  const seconds = now.getTime() / 1000;
  assert.equal(schedulerGroupState(empty('push'), now, seconds - 300).overdue, false);
  assert.equal(schedulerGroupState(empty('push'), now, seconds - 301).overdue, true);
  assert.equal(
    schedulerGroupState({ ...empty('messages'), last_failure: seconds - 30 }, now, seconds - 100)
      .failed,
    true,
  );
  assert.equal(
    schedulerGroupState(
      { ...empty('privacy'), incomplete_started: seconds - 901 },
      now,
      seconds - 1000,
    ).failed,
    true,
  );
  assert.equal(
    schedulerGroupState(
      { ...empty('privacy'), incomplete_started: seconds - 901, last_success: seconds - 1 },
      now,
      seconds - 1000,
    ).failed,
    false,
  );
  assert.equal(
    schedulerGroupState(
      { ...empty('messages'), last_failure: seconds - 30, last_success: seconds - 1 },
      now,
      seconds - 1000,
    ).failed,
    false,
  );
});

test('exported scheduler metrics do not report healthy zeros when the audit query fails', async () => {
  for (const scenario of ['disabled', 'healthy', 'query-failed']) {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
    const provider = new MeterProvider({ readers: [reader] });
    metrics.setGlobalMeterProvider(provider);
    let auditQueries = 0;
    const client = {
      query: async (sql: string) => {
        if (sql.includes('AS inbox_ready'))
          return {
            rows: [
              Object.fromEntries(
                [
                  'inbox_ready',
                  'inbox_oldest_ready_seconds',
                  'inbox_quarantined',
                  'purchases_unresolved',
                  'purchases_unresolved_oldest_seconds',
                  'trips_active',
                  'trips_stale_gps',
                  'trips_unassigned_today',
                  'boarded_today',
                  'no_shows_today',
                  'reserved_today',
                ].map((key) => [key, 0]),
              ),
            ],
          };
        auditQueries++;
        if (scenario === 'query-failed') throw new Error('synthetic database failure');
        if (sql.includes('activation_seconds'))
          return { rows: [{ activation_seconds: Date.now() / 1000 - 3600 }] };
        return {
          rows: Object.keys(SCHEDULER_GROUPS).map((name) => ({
            ...empty(name as SchedulerGroup),
            last_failure: name === 'messages' ? Date.now() / 1000 - 10 : 0,
          })),
        };
      },
    } as unknown as Pool;
    try {
      observeBusiness(client, 300, scenario !== 'disabled');
      await reader.forceFlush();
      const points = new Map(
        exporter
          .getMetrics()
          .flatMap((batch) => batch.scopeMetrics.flatMap((scope) => scope.metrics))
          .map((metric) => [metric.descriptor.name, metric.dataPoints] as const),
      );
      assert.equal(
        points.get('trotxi_scheduler_enabled')?.[0]?.value,
        scenario === 'disabled' ? 0 : 1,
      );
      if (scenario === 'healthy') {
        const failures = points.get('trotxi_scheduler_group_failed')!;
        assert.deepEqual(
          failures.map((point) => point.attributes.group).sort(),
          Object.keys(SCHEDULER_GROUPS).sort(),
        );
        assert.equal(failures.find((point) => point.attributes.group === 'messages')?.value, 1);
        assert.ok(failures.every((point) => Object.keys(point.attributes).join() === 'group'));
        assert.equal(points.get('trotxi_scheduler_reporting')?.[0]?.value, 1);
      } else {
        assert.equal((points.get('trotxi_scheduler_reporting') ?? []).length, 0);
        assert.equal((points.get('trotxi_scheduler_group_failed') ?? []).length, 0);
      }
      if (scenario === 'disabled') assert.equal(auditQueries, 0);
    } finally {
      await provider.shutdown();
      metrics.disable();
    }
  }
});
