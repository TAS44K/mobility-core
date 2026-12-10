import { type ReportMail } from '../notifications/report-mail.js';
import type { Pool, PoolClient } from 'pg';
import type { Actor, Body, Outcome } from './service.js';
import { fail } from './errors.js';

export const reportReads = [
  'listOpsReportRecipients',
  'listOpsReportSchedules',
  'getOpsReportSchedule',
  'getOpsReportRunFile',
  'getOpsReportRun',
  'listOpsReportHistory',
  'listOpsReportRuns',
] as const;
export type ReportRead = (typeof reportReads)[number];
const eligible = "u.role='admin' AND u.deleted_at IS NULL AND NOT u.ops_invite_pending";
const scheduleData = `jsonb_build_object('id',s.id,'name',s.name,'report',s.report,'format',s.format,
  'frequency',s.frequency,'localTime',to_char(s.local_time,'HH24:MI'),'timezone',s.timezone,
  'createdAt',to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'nextRunAt',to_char(s.next_run_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'recipients',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',u.display_name) ORDER BY u.id)
  FROM app.ops_report_recipients r JOIN app.users u ON u.id=r.user_id WHERE r.schedule_id=s.id),'[]'::jsonb))`;
export function normalizeReportSchedule(input: Body): Body {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (
    !name ||
    name.length > 100 ||
    input.report !== 'network_performance' ||
    input.format !== 'csv' ||
    input.timezone !== 'Africa/Accra' ||
    !['daily', 'weekly', 'monthly'].includes(String(input.frequency)) ||
    typeof input.localTime !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.localTime)
  )
    fail(
      400,
      'invalid_report_schedule',
      'Choose a supported report, name, frequency and delivery time.',
    );
  if (
    !Array.isArray(input.recipientIds) ||
    input.recipientIds.length === 0 ||
    input.recipientIds.length > 100
  )
    fail(400, 'invalid_recipients', 'Select between one and 100 eligible recipients.');
  const ids = input.recipientIds
    .map((id) => {
      if (
        typeof id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      )
        fail(400, 'invalid_recipients', 'Select recipients from the reporting directory.');
      return id.toLowerCase();
    })
    .sort();
  if (new Set(ids).size !== ids.length)
    fail(400, 'invalid_recipients', 'Each recipient may appear only once.');
  return { ...input, name, recipientIds: ids };
}
// Count unique members with a verified recipient-mail-server receipt. Until
// every member has one, an exact roster-wide delivered total remains unknown.
const receiptCounts = `LEFT JOIN LATERAL (
  SELECT count(DISTINCT e.user_id) FILTER (WHERE v.attempt_id IS NOT NULL)::int AS confirmed,
    bool_or(e.report_receipt_enabled AND e.first_attempt_at IS NOT NULL) AS observed
  FROM app.email_outbox e LEFT JOIN app.report_mail_receipts v ON v.attempt_id=e.id
  WHERE e.kind='scheduled_report' AND e.source_id=r.id
) receipt_counts ON true`;
const runData = `jsonb_build_object(
  'id',r.id,'dueAt',to_char(r.due_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'status',r.status,'recipientCount',(SELECT count(*)::int FROM app.ops_report_run_recipients rr WHERE rr.run_id=r.id),
  'deliveredCount',CASE WHEN receipt_counts.confirmed>0 AND
    receipt_counts.confirmed=(SELECT count(*) FROM app.ops_report_run_recipients rr WHERE rr.run_id=r.id) THEN receipt_counts.confirmed END,
  'mailServerConfirmedCount',CASE WHEN receipt_counts.observed THEN receipt_counts.confirmed END,'fileAvailable',f.run_id IS NOT NULL,
  'filePeriod',CASE WHEN f.run_id IS NOT NULL THEN jsonb_build_object('fromDate',f.from_date,'toDate',f.to_date) END)`;

const deliverySummary = `(SELECT jsonb_build_object(
  'recordedRecipientCount',count(e.id),'unavailableRecipientCount',count(*) FILTER (WHERE e.id IS NULL),
  'queuedCount',count(*) FILTER (WHERE e.state='pending' AND e.attempts=0),
  'retryingCount',count(*) FILTER (WHERE e.state='pending' AND e.attempts>0),
  'acceptedCount',count(*) FILTER (WHERE e.state='accepted'),
  'failedCount',count(*) FILTER (WHERE e.state='failed'),'cancelledCount',count(*) FILTER (WHERE e.state='cancelled'),
  'unknownCount',count(*) FILTER (WHERE e.state='unknown'))
  FROM app.ops_report_run_recipients rr LEFT JOIN LATERAL (
    SELECT id,state,attempts FROM app.email_outbox WHERE kind='scheduled_report'
      AND source_id=rr.run_id AND user_id=rr.user_id ORDER BY created_at DESC,id DESC LIMIT 1
  ) e ON true WHERE rr.run_id=r.id)`;
const historyData = `${runData} || jsonb_build_object(
  'scheduleId',s.id,'scheduleName',s.name,'deliverySummary',${deliverySummary},
  'generatedAt',to_char(f.generated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`;

const ownerRunTables = `FROM app.ops_report_runs r
  JOIN app.ops_report_schedules s ON s.id=r.schedule_id
  JOIN app.users u ON u.id=s.owner_id
  LEFT JOIN app.ops_report_run_files f ON f.run_id=r.id ${receiptCounts}`;

const attemptStatus = `CASE WHEN e.state='pending' AND e.attempts>0 THEN 'retrying'
  WHEN e.state='pending' THEN 'queued' ELSE e.state END`;

// Only this dedicated mail kind names a scheduled run as its source and a roster member as its user.
const recipientAttempts = `LEFT JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object(
    'id',e.id,'status',${attemptStatus},'queuedAt',to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'firstAttemptAt',to_char(e.first_attempt_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'transportAttempts',e.attempts,'reason',e.failure_code,'providerAcceptanceId',e.provider_id,
    'mailServerAcceptedAt',to_char(v.mail_server_accepted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    ORDER BY e.created_at DESC,e.id DESC) AS items, min(v.mail_server_accepted_at) AS confirmed_at
  FROM app.email_outbox e LEFT JOIN app.report_mail_receipts v ON v.attempt_id=e.id WHERE e.kind='scheduled_report' AND e.source_id=rr.run_id AND e.user_id=rr.user_id
) history ON true`;

export async function readReportRun(
  c: PoolClient,
  actor: Actor,
  id: string,
  mailAvailable = false,
) {
  const result = await c.query<{ data: Body }>(
    `SELECT ${historyData} || jsonb_build_object('recipients',COALESCE((
       SELECT jsonb_agg(jsonb_build_object(
           'id',rr.user_id,'name',CASE WHEN u.deleted_at IS NULL THEN u.display_name END,
           'currentEligibility',CASE WHEN u.id IS NULL THEN 'unavailable'
             WHEN ${eligible} THEN 'eligible'
             ELSE 'ineligible' END,'deliveryStatus',coalesce(history.items->0->>'status','unavailable'),
           'attempts',coalesce(history.items,'[]'::jsonb),
           'mailServerAcceptedAt',to_char(history.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'retryAvailable',$3::boolean AND history.confirmed_at IS NULL AND coalesce(history.items->0->>'status'='failed' AND history.items->0->>'reason'='provider_rejected'
             AND ${eligible} AND u.email IS NOT NULL AND (u.report_email_verified_at IS NOT NULL OR EXISTS (
               SELECT 1 FROM app.email_credentials v WHERE v.user_id=u.id AND v.email=lower(u.email) AND v.verified_at IS NOT NULL)),false))
           ORDER BY rr.user_id)
       FROM app.ops_report_run_recipients rr LEFT JOIN app.users u ON u.id=rr.user_id
       ${recipientAttempts} WHERE rr.run_id=r.id), '[]'::jsonb)) AS data
     ${ownerRunTables} WHERE r.id=$1 AND s.owner_id=$2 AND ${eligible}`,
    [id, actor.userId, mailAvailable],
  );
  const row = result.rows[0];
  if (!row) fail(404, 'not_found', 'Report run not found.');
  return row.data;
}

export async function lockReportRetry(
  c: PoolClient,
  actor: Actor,
  runId: string,
  recipientId?: string,
) {
  const run = await c.query(
    `SELECT r.id FROM app.ops_report_runs r
    JOIN app.ops_report_schedules s ON s.id=r.schedule_id
    JOIN app.users u ON u.id=s.owner_id
    WHERE r.id=$1 AND s.owner_id=$2 AND ${eligible}
      AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM app.ops_report_run_recipients
        WHERE run_id=r.id AND user_id=$3))`,
    [runId, actor.userId, recipientId ?? null],
  );
  if (!run.rowCount) fail(404, 'not_found', 'Report run or recipient not found.');
  // Single-person and whole-run requests share a lock. Roster rows are append-only.
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`report-retry:${runId}`]);
}

export async function retryReportDeliveries(
  c: PoolClient,
  actor: Actor,
  runId: string,
  body: Body,
  mail?: ReportMail,
): Promise<Outcome> {
  if (!mail) fail(503, 'email_unavailable', 'Report email is unavailable.');
  // Hold current authority and all existing run attempts stable while comparing the submitted set.
  // The sender also locks users before outbox rows.
  await c.query(
    `SELECT id FROM app.users WHERE id=$2 OR id IN
    (SELECT user_id FROM app.ops_report_run_recipients WHERE run_id=$1) ORDER BY id FOR SHARE`,
    [runId, actor.userId],
  );
  await c.query(
    `SELECT id FROM app.email_outbox WHERE kind='scheduled_report' AND source_id=$1
    ORDER BY user_id,id FOR UPDATE`,
    [runId],
  );
  const detail = await readReportRun(c, actor, runId, true);
  type Pair = { recipientId: string; previousAttemptId: string };
  const batch = Array.isArray(body.recipients);
  const selected = batch ? (body.recipients as Pair[]) : [body as Pair];
  const eligible = (
    detail.recipients as Array<{
      id: string;
      retryAvailable: boolean;
      attempts: Array<{ id: string }>;
    }>
  ).filter((person) => person.retryAvailable && (batch || person.id === body.recipientId));
  const expected = new Map(eligible.map((person) => [person.id, person.attempts[0]!.id]));
  if (
    expected.size !== selected.length ||
    selected.some((pair) => expected.get(pair.recipientId) !== pair.previousAttemptId)
  )
    fail(
      409,
      'report_retry_unavailable',
      'The unsuccessful recipients have changed. Refresh this run before retrying.',
    );
  for (const pair of selected) {
    const queued = await mail.queueReport(c, runId, pair.recipientId, pair.previousAttemptId);
    if (!queued)
      fail(409, 'report_retry_unavailable', 'A recipient changed or this retry already exists.');
  }
  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: { data: await readReportRun(c, actor, runId, true) },
  };
}

export async function readReportSchedule(c: PoolClient, actor: Actor, id: string) {
  const row = (
    await c.query<{ data: Body }>(
      `SELECT ${scheduleData} AS data FROM app.ops_report_schedules s
    WHERE s.owner_id=$1 AND s.id=$2`,
      [actor.userId, id],
    )
  ).rows[0];
  if (!row) fail(404, 'not_found', 'Report schedule not found.');
  return row.data;
}
export async function readReportRunFile(c: PoolClient, actor: Actor, runId: string) {
  const result = await c.query(
    `SELECT f.run_id AS "runId", f.from_date::text AS "fromDate", f.to_date::text AS "toDate",
       f.csv_text AS csv, encode(sha256(convert_to(f.csv_text,'UTF8')),'hex') AS sha256
     FROM app.ops_report_run_files f
     JOIN app.ops_report_runs r ON r.id=f.run_id
     JOIN app.ops_report_schedules s ON s.id=r.schedule_id
     JOIN app.users u ON u.id=s.owner_id
     WHERE f.run_id=$1 AND s.owner_id=$2 AND ${eligible}`,
    [runId, actor.userId],
  );
  if (!result.rowCount) fail(404, 'not_found', 'Report file unavailable.');
  return result.rows[0];
}

export async function createReportSchedule(
  c: PoolClient,
  actor: Actor,
  body: Body,
): Promise<Outcome> {
  const ids = body.recipientIds as string[];
  const users = await c.query(
    `SELECT u.id FROM app.users u WHERE u.id=ANY($1::uuid[]) AND ${eligible} ORDER BY u.id FOR SHARE`,
    [ids],
  );
  if (users.rows.length !== ids.length)
    fail(409, 'recipient_ineligible', 'One or more recipients no longer have reporting access.');
  const created = await c.query(
    `INSERT INTO app.ops_report_schedules(owner_id,name,report,format,frequency,local_time,timezone,next_run_at)
    VALUES ($1,$2,$3,$4,$5,$6::time,$7,app.next_ops_report_run($5,$6,clock_timestamp())) RETURNING id`,
    [
      actor.userId,
      body.name,
      body.report,
      body.format,
      body.frequency,
      body.localTime,
      body.timezone,
    ],
  );
  const id = created.rows[0].id as string;
  await c.query(
    'INSERT INTO app.ops_report_recipients(schedule_id,user_id) SELECT $1,v FROM unnest($2::uuid[]) AS v',
    [id, ids],
  );
  return {
    status: 201,
    headers: { 'Cache-Control': 'no-store' },
    body: { data: await readReportSchedule(c, actor, id) },
  };
}
export async function reportPage(
  c: PoolClient,
  actor: Actor,
  op: Exclude<ReportRead, 'getOpsReportSchedule' | 'getOpsReportRunFile' | 'getOpsReportRun'>,
  id: string | undefined,
  limit: number,
  cursor: { time: string; id: string } | null,
) {
  let rows: string;
  const params: unknown[] = [cursor?.time ?? null, cursor?.id ?? null, limit + 1];
  if (op === 'listOpsReportRecipients') {
    rows = `SELECT u.id,u.created_at,jsonb_build_object('id',u.id,'name',u.display_name) AS data FROM app.users u WHERE ${eligible}`;
  } else if (op === 'listOpsReportSchedules') {
    params.push(actor.userId);
    rows = `SELECT s.id,s.created_at,${scheduleData} AS data FROM app.ops_report_schedules s WHERE s.owner_id=$4`;
  } else if (op === 'listOpsReportHistory') {
    params.push(actor.userId);
    rows = `SELECT r.id,r.due_at AS created_at, ${historyData} AS data
      ${ownerRunTables} WHERE s.owner_id=$4 AND ${eligible}`;
  } else {
    await readReportSchedule(c, actor, id!);
    params.push(id);
    rows = `SELECT r.id,r.created_at,${runData} AS data
      FROM app.ops_report_runs r LEFT JOIN app.ops_report_run_files f ON f.run_id=r.id ${receiptCounts} WHERE r.schedule_id=$4`;
  }
  return (
    await c.query<{ id: string; cursor_time: string; data: Body }>(
      `SELECT id,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,data FROM (${rows}) AS t
    WHERE $1::timestamptz IS NULL OR (created_at,id)<($1::timestamptz,$2::uuid) ORDER BY created_at DESC,id DESC LIMIT $3`,
      params,
    )
  ).rows;
}

/** Materialise each due occurrence once. No email, download, or provider success is implied. */
export async function enqueueDueReportRuns(pool: Pool, limit: number, mail?: ReportMail) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const due = await c.query(
      `SELECT id,owner_id FROM app.ops_report_schedules WHERE next_run_at<=clock_timestamp()
      ORDER BY next_run_at,id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [limit],
    );
    for (const row of due.rows) {
      const owner = await c.query(
        `SELECT u.id FROM app.users u WHERE u.id=$1 AND ${eligible} FOR SHARE`,
        [row.owner_id],
      );
      const recipients = owner.rowCount
        ? (
            await c.query(
              `SELECT u.id FROM app.ops_report_recipients r JOIN app.users u ON u.id=r.user_id
        WHERE r.schedule_id=$1 AND ${eligible} ORDER BY u.id FOR SHARE OF u`,
              [row.id],
            )
          ).rows.map((person) => person.id)
        : [];
      const status = owner.rowCount
        ? recipients.length
          ? 'queued'
          : 'no_eligible_recipients'
        : 'owner_ineligible';
      const run = await c.query(
        `INSERT INTO app.ops_report_runs(schedule_id,due_at,status)
        SELECT id,next_run_at,$2 FROM app.ops_report_schedules WHERE id=$1 RETURNING id`,
        [row.id, status],
      );
      if (owner.rowCount) {
        // Use the 30 complete Accra service dates preceding the due date. Cadence
        // controls when to run. Excluding the partial due day makes delayed runs comparable.
        await c.query(
          `WITH period AS (
             SELECT (due_at AT TIME ZONE 'Africa/Accra')::date - 1 AS last_day
             FROM app.ops_report_runs WHERE id=$1
           ), totals AS (
             SELECT count(*) FILTER (WHERE status='completed') AS completed,
                    count(*) FILTER (WHERE status='cancelled') AS cancelled, count(*) AS total
             FROM app.trips, period WHERE service_date BETWEEN last_day-29 AND last_day
           )
           INSERT INTO app.ops_report_run_files(run_id,from_date,to_date,csv_text,generator_version)
           SELECT $1,last_day-29,last_day,format(
             E'from_date,to_date,completed_trips,cancelled_trips,other_departures\\r\\n%s,%s,%s,%s,%s\\r\\n',
             to_char(last_day-29,'YYYY-MM-DD'),to_char(last_day,'YYYY-MM-DD'),
             completed,cancelled,total-completed-cancelled),1 FROM period,totals`,
          [run.rows[0].id],
        );
      }
      if (recipients.length)
        await c.query(
          'INSERT INTO app.ops_report_run_recipients(run_id,user_id) SELECT $1,v FROM unnest($2::uuid[]) v',
          [run.rows[0].id, recipients],
        );
      if (mail) {
        for (const recipientId of recipients) {
          await mail.queueReport(c, run.rows[0].id, recipientId);
        }
      }
      await c.query(
        `UPDATE app.ops_report_schedules SET next_run_at=app.next_ops_report_run(frequency,local_time,next_run_at) WHERE id=$1`,
        [row.id],
      );
    }
    await c.query('COMMIT');
    return { considered: due.rows.length };
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }
}
