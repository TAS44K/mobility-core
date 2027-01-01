import {
  accessOptions,
  accessReviewPage,
  getAccessReview,
  requirePaymentExport,
} from './access-reviews.js';
import type { PoolClient } from 'pg';
import type { Actor, Body, Outcome, Dependencies } from './service.js';
import { readSystemHealth } from '../observability/system-health.js';
import {
  activeCompany,
  isOperatorAssetRead,
  myFleetAssets,
  myFleetSummary,
  operatorAssetReads,
} from './fleet-access.js';
import { partnerWindow, partnerVehicles } from './route-partners.js';
import { readFleetCompany } from './fleet-companies.js';
import { supportPage, supportReads, type SupportRead } from './support-cases.js';
import { caseCallContacts } from './support-calls.js';
import {
  readReportSchedule,
  readReportRunFile,
  readReportRun,
  reportPage,
  reportReads,
  type ReportRead,
} from './report-schedules.js';
import { fail } from './errors.js';

export const operationsReads = [
  ...reportReads,
  'getOpsSupportCallContacts',
  ...supportReads,
  ...operatorAssetReads,
  'listOpsFleetMembers',
  'getOpsAccessSummary',
  'getOpsAccessOptions',
  'listOpsAccessReviews',
  'getOpsAccessReview',
  'exportOpsPaymentSummaries',
  'listOpsOperators',
  'listOpsDeliveries',
  'listOpsAccountErasures',
  'listOpsAuditEvents',
  'getOpsReportSummary',
  'getOpsRouteServiceDay',
  'getOpsRoutePartner',
  'getOpsPartnerWindow',
  'listOpsPartnerVehicles',
  'getOpsFleetCompany',
  'listOpsFleetCompanies',
  'listCompanyOwnedVehicles',
  'getOpsSystemHealth',
] as const;
export type OperationsRead = (typeof operationsReads)[number];

interface Cursors {
  encode(time: string, id: string, context: string, now: Date): string;
  decode(token: string, context: string, now: Date): { time: string; id: string };
}

function pageInput(
  query: Record<string, string | undefined>,
  context: string,
  cursors: Cursors,
  now: Date,
) {
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    fail(400, 'invalid_limit', 'Page size must be between 1 and 200.');
  return {
    limit,
    cursor: query.cursor ? cursors.decode(query.cursor, context, now) : null,
  };
}

const serviceDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number(value.slice(0, 4)) > 0 &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

const arrivalToleranceMinutes = 5;

// Reports and route filters use the same recorded final-stop arrival and frozen target.
const terminalArrivalsForRange = `SELECT t.id AS trip_id,
  extract(epoch FROM latest.created_at - t.planned_terminal_arrival_at) AS delay_seconds
  FROM app.trips t
  JOIN LATERAL (SELECT s.id FROM app.route_pattern_stops s WHERE s.pattern_version_id=t.pattern_version_id
                ORDER BY s.ordinal DESC LIMIT 1) terminal ON terminal.id=t.current_stop_occurrence_id
  JOIN LATERAL (SELECT e.operation,e.created_at,e.after_state FROM app.trip_events e
                WHERE e.trip_id=t.id AND e.operation IN ('arrive','correct_arrival')
                ORDER BY e.created_at DESC,e.id DESC LIMIT 1) latest
    ON latest.operation='arrive' AND latest.after_state->>'currentStopOccurrenceId'=terminal.id::text
    AND latest.created_at BETWEEN t.started_at AND t.completed_at
  WHERE t.status='completed' AND t.planned_terminal_arrival_at IS NOT NULL
    AND t.service_date BETWEEN $1::date AND $2::date`;

const paymentSummary = `collected AS (
        SELECT COALESCE(sum(amount_pesewas),0)::bigint AS total FROM app.payment_collections
        WHERE paid_at >= $1::date AND paid_at < ($2::date+1)
      ), refunded AS (
        SELECT COALESCE(sum(amount_pesewas),0)::bigint AS total FROM app.payment_refunds
        WHERE state='processed' AND updated_at >= $1::date AND updated_at < ($2::date+1)
      )`;

const money = (amountMinor: number) => ({ amountMinor, currency: 'GHS' });

export async function readOperations(
  client: PoolClient,
  operation: OperationsRead,
  query: Record<string, string | undefined>,
  cursors: Cursors,
  actor: Actor,
  keys: Pick<Dependencies, 'cursorSecret' | 'supportPhoneKey' | 'reportMail'>,
  schedulerEnabled = false,
  schedulerStartedAt = new Date(),
  targetId?: string,
): Promise<Outcome> {
  const now = (await client.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;

  if (operation === 'getOpsAccessOptions' || operation === 'getOpsAccessReview') {
    if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported access review filter.');
    const data =
      operation === 'getOpsAccessOptions'
        ? await accessOptions(client, actor)
        : await getAccessReview(client, actor, targetId!);
    return { status: 200, headers: { 'Cache-Control': 'no-store' }, body: { data } };
  }
  if (operation === 'getOpsAccessSummary') {
    if (Object.keys(query).length)
      fail(400, 'invalid_query', 'The access summary does not accept filters.');
    const { rows } = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM app.users
       WHERE role='admin' AND is_superadmin AND deleted_at IS NULL AND NOT ops_invite_pending`,
    );
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: { data: { activeSuperadmins: rows[0]!.total } },
    };
  }
  if (operation === 'getOpsSupportCallContacts') {
    if (Object.keys(query).length)
      fail(400, 'invalid_query', 'This contact list does not accept filters.');
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: { data: { contacts: await caseCallContacts(client, targetId!, keys) } },
    };
  }
  if (
    operation === 'getOpsReportSchedule' ||
    operation === 'getOpsReportRunFile' ||
    operation === 'getOpsReportRun'
  ) {
    if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported report filter.');
    const reader = {
      getOpsReportSchedule: readReportSchedule,
      getOpsReportRunFile: readReportRunFile,
      getOpsReportRun: (c: PoolClient, owner: Actor, id: string) =>
        readReportRun(c, owner, id, !!keys.reportMail),
    }[operation];
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: { data: await reader(client, actor, targetId!) },
    };
  }
  const reporting = (reportReads as readonly string[]).includes(operation);
  if (
    operation === 'listOpsAccessReviews' ||
    reporting ||
    (supportReads as readonly string[]).includes(operation)
  ) {
    if (Object.keys(query).some((k) => !['cursor', 'limit'].includes(k)))
      fail(400, 'invalid_query', 'Unsupported queue filter.');
    const scope = JSON.stringify([operation, actor.userId, targetId ?? null]);
    const { limit, cursor } = pageInput(query, scope, cursors, now);
    const rows =
      operation === 'listOpsAccessReviews'
        ? await accessReviewPage(client, actor, limit, cursor)
        : reporting
          ? await reportPage(
              client,
              actor,
              operation as Exclude<
                ReportRead,
                'getOpsReportSchedule' | 'getOpsReportRunFile' | 'getOpsReportRun'
              >,
              targetId,
              limit,
              cursor,
            )
          : await supportPage(client, actor, operation as SupportRead, targetId, limit, cursor);
    const page = rows.slice(0, limit),
      last = page.at(-1);
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        data: page.map((r) => r.data as Body),
        page: {
          nextCursor:
            rows.length > limit && last
              ? cursors.encode(last.cursor_time, last.id, scope, now)
              : null,
        },
      },
    };
  }
  if (isOperatorAssetRead(operation)) {
    const company = await activeCompany(client, actor.userId);
    if (!company) fail(403, 'fleet_scope_required', 'This account has no active fleet membership.');
    if (operation === 'getMyFleetSummary') {
      if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported query parameters.');
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        body: { data: await myFleetSummary(client, company) },
      };
    }
    if (Object.keys(query).some((k) => !['limit', 'cursor'].includes(k)))
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    const scope = JSON.stringify([operation, actor.userId, company]);
    const { limit, cursor } = pageInput(query, scope, cursors, now);
    const rows = await myFleetAssets(
      client,
      company,
      operation === 'listMyFleetVehicles',
      limit,
      cursor,
    );
    const visible = rows.slice(0, limit),
      last = visible.at(-1);
    const data = visible.map((row) => ({
      id: row.id,
      name: row.name,
      label: row.label,
      seats: row.capacity,
      ...(row.publishedDirections ? { publishedDirections: row.publishedDirections } : {}),
      running: row.running,
      nextDeparture: row.next?.toISOString() ?? null,
    }));
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        data,
        page: {
          nextCursor:
            rows.length > limit && last
              ? cursors.encode(last.cursor_time, last.id, scope, now)
              : null,
        },
      },
    };
  }
  if (operation === 'listOpsFleetMembers') {
    if (Object.keys(query).some((k) => !['limit', 'cursor'].includes(k)))
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    if (!(await client.query('SELECT 1 FROM app.fleet_operators WHERE id=$1', [targetId])).rowCount)
      fail(404, 'not_found', 'Fleet company not found.');
    const scope = JSON.stringify([operation, actor.userId, targetId]);
    const { limit, cursor } = pageInput(query, scope, cursors, now);
    const rows = (
      await client.query(
        `SELECT m.user_id AS id,u.display_name, m.granted_at,
      to_char(m.granted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM app.fleet_operator_memberships m JOIN app.users u ON m.user_id=u.id
      WHERE m.company_id=$1 AND m.revoked_at IS NULL AND u.deleted_at IS NULL AND
      ($2::timestamptz IS NULL OR (m.granted_at,m.user_id)<($2::timestamptz,$3::uuid))
      ORDER BY m.granted_at DESC,m.user_id DESC LIMIT $4`,
        [targetId, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
      )
    ).rows;
    const visible = rows.slice(0, limit),
      last = visible.at(-1);
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        data: visible.map((m) => ({
          accountId: m.id,
          displayName: m.display_name,
          grantedAt: m.granted_at.toISOString(),
        })),
        page: {
          nextCursor:
            rows.length > limit && last
              ? cursors.encode(last.cursor_time, last.id, scope, now)
              : null,
        },
      },
    };
  }
  if (operation === 'getOpsPartnerWindow') {
    if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported query parameters.');
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: { data: await partnerWindow(client, targetId!) },
    };
  }
  if (operation === 'listOpsPartnerVehicles') {
    if (Object.keys(query).some((k) => !['limit', 'cursor'].includes(k)))
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    const scope = JSON.stringify([operation, actor.userId, targetId]);
    const { limit, cursor } = pageInput(query, scope, cursors, now);
    const rows = await partnerVehicles(client, targetId!, limit, cursor);
    const visible = rows.slice(0, limit);
    const last = visible.at(-1);
    const data = visible.map((v) => ({
      id: v.id,
      plate: v.plate,
      label: v.label,
      capacity: v.capacity,
      companyId: v.company_id,
      companyName: v.company_name,
      readiness: v.readiness,
    }));
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        data,
        page: {
          nextCursor:
            rows.length > limit && last
              ? cursors.encode(last.cursor_time, last.id, scope, now)
              : null,
        },
      },
    };
  }
  if (operation === 'getOpsFleetCompany' || operation === 'getOpsRoutePartner') {
    if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported query parameters.');
    if (operation === 'getOpsFleetCompany') return readFleetCompany(client, targetId!);
    const row = (
      await client.query(
        `SELECT r.id AS route_id,c.id,c.name,c.fleet_desk,c.contact_phone,c.contact_email FROM app.routes r
       LEFT JOIN app.fleet_operators c ON c.id=r.fleet_operator_id WHERE r.id=$1`,
        [targetId],
      )
    ).rows[0];
    if (!row) fail(404, 'not_found', 'Resource not found.');
    const operator = row.id
      ? {
          id: row.id,
          name: row.name,
          fleetDesk: row.fleet_desk,
          phone: row.contact_phone,
          email: row.contact_email,
        }
      : null;
    return {
      status: 200,
      body: { data: { routeId: row.route_id, operator } },
      headers: { 'Cache-Control': 'no-store' },
    };
  }

  if (operation === 'listOpsFleetCompanies' || operation === 'listCompanyOwnedVehicles') {
    const directory = operation === 'listOpsFleetCompanies';
    if (
      Object.keys(query).some((k) => !['limit', 'cursor', ...(directory ? ['q'] : [])].includes(k))
    )
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    const needle = (query.q ?? '').trim().toLowerCase();
    if (query.q !== undefined && (!needle || needle.length > 100))
      fail(400, 'invalid_query', 'Enter up to 100 search characters.');
    const scope = JSON.stringify([operation, actor.userId, targetId ?? null, needle]);
    const { limit, cursor } = pageInput(query, scope, cursors, now);
    if (
      !directory &&
      !(await client.query('SELECT 1 FROM app.fleet_operators WHERE id=$1', [targetId])).rowCount
    )
      fail(404, 'not_found', 'Fleet company not found.');
    const rows = (
      await client.query(
        directory
          ? `SELECT c.id,c.name,c.region,(SELECT count(*)::int FROM app.vehicles v WHERE v.owner_operator_id=c.id AND v.archived_at IS NULL) AS owned,
       to_char(c.indexed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time FROM app.fleet_operators c
       WHERE ($1::timestamptz IS NULL OR (c.indexed_at,c.id)<($1::timestamptz,$2::uuid)) AND
       (strpos(lower(c.name),$4)>0 OR strpos(lower(coalesce(c.region,'')),$4)>0) ORDER BY c.indexed_at DESC,c.id DESC LIMIT $3`
          : `SELECT v.id,v.plate,v.label,v.capacity,to_char(v.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
       FROM app.vehicles v WHERE v.owner_operator_id=$4::uuid AND v.archived_at IS NULL AND
       ($1::timestamptz IS NULL OR (v.created_at,v.id)<($1::timestamptz,$2::uuid)) ORDER BY v.created_at DESC,v.id DESC LIMIT $3`,
        [cursor?.time ?? null, cursor?.id ?? null, limit + 1, directory ? needle : targetId],
      )
    ).rows;
    const visible = rows.slice(0, limit);
    const last = visible.at(-1);
    const data = visible.map((row): Body =>
      directory
        ? { id: row.id, name: row.name, region: row.region, recordedVehicles: row.owned }
        : { id: row.id, plate: row.plate, label: row.label, capacity: row.capacity },
    );
    return {
      status: 200,
      body: {
        data,
        page: {
          nextCursor:
            rows.length > limit ? cursors.encode(last!.cursor_time, last!.id, scope, now) : null,
        },
      },
      headers: { 'Cache-Control': 'no-store' },
    };
  }

  if (operation === 'getOpsSystemHealth') {
    if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported query parameters.');
    return {
      status: 200,
      body: { data: await readSystemHealth(client, schedulerEnabled, now, schedulerStartedAt) },
      headers: { 'Cache-Control': 'no-store' },
    };
  }

  if (operation === 'getOpsRouteServiceDay') {
    const date = query.date ?? now.toISOString().slice(0, 10);
    if (Object.keys(query).some((key) => key !== 'date') || !serviceDate(date))
      fail(400, 'invalid_service_day', 'Supply a valid Accra service date.');
    const result = await client.query<{
      route_id: string;
      stop_ids: string[];
      completed: number;
      measured: number;
      on_time: number;
    }>(
      `WITH services AS (
        SELECT t.id,p.route_id,t.pattern_version_id,t.status FROM app.trips t
        JOIN app.route_pattern_versions v ON v.id=t.pattern_version_id
        JOIN app.route_patterns p ON p.id=v.pattern_id
        WHERE t.service_date=$1::date AND t.status<>'cancelled'
      ), dates AS (${terminalArrivalsForRange}), counts AS (
        SELECT s.route_id,count(*) FILTER (WHERE s.status='completed')::int AS completed,
          count(d.trip_id)::int AS measured,count(*) FILTER (WHERE d.delay_seconds<=$3::int * 60)::int AS on_time
        FROM services s LEFT JOIN dates d ON d.trip_id=s.id GROUP BY s.route_id
      ), coverage AS (
        SELECT v.route_id,array_agg(DISTINCT p.stop_id ORDER BY p.stop_id) AS stop_ids
        FROM (SELECT DISTINCT route_id,pattern_version_id FROM services) v
        JOIN app.route_pattern_stops p ON p.pattern_version_id=v.pattern_version_id GROUP BY v.route_id
      )
      SELECT c.*,coalesce(s.stop_ids,ARRAY[]::uuid[]) AS stop_ids FROM counts c
      LEFT JOIN coverage s USING (route_id) ORDER BY route_id`,
      [date, date, arrivalToleranceMinutes],
    );
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        data: {
          date,
          toleranceMinutes: arrivalToleranceMinutes,
          routes: result.rows.map((row) => ({
            routeId: row.route_id,
            stopIds: row.stop_ids,
            completed: row.completed,
            measuredArrivals: row.measured,
            onTimeArrivals: row.on_time,
          })),
        },
      },
    };
  }

  if (operation === 'getOpsReportSummary' || operation === 'exportOpsPaymentSummaries') {
    if (operation === 'exportOpsPaymentSummaries') await requirePaymentExport(client, actor);
    if (Object.keys(query).some((key) => !['fromDate', 'toDate'].includes(key)))
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    const toDate = query.toDate ?? now.toISOString().slice(0, 10);
    if (!serviceDate(toDate)) fail(400, 'invalid_date_range', 'Supply a valid service date.');
    const fromDate =
      query.fromDate ??
      new Date(Date.parse(`${toDate}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
    if (
      !serviceDate(fromDate) ||
      toDate < fromDate ||
      Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`) > 366 * 86400000
    )
      fail(400, 'invalid_date_range', 'Supply an ordered date range of at most 367 days.');
    if (operation === 'exportOpsPaymentSummaries') {
      const rows = await client.query(
        `WITH ${paymentSummary}
        SELECT collected.total::text AS collected,refunded.total::text AS refunded,
          (collected.total-refunded.total)::text AS net FROM collected,refunded`,
        [fromDate, toDate],
      );
      const amounts = rows.rows[0];
      const csv =
        'from_date,to_date,currency,collected_pesewas,refunded_pesewas,net_collected_pesewas\r\n' +
        [fromDate, toDate, 'GHS', amounts.collected, amounts.refunded, amounts.net].join(',') +
        '\r\n';
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        body: { data: { fromDate, toDate, csv } },
      };
    }
    const row = (
      await client.query(
        `WITH rider AS (
        SELECT count(*)::int AS total,
          count(*) FILTER (WHERE b.id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM app.membership_pauses mp WHERE mp.period_id=b.id AND mp.ended_at IS NULL
          ))::int AS active,
          count(*) FILTER (WHERE b.id IS NOT NULL AND EXISTS (
            SELECT 1 FROM app.membership_pauses mp WHERE mp.period_id=b.id AND mp.ended_at IS NULL
          ))::int AS paused,
          count(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM app.account_restrictions ar WHERE ar.user_id=u.id AND ar.released_at IS NULL
          ))::int AS restricted
        FROM app.users u LEFT JOIN app.memberships m ON m.user_id=u.id
        LEFT JOIN app.billing_periods b ON m.lifecycle='open' AND b.membership_id=m.id AND b.state='open' AND b.starts_at<=$3
          AND (b.effective_ends_at>$3 OR EXISTS (
            SELECT 1 FROM app.membership_pauses mp WHERE mp.period_id=b.id AND mp.ended_at IS NULL))
        WHERE u.role='commuter' AND u.deleted_at IS NULL
      ), trip AS (
        SELECT count(*)::int AS total,
          count(*) FILTER (WHERE status='completed')::int AS completed,
          count(*) FILTER (WHERE status='cancelled')::int AS cancelled
        FROM app.trips WHERE service_date BETWEEN $1::date AND $2::date
      ), attendance AS (
        SELECT count(*) FILTER (WHERE r.status='boarded')::int AS boarded,
          count(*) FILTER (WHERE r.status='no_show')::int AS no_show
        FROM app.reservations r WHERE r.service_date BETWEEN $1::date AND $2::date
      ), occupancy AS (
        SELECT count(*)::int AS measured,COALESCE(sum(t.departure_seat_capacity),0)::int AS available,
          COALESCE(sum((SELECT count(*) FROM app.reservations r WHERE r.trip_id=t.id AND r.status='boarded')),0)::int AS occupied
        FROM app.trips t WHERE t.status='completed' AND t.service_date BETWEEN $1::date AND $2::date AND t.departure_seat_capacity IS NOT NULL
      ), arrivals AS (
        SELECT count(*)::int AS measured_arrivals,
          count(*) FILTER (WHERE delay_seconds <= $4::int * 60)::int AS on_time_arrivals
        FROM (${terminalArrivalsForRange}) measured
      ), ${paymentSummary}, delivery AS (
        SELECT count(*) FILTER (WHERE state='pending')::int AS pending,
          count(*) FILTER (WHERE state='failed')::int AS failed
        FROM (
          SELECT state FROM app.email_outbox WHERE created_at >= $1::date AND created_at < ($2::date+1)
          UNION ALL
          SELECT state FROM app.push_deliveries WHERE created_at >= $1::date AND created_at < ($2::date+1)
        ) d
      )
      SELECT rider.total AS rider_total,rider.active,rider.paused,rider.restricted,
        arrivals.measured_arrivals,arrivals.on_time_arrivals,occupancy.measured,occupancy.available,occupancy.occupied,trip.total AS trip_total,trip.completed,trip.cancelled,attendance.boarded,attendance.no_show,
        collected.total AS collected,refunded.total AS refunded,delivery.pending,delivery.failed,
        (SELECT count(*)::int FROM app.payment_reviews WHERE state='open') AS open_reviews
      FROM rider,trip,attendance,collected,refunded,delivery,occupancy,arrivals`,
        [fromDate, toDate, now, arrivalToleranceMinutes],
      )
    ).rows[0]!;
    return {
      status: 200,
      body: {
        data: {
          generatedAt: now.toISOString(),
          fromDate,
          toDate,
          riders: {
            total: row.rider_total,
            active: row.active,
            paused: row.paused,
            restricted: row.restricted,
          },
          trips: {
            total: row.trip_total,
            measuredDepartures: row.measured,
            measuredArrivals: row.measured_arrivals,
            onTimeArrivals: row.on_time_arrivals,
            arrivalToleranceMinutes,
            availableSeats: row.available,
            occupiedSeats: row.occupied,
            completed: row.completed,
            cancelled: row.cancelled,
            boarded: row.boarded,
            noShows: row.no_show,
          },
          payments: {
            collected: money(Number(row.collected)),
            refunded: money(Number(row.refunded)),
            openReviews: row.open_reviews,
          },
          delivery: { pending: row.pending, failed: row.failed },
        },
      },
      headers: {},
    };
  }

  const context = JSON.stringify([
    'ops',
    operation,
    actor.userId,
    query.channel,
    query.area,
    query.state,
    query.actorId,
    query.action,
    query.targetId,
    query.fromDate,
    query.toDate,
  ]);
  const { limit, cursor } = pageInput(query, context, cursors, now);
  const page = (rows: Array<Record<string, any>>) => {
    const visible = rows.slice(0, limit);
    const last = visible.at(-1) as { cursor_time?: string; id?: string } | undefined;
    return {
      rows: visible,
      nextCursor:
        rows.length > limit && last?.cursor_time && last.id
          ? cursors.encode(last.cursor_time, last.id, context, now)
          : null,
    };
  };

  if (operation === 'listOpsOperators') {
    if (Object.keys(query).some((key) => !['cursor', 'limit'].includes(key)))
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    const rows = (
      await client.query(
        `SELECT u.id,u.display_name,u.email,u.version,u.created_at,
        (SELECT count(*)::int FROM app.admin_passkeys pk
         WHERE pk.user_id=u.id AND pk.revoked_at IS NULL) AS passkey_count,
        (SELECT count(*)::int FROM app.auth_sessions s
         WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>$1) AS active_sessions,
        (SELECT max(pk.last_used_at) FROM app.admin_passkeys pk
         WHERE pk.user_id=u.id AND pk.revoked_at IS NULL) AS last_passkey_used_at,
        to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM app.users u
      WHERE u.role='admin' AND u.deleted_at IS NULL
        AND ($2::timestamptz IS NULL OR (u.created_at,u.id)<($2::timestamptz,$3::uuid))
      ORDER BY u.created_at DESC,u.id DESC LIMIT $4`,
        [now, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
      )
    ).rows;
    const result = page(rows);
    return {
      status: 200,
      body: {
        data: result.rows.map((r) => ({
          id: r.id,
          displayName: r.display_name || 'Administrator',
          email: r.email ?? null,
          passkeyCount: Number(r.passkey_count),
          activeSessions: Number(r.active_sessions),
          lastPasskeyUsedAt: r.last_passkey_used_at
            ? new Date(r.last_passkey_used_at as string).toISOString()
            : null,
          joinedAt: new Date(r.created_at as string).toISOString(),
          editToken: `"user:${r.id}:${r.version}"`,
        })),
        page: { nextCursor: result.nextCursor },
      },
      headers: {},
    };
  }

  if (operation === 'listOpsAccountErasures') {
    if (Object.keys(query).some((key) => !['cursor', 'limit'].includes(key)))
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    const rows = (
      await client.query(
        `SELECT *,to_char(erased_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
         FROM app.account_erasure_status
         WHERE ($1::timestamptz IS NULL OR (erased_at,user_id)<($1::timestamptz,$2::uuid))
         ORDER BY erased_at DESC,user_id DESC LIMIT $3`,
        [cursor?.time ?? null, cursor?.id ?? null, limit + 1],
      )
    ).rows;
    const result = page(rows.map((r) => ({ ...r, id: r.user_id })));
    return {
      status: 200,
      body: {
        data: result.rows.map((r) => ({
          userId: r.user_id,
          erasedAt: new Date(r.erased_at as string).toISOString(),
          sessionsRevoked: Number(r.sessions_revoked),
          devicesRevoked: Number(r.devices_revoked),
          identitiesScrubbed: Number(r.identities_scrubbed),
          trackedTasks: Number(r.tracked_tasks),
          trackedDone: Number(r.tracked_done),
          trackedCancelled: Number(r.tracked_cancelled),
          trackedPending: Number(r.tracked_pending),
          trackedUnavailable: Number(r.tracked_unavailable),
          trackedCleanupState: r.tracked_cleanup_state,
        })),
        page: { nextCursor: result.nextCursor },
      },
      headers: {},
    };
  }

  if (operation === 'listOpsDeliveries') {
    if (Object.keys(query).some((key) => !['cursor', 'limit', 'channel', 'state'].includes(key)))
      fail(400, 'invalid_query', 'Unsupported query parameters.');
    const channel = query.channel;
    if (channel !== undefined && channel !== 'email' && channel !== 'push')
      fail(400, 'invalid_query', 'Channel must be email or push.');
    const state = query.state;
    if (
      state !== undefined &&
      !['pending', 'accepted', 'cancelled', 'failed', 'unknown'].includes(state)
    )
      fail(400, 'invalid_query', 'Unsupported delivery state.');
    const rows = (
      await client.query(
        `WITH deliveries AS (
        SELECT id,'email'::text AS channel,kind,user_id,state,attempts,provider_id,failure_code,created_at
        FROM app.email_outbox
        UNION ALL
        SELECT p.id,'push',CASE WHEN p.trip_event_id IS NOT NULL THEN 'driver_schedule'
          WHEN p.reservation_id IS NOT NULL THEN 'reservation_prompt'
          WHEN p.bus_near_reservation_id IS NOT NULL THEN 'bus_near'
          ELSE COALESCE(n.kind,'inbox_update') END,
          p.user_id,p.state,p.attempts,p.provider_id,p.failure_code,p.created_at
        FROM app.push_deliveries p
        LEFT JOIN app.rider_notifications n ON n.id=p.rider_notification_id AND n.user_id=p.user_id
      ) SELECT *,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM deliveries WHERE ($1::text IS NULL OR channel=$1) AND ($2::text IS NULL OR state=$2)
        AND ($3::timestamptz IS NULL OR (created_at,id)<($3::timestamptz,$4::uuid))
      ORDER BY created_at DESC,id DESC LIMIT $5`,
        [channel ?? null, state ?? null, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
      )
    ).rows;
    const result = page(rows);
    return {
      status: 200,
      body: {
        data: result.rows.map((r) => ({
          id: r.id,
          channel: r.channel,
          kind: r.kind,
          userId: r.user_id,
          state: r.state,
          attempts: Number(r.attempts),
          providerId: r.provider_id ?? null,
          failureCode: r.failure_code ?? null,
          createdAt: new Date(r.created_at as string).toISOString(),
        })),
        page: { nextCursor: result.nextCursor },
      },
      headers: {},
    };
  }

  if (
    Object.keys(query).some(
      (key) =>
        ![
          'cursor',
          'limit',
          'area',
          'actorId',
          'action',
          'targetId',
          'fromDate',
          'toDate',
        ].includes(key),
    )
  )
    fail(400, 'invalid_query', 'Unsupported query parameters.');
  const area = query.area;
  const allowedAreas = [
    'catalog',
    'trip',
    'schedule',
    'fleet',
    'support',
    'driver',
    'membership',
    'standby',
    'communications',
    'boarding',
    'pricing',
    'configuration',
    'security',
    'payments',
    'gps',
    'maintenance',
  ];
  if (area !== undefined && !allowedAreas.includes(area))
    fail(400, 'invalid_query', 'Unsupported audit area.');
  const actorId = query.actorId;
  if (actorId !== undefined && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(actorId))
    fail(400, 'invalid_query', 'Invalid operator ID.');
  if (query.action !== undefined && (query.action.length < 1 || query.action.length > 100))
    fail(400, 'invalid_query', 'Invalid audit action.');
  if (query.targetId !== undefined && (query.targetId.length < 1 || query.targetId.length > 128))
    fail(400, 'invalid_query', 'Invalid target ID.');
  if (
    (query.fromDate !== undefined && !serviceDate(query.fromDate)) ||
    (query.toDate !== undefined && !serviceDate(query.toDate)) ||
    (query.fromDate !== undefined && query.toDate !== undefined && query.toDate < query.fromDate)
  )
    fail(400, 'invalid_query', 'Invalid audit date range.');
  const rows = (
    await client.query(
      `WITH events AS (
      SELECT id,'trip'::text area,operation action,actor_user_id,trip_id::text target_id,reason,created_at occurred_at FROM app.trip_events
      UNION ALL SELECT id,'communications',operation,actor_user_id,id::text,NULL,created_at FROM app.transport_commands WHERE operation IN ('startOpsConversation','sendOpsMessage','readOpsMessages')
      UNION ALL SELECT id,'schedule',operation,actor_user_id,schedule_id::text,NULL,created_at FROM app.schedule_events
      UNION ALL SELECT id,'catalog',operation,actor_user_id,coalesce(route_id,stop_id,pattern_id,pattern_version_id)::text,reason,created_at FROM app.catalog_events
      UNION ALL SELECT id,'fleet',operation,actor_user_id,coalesce(vehicle_id,incident_id,request_id)::text,reason,created_at FROM app.fleet_events
      UNION ALL SELECT id,'support',action,actor_user_id,case_id::text,NULL,created_at FROM app.support_case_events
      UNION ALL SELECT id,'fleet','setOpsFleetAccess',actor_user_id,company_id::text,NULL,created_at FROM app.fleet_operator_access_events
      UNION ALL SELECT id,'fleet','assignRoutePartner',actor_user_id,route_id::text,NULL,created_at FROM app.route_partner_assignment_events
      UNION ALL SELECT id,'fleet','updateOpsFleetCompany',actor_user_id,company_id::text,NULL,created_at FROM app.fleet_company_events
      UNION ALL SELECT id,'driver',operation,actor_user_id,driver_id::text,reason,created_at FROM app.driver_events
      UNION ALL SELECT id,'membership',action,actor_user_id,resource_id::text,reason,occurred_at FROM app.membership_events
      UNION ALL SELECT id,'standby',action,actor_user_id,application_id::text,reason,occurred_at FROM app.standby_events
      UNION ALL SELECT id,'boarding',method,actor_user_id,reservation_id::text,NULL,occurred_at FROM app.boarding_events
      UNION ALL SELECT id,'pricing',action,actor_user_id,resource_id,reason,occurred_at FROM app.pricing_events
      UNION ALL SELECT id,'configuration',action,actor_user_id,target,reason,occurred_at FROM app.config_events
      UNION ALL SELECT id,'security',action,actor_user_id,user_id::text,reason,occurred_at FROM app.admin_passkey_events
      UNION ALL SELECT id,'security',action,actor_user_id,target_id::text,reason,created_at FROM app.ops_team_events
      UNION ALL SELECT id,'security','requestAccess:'||kind,requester_id,id::text,request_reason,created_at
        FROM app.ops_access_reviews WHERE $10::uuid IN (requester_id,reviewer_id)
      UNION ALL SELECT d.id,'security','decideAccess:'||d.decision,d.reviewer_id,r.id::text,d.reason,d.created_at
        FROM app.ops_access_decisions d JOIN app.ops_access_reviews r ON r.id=d.review_id WHERE $10::uuid IN (r.requester_id,r.reviewer_id)
      UNION ALL SELECT id,'payments','resolvePaymentReview:'||decision,actor_user_id,review_id::text,reason,created_at FROM app.payment_review_commands
      UNION ALL SELECT id,'payments','initiateRefund',actor_user_id,purchase_id::text,reason,created_at FROM app.refund_initiations
      UNION ALL SELECT id,'gps',operation,actor_user_id,hold_id::text,NULL,created_at FROM app.gps_events
      UNION ALL SELECT s.id,'maintenance',s.origin||':'||s.operation,s.actor_user_id,s.id::text,
        coalesce(o.state,'started'),s.started_at FROM app.maintenance_run_starts s
        LEFT JOIN app.maintenance_run_outcomes o ON o.run_id=s.id
    ) SELECT e.*,coalesce(nullif(u.display_name,''),
      CASE WHEN u.deleted_at IS NOT NULL THEN 'Former user' ELSE 'User' END) actor_name,
      to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM events e LEFT JOIN app.users u ON u.id=e.actor_user_id
    WHERE ($1::text IS NULL OR e.area=$1)
      AND ($2::timestamptz IS NULL OR (e.occurred_at,e.id)<($2::timestamptz,$3::uuid))
      AND ($5::uuid IS NULL OR e.actor_user_id=$5)
      AND ($6::text IS NULL OR e.action=$6)
      AND ($7::text IS NULL OR e.target_id=$7)
      AND ($8::date IS NULL OR e.occurred_at >= $8::date)
      AND ($9::date IS NULL OR e.occurred_at < $9::date + 1)
    ORDER BY e.occurred_at DESC,e.id DESC LIMIT $4`,
      [
        area ?? null,
        cursor?.time ?? null,
        cursor?.id ?? null,
        limit + 1,
        actorId ?? null,
        query.action ?? null,
        query.targetId ?? null,
        query.fromDate ?? null,
        query.toDate ?? null,
        actor.userId,
      ],
    )
  ).rows;
  const result = page(rows);
  return {
    status: 200,
    body: {
      data: result.rows.map((r) => ({
        id: r.id,
        area: r.area,
        action: r.action,
        actorId: r.actor_user_id,
        actorName: r.actor_name,
        targetId: r.target_id,
        reason: r.reason ?? null,
        occurredAt: new Date(r.occurred_at as string).toISOString(),
      })),
      page: { nextCursor: result.nextCursor },
    },
    headers: {},
  };
}
