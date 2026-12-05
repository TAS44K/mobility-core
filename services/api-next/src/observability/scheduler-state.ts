import type { PoolClient } from 'pg';
import { scheduledGroups } from '../runtime/job-schedule.js';

/** Bounded metric labels. A schedule change must update the coverage test too. */
export const SCHEDULER_GROUPS = {
  push: { intervalSeconds: 60, graceSeconds: 240 },
  messages: { intervalSeconds: 60, graceSeconds: 240 },
  'report-schedules': { intervalSeconds: 60, graceSeconds: 240 },
  payments: { intervalSeconds: 900, graceSeconds: 900 },
  privacy: { intervalSeconds: 300, graceSeconds: 600 },
  timetable: { intervalSeconds: 3600, graceSeconds: 1800 },
  'no-shows-catch-up': { utcMinute: 0, graceSeconds: 1800 },
  defaults: { utcMinute: 0, graceSeconds: 1800 },
  nightly: { utcMinute: 90, graceSeconds: 1800 },
  asks: { utcMinute: 1260, graceSeconds: 1800 },
  'no-shows': { utcMinute: 1410, graceSeconds: 1800 },
} as const;
export type SchedulerGroup = keyof typeof SCHEDULER_GROUPS;
export interface SchedulerRow {
  name: SchedulerGroup;
  last_started: number;
  last_success: number;
  last_failure: number;
  incomplete_started: number;
  slot_completed: boolean;
}
export interface SchedulerGroupState {
  name: SchedulerGroup;
  lastStartedSeconds: number;
  lastSuccessSeconds: number;
  lastFailureSeconds: number;
  failed: boolean;
  overdue: boolean;
}

export function expectedSchedulerSlots(now: Date): Record<SchedulerGroup, string> {
  const midnight = Date.parse(now.toISOString().slice(0, 10));
  // Yesterday's final eligibility window supplies daily groups not due yet today.
  // The actual schedule remains the source of the slot key, including catch-up dates.
  const slots = new Map(
    [...scheduledGroups(new Date(midnight - 1)), ...scheduledGroups(now)].map((group) => [
      group.name,
      group.key,
    ]),
  );
  return Object.fromEntries(
    Object.keys(SCHEDULER_GROUPS).map((name) => {
      const key = slots.get(name);
      if (!key) throw new Error('scheduler_observation_coverage_missing');
      return [name, key];
    }),
  ) as Record<SchedulerGroup, string>;
}

export function schedulerGroupState(
  row: SchedulerRow,
  now: Date,
  activatedAtSeconds: number,
): SchedulerGroupState {
  const seconds = now.getTime() / 1000;
  const policy = SCHEDULER_GROUPS[row.name];
  let overdue: boolean;
  if ('intervalSeconds' in policy) {
    overdue =
      seconds - (row.last_success || activatedAtSeconds) >
      policy.intervalSeconds + policy.graceSeconds;
  } else {
    let due = Date.parse(now.toISOString().slice(0, 10)) / 1000 + policy.utcMinute * 60;
    if (due > seconds) due -= 86_400;
    // A new environment does not owe work from before scheduling first existed.
    overdue =
      due >= activatedAtSeconds && seconds > due + policy.graceSeconds && !row.slot_completed;
  }
  const interrupted =
    row.incomplete_started > row.last_success && seconds - row.incomplete_started > 900;
  return {
    name: row.name,
    lastStartedSeconds: row.last_started,
    lastSuccessSeconds: row.last_success,
    lastFailureSeconds: row.last_failure,
    failed: row.last_failure > row.last_success || interrupted,
    overdue,
  };
}

const SNAPSHOT = `
SELECT e.name, x.* FROM unnest($1::text[], $2::text[]) AS e(name,slot)
LEFT JOIN LATERAL (
  SELECT COALESCE(max(extract(epoch FROM s.started_at)),0)::float8 AS last_started,
    COALESCE(max(extract(epoch FROM o.completed_at)) FILTER (WHERE o.state IN ('completed','no_work')),0)::float8 AS last_success,
    COALESCE(max(extract(epoch FROM o.completed_at)) FILTER (WHERE o.state='failed'),0)::float8 AS last_failure,
    COALESCE(max(extract(epoch FROM s.started_at)) FILTER (WHERE o.run_id IS NULL),0)::float8 AS incomplete_started,
    COALESCE(bool_or(s.operation=e.slot AND o.state IN ('completed','no_work')),false) AS slot_completed
  FROM app.maintenance_run_starts s
  LEFT JOIN app.maintenance_run_outcomes o ON o.run_id=s.id
  WHERE s.origin='worker' AND s.operation LIKE 'scheduler:%'
    AND split_part(s.operation,':',2)=e.name AND s.started_at>$3::timestamptz
) x ON true`;

/** One reader per exporter, not per request. Durable audits survive restarts.
 * Only fixed groups become labels; timestamped slots and user IDs never do.
 */
export class SchedulerStateReader {
  private activatedAtSeconds?: number;
  constructor(
    private readonly client: Pick<PoolClient, 'query'>,
    private readonly startedAt = new Date(),
  ) {}

  async read(now = new Date()): Promise<SchedulerGroupState[]> {
    const names = Object.keys(SCHEDULER_GROUPS) as SchedulerGroup[];
    if (this.activatedAtSeconds === undefined) {
      const first = (
        await this.client.query<{ activation_seconds: number | null }>(
          `
        SELECT extract(epoch FROM min(x.started_at))::float8 AS activation_seconds
        FROM unnest($1::text[]) AS e(name)
        LEFT JOIN LATERAL (
          SELECT s.started_at FROM app.maintenance_run_starts s
          WHERE s.origin='worker' AND s.operation LIKE 'scheduler:%'
            AND split_part(s.operation,':',2)=e.name ORDER BY s.started_at,s.id LIMIT 1
        ) x ON true`,
          [[...names, 'enabled']],
        )
      ).rows[0]?.activation_seconds;
      if (first != null) this.activatedAtSeconds = first;
    }
    const slots = expectedSchedulerSlots(now);
    const rows = (
      await this.client.query<SchedulerRow>(SNAPSHOT, [
        names,
        names.map((name) => slots[name]),
        new Date(now.getTime() - 2 * 86_400_000).toISOString(),
      ])
    ).rows;
    if (rows.length !== names.length || new Set(rows.map((row) => row.name)).size !== names.length)
      throw new Error('scheduler_observation_incomplete');
    return rows.map((row) =>
      schedulerGroupState(row, now, this.activatedAtSeconds ?? this.startedAt.getTime() / 1000),
    );
  }
}
