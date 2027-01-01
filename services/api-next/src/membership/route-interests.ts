import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Body, Outcome } from '../transport/service.js';
import { canonical } from '../transport/service.js';
import { fail } from '../transport/errors.js';
import { cursorCodec } from '../transport/cursor.js';
import { travelDays } from './offer-terms.js';
import { isAvailablePlan } from '../payments/terms.js';
import { retireExpiredOffer } from './expired-offer.js';
import { expireUnpaidOffers } from '../payments/offer-expiry.js';

const view = (row: Record<string, any>) => ({
  id: row.id,
  riderId: row.user_id,
  riderName: row.rider_name,
  preferences: row.preferences,
  state: row.state,
  createdAt: row.created_at.toISOString(),
});
const read = `SELECT i.*,u.display_name AS rider_name,
 to_char(i.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
 FROM app.route_interests i JOIN app.users u ON u.id=i.user_id AND u.deleted_at IS NULL`;

export async function listInterests(
  c: PoolClient,
  secret: Buffer,
  actorId: string,
  admin: boolean,
  query: Record<string, string | undefined>,
): Promise<Outcome> {
  const limit = Number(query.limit ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    fail(400, 'invalid_query', 'Choose 1 to 100 requests.');
  const cursors = cursorCodec(secret);
  const scope = actorId + ':route-interests:' + (admin ? 'ops' : 'me');
  const cursor = query.cursor ? cursors.decode(query.cursor, scope, new Date()) : null;
  const { rows } = await c.query(
    read +
      ` WHERE i.state='pending' AND ($1::uuid IS NULL OR i.user_id=$1)
  AND ($2::timestamptz IS NULL OR (i.created_at,i.id)<($2::timestamptz,$3::uuid))
  ORDER BY i.created_at DESC,i.id DESC LIMIT $4`,
    [admin ? null : actorId, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
  );
  const last = rows[limit - 1];
  return {
    status: 200,
    headers: {},
    body: {
      data: rows.slice(0, limit).map(view),
      page: {
        nextCursor:
          rows.length > limit ? cursors.encode(last.cursor_time, last.id, scope, new Date()) : null,
      },
    },
  };
}

export async function createInterest(
  c: PoolClient,
  userId: string,
  input: Body,
  key: string,
): Promise<Outcome> {
  const clean = (v: unknown) =>
    typeof v === 'string' ? v.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
  const origin = clean(input.origin),
    destination = clean(input.destination);
  if (
    [origin, destination].some((s) => s.length < 2 || s.length > 100 || !/[\p{L}\p{N}]/u.test(s)) ||
    origin.toLowerCase() === destination.toLowerCase()
  )
    fail(400, 'invalid_corridor', 'Choose two different pickup and destination areas.');
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (
    typeof input.outboundTime !== 'string' ||
    typeof input.returnTime !== 'string' ||
    !isAvailablePlan(input.plan) ||
    !time.test(String(input.outboundTime)) ||
    !time.test(String(input.returnTime))
  )
    fail(400, 'invalid_preferences', 'Choose a plan and two valid departure times.');
  const preferences = {
    origin,
    destination,
    travelDays: travelDays(input.travelDays),
    plan: String(input.plan),
    outboundTime: String(input.outboundTime),
    returnTime: String(input.returnTime),
    notes: clean(input.notes),
  };
  const hash = createHash('sha256').update(key).digest('hex');
  const previous = (await c.query(read + ' WHERE i.user_id=$1 AND i.key_hash=$2', [userId, hash]))
    .rows[0];
  if (previous) {
    if (canonical(previous.preferences) !== canonical(preferences))
      fail(409, 'idempotency_conflict', 'This request key has already been used.');
    return { status: 201, headers: {}, body: { data: view(previous) } };
  }
  const { rows } = await c.query(
    `SELECT lower(preferences->>'origin')=lower($2) AND lower(preferences->>'destination')=lower($3) AS duplicate FROM app.route_interests WHERE user_id=$1 AND state='pending'`,
    [userId, origin, destination],
  );
  if (rows.some((r) => r.duplicate))
    fail(
      409,
      'duplicate_corridor',
      'You already requested this route. Withdraw it before changing your preferences.',
    );
  if (rows.length >= 5)
    fail(409, 'interest_limit', 'Withdraw a request before adding another route.');
  const inserted = await c.query(
    'INSERT INTO app.route_interests(user_id,preferences,key_hash) VALUES ($1,$2,$3) RETURNING id',
    [userId, preferences, hash],
  );
  return {
    status: 201,
    headers: {},
    body: { data: view((await c.query(read + ' WHERE i.id=$1', [inserted.rows[0].id])).rows[0]) },
  };
}

export async function withdrawInterest(
  c: PoolClient,
  userId: string,
  id: string,
): Promise<Outcome> {
  const row = (
    await c.query(read + ' WHERE i.id=$1 AND i.user_id=$2 FOR UPDATE OF i', [id, userId])
  ).rows[0];
  if (!row) fail(404, 'not_found', 'Route request not found.');
  if (row.state === 'offered')
    fail(409, 'already_offered', 'An offer has arrived. Review it in your waitlist.');
  if (row.state === 'pending')
    await c.query(
      "UPDATE app.route_interests SET state='withdrawn',resolved_at=clock_timestamp() WHERE id=$1",
      [id],
    );
  return { status: 200, headers: {}, body: { data: view({ ...row, state: 'withdrawn' }) } };
}

// The request ID becomes the application ID. The offer, audit event and notification
// are written in this transaction. An exact retry uses the existing offer receipt.
export async function matchInterest(
  c: PoolClient,
  actorId: string,
  id: string,
  input: Body,
  validate: (routeId: unknown, legs: unknown) => Promise<void>,
) {
  const user = (
    await c.query(
      `SELECT u.id,u.first_name,u.last_name FROM app.users u
 JOIN app.route_interests i ON i.user_id=u.id WHERE i.id=$1 AND u.deleted_at IS NULL FOR UPDATE OF u`,
      [id],
    )
  ).rows[0];
  if (!user) fail(404, 'not_found', 'Route request not found.');
  const row = (await c.query('SELECT * FROM app.route_interests WHERE id=$1 FOR UPDATE', [id]))
    .rows[0];
  if (row.state === 'offered') return;
  if (row.state !== 'pending') fail(409, 'interest_closed', 'This rider withdrew their request.');
  if (
    !user.first_name?.trim() ||
    !user.last_name?.trim() ||
    !(
      await c.query(
        'SELECT 1 FROM app.commuter_phone_verifications WHERE user_id=$1 AND phone_hash IS NOT NULL AND revoked_at IS NULL',
        [user.id],
      )
    ).rowCount
  )
    fail(409, 'incomplete_profile', 'The rider needs a complete profile and verified phone.');
  await expireUnpaidOffers(c, user.id);
  await retireExpiredOffer(c, user.id, actorId);
  if (
    (
      await c.query(
        "SELECT 1 FROM app.standby_applications WHERE user_id=$1 AND state IN ('submitted','offered','checkout_open')",
        [user.id],
      )
    ).rowCount
  )
    fail(
      409,
      'standby_already_joined',
      'This rider already has an open request or offer. Resolve it first.',
    );
  await validate(input.routeId, input.legs);
  const selection = {
    routeId: input.routeId,
    legs: input.legs,
    plan: row.preferences.plan,
    useCredit: false,
  };
  await c.query(
    'INSERT INTO app.standby_applications(id,user_id,route_id,selection,travel_days) VALUES ($1,$2,$3,$4,$5)',
    [id, user.id, input.routeId, selection, row.preferences.travelDays],
  );
  await c.query(
    "UPDATE app.route_interests SET state='offered',resolved_at=clock_timestamp() WHERE id=$1",
    [id],
  );
}
