import { metrics } from '@opentelemetry/api';
import type { Counter } from '@opentelemetry/api';
import type { Pool, PoolClient } from 'pg';
import { SchedulerStateReader } from './scheduler-state.js';
import { SMS_FAILURES, type SmsFailure } from '../notifications/mnotify.js';

/**
 * The business signals Grafana alerts on.
 *
 * Two failures in one week were silent until a person noticed. A paid
 * subscription sat unapplied for hours because nothing drained the webhook
 * inbox. And the job meant to drain it failed on every run for a day, before
 * it ever reached this service, so no request metric could have seen it.
 *
 * Both show up in one number: how long the oldest unprocessed webhook has been
 * waiting. It climbs whether the job fails, never runs, or runs and fails
 * quietly. So the state here is read from the database, not counted as events
 * pass through this process, which also means it survives a restart.
 *
 * Instruments are created on first use. The metrics API has no proxy: a meter
 * taken before the SDK registers its provider stays a no-op for good.
 */
const METER = 'trotxi';

let jobRuns: Counter | undefined;
let smsSends: Counter | undefined;
let cacheEvents: Counter | undefined;

const PUBLIC_CACHES = ['route_catalog', 'geometry'] as const;
const CACHE_EVENTS = [
  'hit',
  'miss',
  'coalesced',
  'expired',
  'evicted',
  'invalidated',
  'oversize',
  'load_error',
] as const;
export type PublicCacheName = (typeof PUBLIC_CACHES)[number];

// Neither a cache key nor a request attribute belongs in a metric label.
export function recordCacheEvent(
  cache: PublicCacheName,
  event: (typeof CACHE_EVENTS)[number],
  count = 1,
): void {
  cacheEvents ??= metrics.getMeter(METER).createCounter('trotxi_cache_events', {
    description: 'Public read cache lookups, removals and load failures.',
  });
  cacheEvents.add(count, { cache, event });
}

export function observeCaches(): void {
  for (const cache of PUBLIC_CACHES)
    for (const event of CACHE_EVENTS) recordCacheEvent(cache, event, 0);
}

/**
 * A maintenance response only succeeded if nothing inside it failed. HTTP 200
 * means the batch ran, not that every item in it did: the same rule the worker
 * applies through jobFailed.
 */
export function batchFailed(status: number, body: unknown): boolean {
  if (status < 200 || status >= 300) return true;
  const failed = (value: unknown): boolean => {
    if (!value || typeof value !== 'object') return false;
    const record = value as Record<string, unknown>;
    if (typeof record.failed === 'number' && record.failed > 0) return true;
    if (Array.isArray(record.failures) && record.failures.length > 0) return true;
    return Object.values(record).some(failed);
  };
  return failed(body);
}

/** One scheduled job run, by operation and outcome. */
export function recordJob(operation: string, status: number, payload: unknown): void {
  jobRuns ??= metrics
    .getMeter(METER)
    .createCounter('trotxi_job_runs', { description: 'Scheduled maintenance job runs.' });
  let body: unknown = payload;
  if (typeof payload === 'string') {
    try {
      body = JSON.parse(payload);
    } catch {
      body = null;
    }
  }
  // Not `job`: Prometheus reserves that label for the service, and the OTLP
  // conversion overwrites it, which would fold every job into one series.
  jobRuns.add(1, {
    operation,
    outcome: batchFailed(status, body) ? 'failed' : 'succeeded',
  });
}

type SmsChannel = 'otp' | 'driver';
const SMS_CHANNELS = ['otp', 'driver'] as const satisfies readonly SmsChannel[];

function smsCounter(): Counter {
  return (smsSends ??= metrics
    .getMeter(METER)
    .createCounter('trotxi_sms_sends', { description: 'SMS send attempts by provider outcome.' }));
}

/**
 * One SMS send attempt, by channel and provider outcome.
 *
 * HTTP instrumentation ignores api.mnotify.com, because mNotify puts its key
 * in the query string, so without this counter a provider refusal leaves no
 * trace at all: the commuter challenge is scrubbed and the driver outbox row
 * records only that it failed. On 2026-12-13 mNotify stopped accepting codes
 * because the sender ID was not registered for OTP, and nothing here could
 * have said so. Both labels come from fixed sets, never a phone number, a
 * provider body or a message id.
 */
export function recordSms(channel: SmsChannel, outcome: SmsFailure | 'sent'): void {
  smsCounter().add(1, { channel, outcome });
}

/**
 * Export every channel and outcome at zero, at start-up.
 *
 * A counter series that first appears with the value 1 never rose from
 * anything, so `increase()` over it reads zero and the alert on the first
 * refusal never fires. At pilot volume the first refusal can be the only
 * attempt for hours, which is exactly the case this has to catch.
 */
export function observeSms(): void {
  const counter = smsCounter();
  for (const channel of SMS_CHANNELS)
    for (const outcome of [...SMS_FAILURES, 'sent'] as const) counter.add(0, { channel, outcome });
}

export interface BusinessState {
  inboxReady: number;
  inboxOldestReadySeconds: number;
  inboxQuarantined: number;
  purchasesUnresolved: number;
  purchasesUnresolvedOldestSeconds: number;
  tripsActive: number;
  tripsStaleGps: number;
  tripsUnassignedToday: number;
  boardedToday: number;
  noShowsToday: number;
  reservedToday: number;
}

/**
 * One statement, so every gauge in an export is from the same instant.
 *
 * Stale uses the same threshold as the ops board, so Grafana and the
 * dispatcher's screen never disagree about which bus has gone quiet.
 */
const STATE = `
  SELECT
    (SELECT count(*) FROM app.payment_events WHERE state = 'ready')::int AS inbox_ready,
    COALESCE((SELECT extract(epoch FROM clock_timestamp() - min(received_at))
      FROM app.payment_events WHERE state = 'ready'), 0)::int AS inbox_oldest_ready_seconds,
    (SELECT count(*) FROM app.payment_events WHERE state = 'quarantined')::int AS inbox_quarantined,
    (SELECT count(*) FROM app.purchases
      WHERE state IN ('awaiting_payment', 'processing', 'review_required'))::int AS purchases_unresolved,
    COALESCE((SELECT extract(epoch FROM clock_timestamp() - min(created_at)) FROM app.purchases
      WHERE state IN ('awaiting_payment', 'processing', 'review_required')), 0)::int
      AS purchases_unresolved_oldest_seconds,
    (SELECT count(*) FROM app.trips WHERE status = 'active')::int AS trips_active,
    (SELECT count(*) FROM app.trips t
      LEFT JOIN app.trip_live_positions lp ON lp.trip_id = t.id
      WHERE t.status = 'active'
        AND (lp.effective_captured_at IS NULL
          OR lp.effective_captured_at < clock_timestamp() - make_interval(secs => $1)))::int
      AS trips_stale_gps,
    (SELECT count(*) FROM app.trips
      WHERE status = 'scheduled' AND service_date = $2::date
        AND (assigned_driver_id IS NULL OR vehicle_id IS NULL))::int AS trips_unassigned_today,
    (SELECT count(*) FROM app.reservations
      WHERE service_date = $2::date AND status = 'boarded')::int AS boarded_today,
    (SELECT count(*) FROM app.reservations
      WHERE service_date = $2::date AND status = 'no_show')::int AS no_shows_today,
    (SELECT count(*) FROM app.reservations
      WHERE service_date = $2::date AND status = 'reserved')::int AS reserved_today`;

/** Accra is on UTC with no daylight saving, the same assumption the board states. */
const serviceDay = (now: Date) => now.toISOString().slice(0, 10);

export async function readBusinessState(
  client: Pick<PoolClient, 'query'>,
  options: { staleAfterSeconds: number; now?: Date },
): Promise<BusinessState> {
  const row = (
    await client.query(STATE, [options.staleAfterSeconds, serviceDay(options.now ?? new Date())])
  ).rows[0];
  return {
    inboxReady: row.inbox_ready,
    inboxOldestReadySeconds: row.inbox_oldest_ready_seconds,
    inboxQuarantined: row.inbox_quarantined,
    purchasesUnresolved: row.purchases_unresolved,
    purchasesUnresolvedOldestSeconds: row.purchases_unresolved_oldest_seconds,
    tripsActive: row.trips_active,
    tripsStaleGps: row.trips_stale_gps,
    tripsUnassignedToday: row.trips_unassigned_today,
    boardedToday: row.boarded_today,
    noShowsToday: row.no_shows_today,
    reservedToday: row.reserved_today,
  };
}

const GAUGES: [keyof BusinessState, string, string][] = [
  ['inboxReady', 'trotxi_payment_inbox_ready', 'Paystack events received and not yet processed.'],
  [
    'inboxOldestReadySeconds',
    'trotxi_payment_inbox_oldest_ready_seconds',
    'How long the oldest unprocessed Paystack event has waited. Climbs when nothing drains.',
  ],
  [
    'inboxQuarantined',
    'trotxi_payment_inbox_quarantined',
    'Paystack events set aside for a person to look at.',
  ],
  [
    'purchasesUnresolved',
    'trotxi_purchases_unresolved',
    'Purchases awaiting payment, processing, or needing review. Each one blocks that rider from checkout.',
  ],
  [
    'purchasesUnresolvedOldestSeconds',
    'trotxi_purchases_unresolved_oldest_seconds',
    'Age of the oldest unresolved purchase.',
  ],
  ['tripsActive', 'trotxi_trips_active', 'Runs in progress.'],
  ['tripsStaleGps', 'trotxi_trips_stale_gps', 'Runs in progress whose bus has stopped reporting.'],
  [
    'tripsUnassignedToday',
    'trotxi_trips_unassigned_today',
    "Today's runs still missing a driver or a bus.",
  ],
  ['boardedToday', 'trotxi_reservations_boarded_today', 'Riders boarded today.'],
  ['noShowsToday', 'trotxi_reservations_no_shows_today', 'Riders marked absent today.'],
  ['reservedToday', 'trotxi_reservations_reserved_today', 'Seats held today and not yet settled.'],
];

/**
 * What the platform kills the process for. The V8 heap limit is sized for the
 * machine, not the plan, so heap used against it reads comfortable right up to
 * the moment Render stops a 256 MB instance for exceeding its memory. Resident
 * memory is the number that plan limit is enforced on. CPU time is a counter;
 * its rate is the share of a core in use.
 */
export function observeProcess(): void {
  const meter = metrics.getMeter(METER);
  const rss = meter.createObservableGauge('process.memory.usage', {
    description: 'Resident memory of the API process.',
    unit: 'By',
  });
  const cpu = meter.createObservableCounter('process.cpu.time', {
    description: 'CPU time used by the API process.',
    unit: 's',
  });
  meter.addBatchObservableCallback(
    (observer) => {
      observer.observe(rss, process.memoryUsage.rss());
      const usage = process.cpuUsage();
      observer.observe(cpu, usage.user / 1e6, { 'cpu.mode': 'user' });
      observer.observe(cpu, usage.system / 1e6, { 'cpu.mode': 'system' });
    },
    [rss, cpu],
  );
}

/**
 * Read the state once per export and publish every gauge from it. A query that
 * fails publishes nothing for that interval rather than a false zero, which a
 * "stopped reporting" alert in Grafana then catches.
 */
export function observeBusiness(
  pool: Pool,
  staleAfterSeconds: number,
  schedulerEnabled = false,
): void {
  const meter = metrics.getMeter(METER);
  const gauges = GAUGES.map(([key, name, description]) => ({
    key,
    gauge: meter.createObservableGauge(name, { description }),
  }));
  const scheduler = new SchedulerStateReader(pool);
  const enabled = meter.createObservableGauge('trotxi_scheduler_enabled');
  const reporting = meter.createObservableGauge('trotxi_scheduler_reporting');
  const failed = meter.createObservableGauge('trotxi_scheduler_group_failed');
  const overdue = meter.createObservableGauge('trotxi_scheduler_group_overdue');
  const lastSuccess = meter.createObservableGauge(
    'trotxi_scheduler_last_success_timestamp_seconds',
  );
  meter.addBatchObservableCallback(
    async (observer) => {
      observer.observe(enabled, schedulerEnabled ? 1 : 0);
      let state: BusinessState;
      try {
        state = await readBusinessState(pool, { staleAfterSeconds });
      } catch {
        return;
      }
      for (const { key, gauge } of gauges) observer.observe(gauge, state[key]);
      if (schedulerEnabled) {
        try {
          const groups = await scheduler.read();
          for (const group of groups) {
            const labels = { group: group.name };
            observer.observe(failed, group.failed ? 1 : 0, labels);
            observer.observe(overdue, group.overdue ? 1 : 0, labels);
            observer.observe(lastSuccess, group.lastSuccessSeconds, labels);
          }
          observer.observe(reporting, 1);
        } catch {
          // Absence, never false health. The dedicated reporting alert sees it.
        }
      }
    },
    [...gauges.map((g) => g.gauge), enabled, reporting, failed, overdue, lastSuccess],
  );
}
