import type { PoolClient } from 'pg';
import type { Actor, Outcome } from './service.js';
import { fail } from './errors.js';

export const riderReads = ['listOpsRiders', 'getOpsRiderSummary', 'getOpsRiderDetail'] as const;
export type RiderRead = (typeof riderReads)[number];

interface Cursors {
  encode(time: string, id: string, context: string, now: Date): string;
  decode(token: string, context: string, now: Date): { time: string; id: string };
}

/**
 * Every commuter, with what they can do today.
 *
 * The list and the summary share this so they cannot disagree about who is
 * active. A period is current while it still covers now, or while a pause
 * holds it open, which is the same rule GET /v1/me/membership applies.
 *
 * Each ledger is aggregated once and joined by key, rather than summed per
 * rider. ride_entries has no index on period_id and credit_entries none on
 * user_id, so a per-rider sum is a scan per rider: an N+1 hidden inside one
 * statement. One pass over each ledger costs the same however many riders
 * there are. The current period is found through the open membership/start
 * index. Upcoming prepaid coverage is not yet usable and must not duplicate riders.
 *
 * Rides used counts boardings and no-shows only. Conversions and refunds move
 * the balance too, but they are not rides anybody took.
 */
const RIDER_STATE = `
  WITH rides AS (
    SELECT period_id,
      sum(delta_rides)::int AS remaining,
      (-sum(delta_rides) FILTER (WHERE reason IN ('boarding', 'no_show')))::int AS used
    FROM app.ride_entries
    GROUP BY period_id
  ),
  credit AS (
    SELECT user_id, sum(delta_pesewas) AS total FROM app.credit_entries GROUP BY user_id
  ),
  held AS (
    SELECT user_id, sum(amount_pesewas) AS total
    FROM app.credit_holds
    WHERE state = 'held'
    GROUP BY user_id
  ),
  base AS (
    SELECT u.id, u.display_name, u.phone, u.email, u.role, u.version, u.created_at,
      (m.id IS NOT NULL) AS has_membership,
      m.id AS membership_id, m.ended_at AS membership_ended_at,
      op.purchase_id,
      COALESCE(op.paused, false) AS paused,
      CASE WHEN op.id IS NOT NULL AND (op.effective_ends_at > $1 OR op.paused)
        THEN op.id END AS period_id
    FROM app.users u
    LEFT JOIN app.memberships m ON m.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT b.id, b.purchase_id, b.effective_ends_at,
        EXISTS (SELECT 1 FROM app.membership_pauses mp
                WHERE mp.period_id = b.id AND mp.ended_at IS NULL) AS paused
      FROM app.billing_periods b
      WHERE m.lifecycle = 'open' AND b.membership_id = m.id AND b.state = 'open' AND b.starts_at <= $1
      ORDER BY b.starts_at DESC LIMIT 1
    ) op ON true
    WHERE u.role = 'commuter' AND u.deleted_at IS NULL
  ),
  rider_state AS (
    SELECT b.id, b.display_name, b.phone, b.email, b.role, b.version, b.created_at, b.membership_id, b.membership_ended_at,
      CASE
        WHEN b.period_id IS NULL THEN CASE WHEN b.has_membership THEN 'lapsed' ELSE 'none' END
        WHEN b.paused THEN 'paused'
        ELSE 'active'
      END AS status,
      CASE WHEN b.period_id IS NOT NULL THEN p.plan END AS plan,
      CASE WHEN b.period_id IS NOT NULL THEN ro.name END AS route_name,
      CASE WHEN b.period_id IS NOT NULL THEN ro.id END AS route_id,
      CASE WHEN b.period_id IS NOT NULL THEN COALESCE(r.remaining, 0) END AS rides_left,
      CASE WHEN b.period_id IS NOT NULL THEN COALESCE(r.used, 0) END AS rides_used,
      (COALESCE(c.total, 0) - COALESCE(h.total, 0))::bigint AS available_credit
    FROM base b
    LEFT JOIN app.purchases p ON p.id = b.purchase_id
    LEFT JOIN app.routes ro ON ro.id = p.route_id
    LEFT JOIN rides r ON r.period_id = b.period_id
    LEFT JOIN credit c ON c.user_id = b.id
    LEFT JOIN held h ON h.user_id = b.id
  )`;

const sortColumns = {
  newest: 'created_at DESC, id DESC',
  oldest: 'created_at, id',
  name: "lower(coalesce(nullif(display_name,''),'Rider')), id",
  route: "route_name IS NULL, lower(coalesce(route_name,'')), id",
} as const;

function riderPage(order: keyof typeof sortColumns, endings: boolean) {
  const sort = sortColumns[order];
  const timestamp = endings ? 'membership_ended_at' : 'created_at';
  const ordering =
    endings && (order === 'newest' || order === 'oldest')
      ? order === 'newest'
        ? 'membership_ended_at DESC, id DESC'
        : 'membership_ended_at, id'
      : sort;
  const compare = order === 'oldest' ? '>' : '<';
  const seek =
    order === 'newest' || order === 'oldest'
      ? `(r.${timestamp},r.id) ${compare} ($3::timestamptz,$4::uuid)`
      : order === 'name'
        ? "(lower(coalesce(nullif(r.display_name,''),'Rider')),r.id) > (SELECT lower(coalesce(nullif(a.display_name,''),'Rider')),a.id FROM rider_state a WHERE a.id=$4)"
        : "(r.route_name IS NULL,lower(coalesce(r.route_name,'')),r.id) > (SELECT a.route_name IS NULL,lower(coalesce(a.route_name,'')),a.id FROM rider_state a WHERE a.id=$4)";
  return `${RIDER_STATE}
    SELECT id, display_name,phone,email,role,version,status,plan,route_name,rides_left,available_credit,created_at,membership_id,membership_ended_at,
      to_char(${timestamp} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM rider_state r
    WHERE ($2::text IS NULL OR display_name ILIKE $2 OR phone ILIKE $2 OR email ILIKE $2 OR route_name ILIKE $2
      ${endings ? 'OR membership_id::text ILIKE $2' : ''})
      ${endings ? "AND membership_ended_at >= (date_trunc('month', $1::timestamptz AT TIME ZONE 'Africa/Accra') AT TIME ZONE 'Africa/Accra') AND membership_ended_at <= $1" : ''}
      AND ($6::text IS NULL OR status=$6) AND ($7::uuid IS NULL OR route_id=$7)
      AND ($3::timestamptz IS NULL OR $4::uuid IS NULL OR ${seek}) ORDER BY ${ordering} LIMIT $5`;
}

const SUMMARY = `${RIDER_STATE}
  SELECT
    count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM app.account_restrictions ar WHERE ar.user_id=rider_state.id AND ar.released_at IS NULL))::int AS enabled_accounts,
    (SELECT count(*)::int FROM (SELECT sa.user_id FROM app.standby_applications sa JOIN app.users u ON u.id=sa.user_id WHERE sa.state='submitted' AND u.deleted_at IS NULL UNION SELECT cr.user_id FROM app.commute_requests cr JOIN app.users u ON u.id=cr.user_id WHERE cr.status='waitlisted' AND u.deleted_at IS NULL) waiting) AS waiting_riders,
    count(*) FILTER (WHERE status = 'active')::int AS active,
    count(*) FILTER (WHERE status = 'paused')::int AS paused,
    count(*) FILTER (WHERE status = 'lapsed')::int AS lapsed,
    count(*) FILTER (WHERE status IN ('active', 'paused') AND plan = 'weekly')::int AS weekly,
    count(*) FILTER (WHERE status IN ('active', 'paused') AND plan = 'biweekly')::int AS biweekly,
    count(*) FILTER (WHERE status IN ('active', 'paused') AND plan = 'monthly')::int AS monthly,
    count(*) FILTER (WHERE status IN ('active', 'paused') AND plan = 'annual')::int AS annual,
    COALESCE(sum(available_credit), 0)::bigint AS credit_outstanding,
    avg(rides_used) FILTER (WHERE status IN ('active', 'paused')) AS average_rides_used
  FROM rider_state`;

const money = (amountMinor: number) => ({ amountMinor, currency: 'GHS' });

/** A search term is matched as text, never as a pattern the caller controls. */
function pattern(q: string | undefined): string | null {
  if (q === undefined) return null;
  const trimmed = q.trim();
  if (!trimmed.length || trimmed.length > 100)
    fail(400, 'invalid_query', 'Search between 1 and 100 characters.');
  return `%${trimmed.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export async function readRiders(
  client: PoolClient,
  operation: RiderRead,
  query: Record<string, string | undefined>,
  cursors: Cursors,
  actor: Actor,
  params: { id?: string } = {},
): Promise<Outcome> {
  const now = (await client.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;

  if (operation === 'getOpsRiderDetail') {
    if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported query parameters.');
    const riderId = params.id;
    if (!riderId || !/^[0-9a-f-]{36}$/i.test(riderId)) fail(404, 'not_found', 'Rider not found.');
    const rider = (
      await client.query(
        `${RIDER_STATE}
      SELECT * FROM rider_state WHERE id=$2::uuid`,
        [now, riderId],
      )
    ).rows[0];
    if (!rider) fail(404, 'not_found', 'Rider not found.');
    const membership = await client.query(
      `SELECT m.id,m.lifecycle,m.ended_at,b.id AS period_id,b.purchase_id,b.starts_at,b.effective_ends_at
        FROM app.memberships m LEFT JOIN LATERAL (
          SELECT b.* FROM app.billing_periods b
          WHERE m.lifecycle='open' AND b.membership_id=m.id AND b.state='open' AND b.starts_at<=$2
          ORDER BY b.starts_at DESC LIMIT 1
        ) b ON true
        WHERE m.user_id=$1`,
      [riderId, now],
    );
    const restrictions = await client.query(
      `SELECT * FROM app.account_restrictions WHERE user_id=$1
        ORDER BY created_at DESC LIMIT 50`,
      [riderId],
    );
    const reservations = await client.query(
      `SELECT r.id,r.service_date::text,r.direction,r.status,t.scheduled_at,ro.name AS route_name
        FROM app.reservations r LEFT JOIN app.trips t ON t.id=r.trip_id
        LEFT JOIN app.route_pattern_versions pv ON pv.id=r.pattern_version_id
        LEFT JOIN app.route_patterns rp ON rp.id=pv.pattern_id
        LEFT JOIN app.routes ro ON ro.id=rp.route_id
        WHERE r.user_id=$1 ORDER BY r.service_date DESC,r.created_at DESC LIMIT 25`,
      [riderId],
    );
    const purchases = await client.query(
      `SELECT id,plan,state,cash_due_pesewas,created_at FROM app.purchases
        WHERE user_id=$1 ORDER BY created_at DESC LIMIT 25`,
      [riderId],
    );
    const membershipRow = membership.rows[0];
    return {
      status: 200,
      body: {
        data: {
          rider: {
            id: rider.id,
            displayName: rider.display_name || 'Rider',
            phone: rider.phone ?? null,
            email: rider.email ?? null,
            role: rider.role,
            status: rider.status,
            plan: rider.plan ?? null,
            routeName: rider.route_name ?? null,
            ridesLeft: rider.rides_left === null ? null : Number(rider.rides_left),
            availableCredit: money(Number(rider.available_credit)),
            joinedAt: new Date(rider.created_at).toISOString(),
            editToken: `"user:${rider.id}:${rider.version}"`,
          },
          membership: membershipRow
            ? {
                id: membershipRow.id,
                lifecycle: membershipRow.lifecycle,
                endedAt: membershipRow.ended_at?.toISOString() ?? null,
                periodId: membershipRow.period_id ?? null,
                periodPurchaseId: membershipRow.purchase_id ?? null,
                startsAt: membershipRow.starts_at?.toISOString() ?? null,
                endsAt: membershipRow.effective_ends_at?.toISOString() ?? null,
              }
            : null,
          restrictions: restrictions.rows.map((r) => ({
            id: r.id,
            userId: r.user_id,
            reason: r.reason,
            reviewAt: r.review_at.toISOString(),
            active: r.released_at === null,
            editToken: `"restriction:${r.id}:${r.version}"`,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
            version: r.version,
          })),
          reservations: reservations.rows.map((r) => ({
            id: r.id,
            serviceDate: r.service_date,
            direction: r.direction,
            status: r.status,
            routeName: r.route_name ?? null,
            scheduledAt: r.scheduled_at?.toISOString() ?? null,
          })),
          purchases: purchases.rows.map((p) => ({
            id: p.id,
            plan: p.plan,
            state: p.state,
            cashDue: money(Number(p.cash_due_pesewas)),
            createdAt: p.created_at.toISOString(),
          })),
        },
      },
      headers: {},
    };
  }

  if (operation === 'getOpsRiderSummary') {
    if (Object.keys(query).length) fail(400, 'invalid_query', 'Unsupported query parameters.');
    const row = (await client.query(SUMMARY, [now])).rows[0];
    const average = row.average_rides_used === null ? null : Number(row.average_rides_used);
    return {
      status: 200,
      body: {
        data: {
          generatedAt: now.toISOString(),
          enabledAccounts: row.enabled_accounts,
          waitingRiders: row.waiting_riders,
          active: row.active,
          paused: row.paused,
          lapsed: row.lapsed,
          weekly: row.weekly,
          biweekly: row.biweekly,
          monthly: row.monthly,
          annual: row.annual,
          creditOutstanding: money(Number(row.credit_outstanding)),
          averageRidesUsed: average === null ? null : Math.round(average * 10) / 10,
        },
      },
      headers: {},
    };
  }

  const limit = query.limit === undefined ? 50 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    fail(400, 'invalid_limit', 'Page size must be between 1 and 200.');
  const q = pattern(query.q);
  // Bound to the caller and the search, so a cursor from one search cannot be
  // replayed against another and silently skip the riders it would have shown.
  const order = query.order ?? 'newest';
  if (!Object.hasOwn(sortColumns, order)) fail(400, 'invalid_query', 'Invalid rider order.');
  if (query.status && !['active', 'paused', 'lapsed', 'none'].includes(query.status))
    fail(400, 'invalid_query', 'Invalid membership status.');
  if (query.routeId && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(query.routeId))
    fail(400, 'invalid_query', 'Invalid route.');
  if (query.ending !== undefined && query.ending !== 'this_month')
    fail(400, 'invalid_query', 'Unsupported membership end period.');
  const endings = query.ending === 'this_month';
  let baseContext = `riders:${operation}:${actor.userId}:${q ?? ''}`;
  if (endings)
    baseContext = JSON.stringify([baseContext, 'recorded-end', now.toISOString().slice(0, 7)]);
  const context =
    !query.order && !query.status && !query.routeId
      ? baseContext
      : baseContext + JSON.stringify([order, query.status, query.routeId]);
  const cursor = query.cursor ? cursors.decode(query.cursor, context, now) : null;
  const rows = (
    await client.query(riderPage(order as keyof typeof sortColumns, endings), [
      now,
      q,
      cursor?.time ?? null,
      cursor?.id ?? null,
      limit + 1,
      query.status ?? null,
      query.routeId ?? null,
    ])
  ).rows;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    status: 200,
    body: {
      data: page.map((r) => ({
        id: r.id,
        displayName: r.display_name || 'Rider',
        phone: r.phone ?? null,
        email: r.email ?? null,
        role: r.role,
        status: r.status,
        plan: r.plan ?? null,
        routeName: r.route_name ?? null,
        ridesLeft: r.rides_left === null ? null : Number(r.rides_left),
        availableCredit: money(Number(r.available_credit)),
        ...(endings
          ? {
              membershipId: r.membership_id,
              membershipEndedAt: r.membership_ended_at.toISOString(),
            }
          : {}),
        joinedAt: new Date(r.created_at).toISOString(),
        editToken: `"user:${r.id}:${r.version}"`,
      })),
      ...(endings ? { membershipEndMonth: now.toISOString().slice(0, 7) } : {}),
      page: {
        nextCursor:
          rows.length > limit && last
            ? cursors.encode(last.cursor_time, last.id, context, now)
            : null,
      },
    },
    headers: {},
  };
}
