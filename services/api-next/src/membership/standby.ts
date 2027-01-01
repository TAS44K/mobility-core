import {
  listInterests,
  createInterest,
  withdrawInterest,
  matchInterest,
} from './route-interests.js';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { fail, requireReason, TransportError } from '../transport/errors.js';
import { canonical, type Actor, type Body, type Outcome } from '../transport/service.js';
import type { PlanOfferEmail } from '../notifications/email.js';
import type { Purchases } from '../payments/purchases.js';
import { cursorCodec } from '../transport/cursor.js';
import { Pricing } from '../payments/pricing.js';
import type { CheckoutInput } from '../payments/foundation.js';
import { buildOfferTerms, travelDays } from './offer-terms.js';
import { retireExpiredOffer } from './expired-offer.js';
import { expireUnpaidOffers } from '../payments/offer-expiry.js';
import { isAvailablePlan } from '../payments/terms.js';

export const standbyOperations = [
  'listMyRouteInterests',
  'requestNewRoute',
  'withdrawRouteInterest',
  'listOpsRouteInterests',
  'offerNewRoute',
  'listMyStandby',
  'joinStandby',
  'withdrawStandby',
  'acceptStandbyOffer',
  'listOpsStandby',
  'offerStandby',
] as const;
export type StandbyOperation = (typeof standbyOperations)[number];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const identifier = (value: unknown) => {
  if (typeof value !== 'string' || !uuid.test(value)) fail(404, 'not_found', 'Resource not found.');
  return value.toLowerCase();
};
type Row = Record<string, any>;
// The latest offer remains displayable after withdrawal. Historical rows must never duplicate a waitlist application.
const latestOffer = `LEFT JOIN LATERAL (
  SELECT candidate.* FROM app.standby_offers candidate WHERE candidate.application_id=a.id
  ORDER BY (candidate.state <> 'cancelled') DESC, candidate.created_at DESC, candidate.id DESC LIMIT 1
) o ON true`;
const view = (row: Row) => ({
  id: row.id as string,
  riderId: row.user_id as string,
  riderName: row.rider_name as string,
  routeName: row.route_name as string,
  state: row.state as string,
  selection: row.selection as Body,
  travelDays: row.travel_days ?? [],
  offer: row.offer_id
    ? {
        id: row.offer_id as string,
        state: row.offer_state as string,
        expiresAt: (row.expires_at as Date).toISOString(),
        purchaseId: (row.purchase_id as string | null) ?? null,
        terms: row.terms ?? null,
      }
    : null,
  createdAt: (row.created_at as Date).toISOString(),
});

export class StandbyService {
  constructor(
    private readonly options: {
      pool: Pool;
      authorizeSession: (c: PoolClient, actor: Actor) => Promise<void>;
      purchases: Purchases;
      offerEmail?: PlanOfferEmail;
      cursorSecret: Buffer;
    },
  ) {}
  private get cursors() {
    return cursorCodec(this.options.cursorSecret);
  }
  private async tx<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.options.pool.connect();
    try {
      await c.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='10s'");
      const result = await work(c);
      await c.query('COMMIT');
      return result;
    } catch (error) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
  }
  private async authorize(c: PoolClient, actor: Actor, admin = false) {
    await this.options.authorizeSession(c, actor);
    const user = (
      await c.query(
        'SELECT role,display_name,first_name,last_name FROM app.users WHERE id=$1 AND deleted_at IS NULL FOR SHARE',
        [actor.userId],
      )
    ).rows[0];
    if (user?.role !== (admin ? 'admin' : 'commuter'))
      fail(403, 'forbidden', 'The waitlist is not available to this account.');
    return user;
  }
  private async eligible(c: PoolClient, actor: Actor) {
    const user = await this.authorize(c, actor);
    if (!user.first_name?.trim() || !user.last_name?.trim())
      fail(
        409,
        'standby_profile_incomplete',
        'Add your first and last name before joining the waitlist.',
      );
    const verified = (
      await c.query(
        `SELECT 1 FROM app.commuter_phone_verifications
       WHERE user_id=$1 AND phone_hash IS NOT NULL AND revoked_at IS NULL`,
        [actor.userId],
      )
    ).rowCount;
    if (!verified)
      fail(409, 'phone_verification_required', 'Verify your phone before joining the waitlist.');
  }
  private async row(c: PoolClient, id: string, userId?: string, lock = false) {
    // Lock before reading the joined offer. A single SELECT FOR UPDATE OF a
    // can return a stale offer snapshot after waiting for another acceptor.
    if (lock)
      await c.query('SELECT id FROM app.standby_applications WHERE id=$1 FOR UPDATE', [
        identifier(id),
      ]);
    return (
      await c.query(
        `SELECT a.*,u.display_name AS rider_name,r.name AS route_name,
              o.id AS offer_id,o.state AS offer_state,o.expires_at,o.purchase_id,
              o.acceptance_key_hash,o.terms
       FROM app.standby_applications a
       JOIN app.users u ON u.id=a.user_id JOIN app.routes r ON r.id=a.route_id
       ${latestOffer}
       WHERE a.id=$1 AND ($2::uuid IS NULL OR a.user_id=$2)`,
        [identifier(id), userId ?? null],
      )
    ).rows[0];
  }
  async list(
    actor: Actor,
    admin = false,
    query: Record<string, string | undefined> = {},
  ): Promise<Outcome> {
    const limit = query.limit === undefined ? 30 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      fail(400, 'invalid_query', 'Limit must be between 1 and 100.');
    const filter = {
      routeId: query.routeId?.toLowerCase() || null,
      state: query.state || null,
      plan: query.plan || null,
      day: query.day ? Number(query.day) : null,
      q: query.q?.trim() || null,
    };
    if (
      (!admin && Object.values(filter).some((v) => v !== null)) ||
      (filter.routeId && !uuid.test(filter.routeId)) ||
      (filter.state &&
        !['submitted', 'offered', 'checkout_open', 'completed', 'withdrawn'].includes(
          filter.state,
        )) ||
      (filter.plan && !isAvailablePlan(filter.plan)) ||
      (filter.day !== null &&
        (!Number.isInteger(filter.day) || filter.day < 1 || filter.day > 7)) ||
      (filter.q && filter.q.length > 100)
    )
      fail(400, 'invalid_query', 'Invalid standby filter.');
    const context = `${actor.userId}:standby:${admin ? 'ops' : 'rider'}:${canonical(filter)}`;
    const cursor = query.cursor ? this.cursors.decode(query.cursor, context, new Date()) : null;
    return this.tx(async (c) => {
      if (!admin) await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [actor.userId]);
      await this.authorize(c, actor, admin);
      if (!admin) await expireUnpaidOffers(c, actor.userId);
      const rows = (
        await c.query(
          `SELECT a.*,u.display_name AS rider_name,r.name AS route_name,
                o.id AS offer_id,o.state AS offer_state,o.expires_at,o.purchase_id,o.terms,
                to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
         FROM app.standby_applications a
         JOIN app.users u ON u.id=a.user_id AND u.deleted_at IS NULL
         JOIN app.routes r ON r.id=a.route_id
         ${latestOffer}
         WHERE ($1::uuid IS NULL OR a.user_id=$1)
           AND ($2::timestamptz IS NULL OR (a.created_at,a.id)<($2::timestamptz,$3::uuid))
           AND ($5::uuid IS NULL OR a.route_id=$5)
           AND ($6::text IS NULL OR a.state=$6)
           AND ($7::text IS NULL OR a.selection->>'plan'=$7)
           AND ($8::int IS NULL OR $8=ANY(a.travel_days))
           AND ($9::text IS NULL OR strpos(lower(u.display_name),lower($9))>0)
         ORDER BY a.created_at DESC,a.id DESC LIMIT $4`,
          [
            admin ? null : actor.userId,
            cursor?.time ?? null,
            cursor?.id ?? null,
            limit + 1,
            filter.routeId,
            filter.state,
            filter.plan,
            filter.day,
            filter.q,
          ],
        )
      ).rows;
      // Counts ignore the selected route and page cursor, but respect all other
      // filters. This lets Ops compare complete route demand, not loaded rows.
      const routeDemand = admin
        ? (
            await c.query(
              `SELECT a.route_id AS "routeId",r.name AS "routeName",count(*)::int AS requests
         FROM app.standby_applications a
         JOIN app.users u ON u.id=a.user_id AND u.deleted_at IS NULL
         JOIN app.routes r ON r.id=a.route_id
         WHERE ($1::text IS NULL OR a.state=$1)
           AND ($2::text IS NULL OR a.selection->>'plan'=$2)
           AND ($3::int IS NULL OR $3=ANY(a.travel_days))
           AND ($4::text IS NULL OR strpos(lower(u.display_name),lower($4))>0)
         GROUP BY a.route_id,r.name ORDER BY requests DESC,r.name,a.route_id`,
              [filter.state, filter.plan, filter.day, filter.q],
            )
          ).rows
        : undefined;
      const last = rows[limit - 1];
      return {
        status: 200,
        headers: {},
        body: {
          data: rows.slice(0, limit).map(view),
          ...(routeDemand ? { routeDemand } : {}),
          page: {
            nextCursor:
              rows.length > limit && last
                ? this.cursors.encode(last.cursor_time, last.id, context, new Date())
                : null,
          },
        },
      };
    });
  }
  private async validateLegs(
    c: PoolClient,
    routeId: string,
    raw: unknown,
    requestedDays?: number[],
  ) {
    const legs = raw as Body[];
    if (
      !Array.isArray(legs) ||
      legs.length !== 2 ||
      new Set(legs.map((leg) => leg.direction)).size !== 2
    )
      fail(400, 'invalid_selection', 'Select outbound and return service legs.');
    for (const leg of legs) {
      const schedule = (
        await c.query<{ weekdays: number[] }>(
          `SELECT s.weekdays FROM app.service_schedules s
           JOIN app.route_pattern_versions v ON v.id=s.pattern_version_id
           JOIN app.route_patterns p ON p.id=v.pattern_id
           JOIN app.routes r ON r.id=p.route_id
           JOIN app.route_pattern_stops a ON a.id=$4 AND a.pattern_version_id=v.id
           JOIN app.route_pattern_stops b ON b.id=$5 AND b.pattern_version_id=v.id
           WHERE s.id=$1 AND v.id=$2 AND p.route_id=$3 AND p.direction=$6
             AND a.ordinal<b.ordinal AND r.archived_at IS NULL AND v.state='published'
             AND (v.effective_to IS NULL OR v.effective_to>clock_timestamp())
             AND (s.effective_to IS NULL OR s.effective_to>=(clock_timestamp() AT TIME ZONE 'Africa/Accra')::date)`,
          [
            identifier(leg.scheduleId),
            identifier(leg.patternVersionId),
            routeId,
            identifier(leg.pickupOccurrenceId),
            identifier(leg.dropoffOccurrenceId),
            leg.direction,
          ],
        )
      ).rows[0];
      if (!schedule) fail(409, 'invalid_selection', 'Select current ordered service stops.');
      if (requestedDays && !requestedDays.some((day) => schedule.weekdays.includes(day)))
        fail(
          409,
          'invalid_selection',
          'Choose services that run on your travel days in both directions.',
        );
    }
  }
  async interests(actor: Actor, admin: boolean, query: Record<string, string | undefined>) {
    return this.tx(async (c) => {
      await this.authorize(c, actor, admin);
      return listInterests(c, this.options.cursorSecret, actor.userId, admin, query);
    });
  }
  async requestRoute(actor: Actor, input: Body, key: string) {
    return this.tx(async (c) => {
      await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [actor.userId]);
      await this.eligible(c, actor);
      return createInterest(c, actor.userId, input, key);
    });
  }
  async withdrawRoute(actor: Actor, id: string) {
    return this.tx(async (c) => {
      await this.authorize(c, actor);
      return withdrawInterest(c, actor.userId, identifier(id));
    });
  }
  async join(actor: Actor, input: Body): Promise<Outcome> {
    return this.tx(async (c) => {
      // A user-level lock serializes concurrent applications for the same account.
      await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [actor.userId]);
      await this.eligible(c, actor);
      await expireUnpaidOffers(c, actor.userId);
      const selection = input.selection as Body;
      const days = travelDays(input.travelDays);
      if (
        !selection ||
        !isAvailablePlan(selection.plan) ||
        typeof selection.useCredit !== 'boolean'
      )
        fail(400, 'invalid_selection', 'Select a commute and credit preference.');
      const routeId = identifier(selection.routeId);
      const existing = (
        await c.query(
          "SELECT id,selection,travel_days FROM app.standby_applications WHERE user_id=$1 AND state IN ('submitted','offered','checkout_open') FOR UPDATE",
          [actor.userId],
        )
      ).rows[0];
      if (existing) {
        if (
          canonical(existing.selection) !== canonical(selection) ||
          canonical(existing.travel_days) !== canonical(days)
        )
          fail(409, 'standby_already_joined', 'Withdraw your existing waitlist request first.');
        return {
          status: 200,
          headers: {},
          body: { data: view((await this.row(c, existing.id, actor.userId))!) },
        };
      }
      // Paid members can request a non-overlapping prepaid renewal.
      await this.validateLegs(c, routeId, selection.legs, days);
      const id = (
        await c.query(
          `INSERT INTO app.standby_applications(user_id,route_id,selection,travel_days)
         VALUES ($1,$2,$3::jsonb,$4) RETURNING id`,
          [actor.userId, routeId, JSON.stringify(selection), days],
        )
      ).rows[0].id as string;
      await c.query(
        "INSERT INTO app.standby_events(application_id,actor_user_id,action) VALUES ($1,$2,'join')",
        [id, actor.userId],
      );
      return {
        status: 201,
        headers: {},
        body: { data: view((await this.row(c, id, actor.userId))!) },
      };
    });
  }
  async withdraw(actor: Actor, id: string): Promise<Outcome> {
    return this.tx(async (c) => {
      await this.authorize(c, actor);
      const row = await this.row(c, id, actor.userId, true);
      if (!row) fail(404, 'not_found', 'Resource not found.');
      if (!['submitted', 'offered'].includes(row.state) || row.offer_state === 'accepting')
        fail(409, 'standby_not_withdrawable', 'A checkout already exists for this offer.');
      await c.query(
        "UPDATE app.standby_offers SET state='cancelled' WHERE application_id=$1 AND state='offered'",
        [id],
      );
      await c.query(
        "UPDATE app.standby_applications SET state='withdrawn',updated_at=clock_timestamp() WHERE id=$1",
        [id],
      );
      await c.query(
        "INSERT INTO app.standby_events(application_id,actor_user_id,action) VALUES ($1,$2,'withdraw')",
        [id, actor.userId],
      );
      return {
        status: 200,
        headers: {},
        body: { data: view((await this.row(c, id, actor.userId))!) },
      };
    });
  }
  async offer(
    actor: Actor,
    id: string,
    payload: Body,
    key: string,
    fromInterest = false,
  ): Promise<Outcome> {
    const input = fromInterest ? (payload.offer as Body) : payload;
    const keyHash = createHash('sha256').update(key).digest('hex');
    const inputHash = createHash('sha256').update(canonical(payload)).digest('hex');
    let queued: string | undefined;
    const result = await this.tx<Outcome>(async (c) => {
      await this.authorize(c, actor, true);
      if (fromInterest) {
        await matchInterest(c, actor.userId, identifier(id), payload, (routeId, legs) =>
          this.validateLegs(c, identifier(routeId), legs),
        );
      } else {
        // Serialize with route matching, rider withdrawal and checkout before locking the application.
        const rider = await c.query(
          `SELECT u.id FROM app.users u JOIN app.standby_applications a ON u.id=a.user_id
           WHERE a.id=$1 AND u.deleted_at IS NULL FOR UPDATE OF u`,
          [identifier(id)],
        );
        if (!rider.rowCount) fail(404, 'not_found', 'Resource not found.');
      }
      const row = await this.row(c, id, undefined, true);
      if (!row) fail(404, 'not_found', 'Resource not found.');
      const expiry = new Date(String(input.expiresAt));
      const previous = (
        await c.query(
          `SELECT o.input_hash,o.offer_receipt FROM app.standby_offers o
           JOIN app.standby_applications a ON a.id=o.application_id
           WHERE a.user_id=$1 AND o.offer_key_hash=$2 AND o.application_id IN ($3,$4)
           ORDER BY (o.application_id=$3) DESC LIMIT 1`,
          [
            row.user_id,
            keyHash,
            id,
            !fromInterest && row.state === 'withdrawn' ? row.offer_id : null,
          ],
        )
      ).rows[0];
      if (previous) {
        if (previous.input_hash !== inputHash)
          fail(409, 'idempotency_conflict', 'This key was used for a different offer.');
        if (!previous.offer_receipt) fail(409, 'offer_unavailable', 'This offer is unavailable.');
        return { status: 201, headers: {}, body: { data: previous.offer_receipt } };
      }
      if (!fromInterest && row.state === 'offered') {
        // Acceptance is keyed by application, not offer. Use the expired offer's
        // UUID for a separate application so retries can locate the same receipt.
        const replacementId = await retireExpiredOffer(c, row.user_id, actor.userId, id);
        if (!replacementId)
          fail(409, 'standby_not_pending', 'Only an expired, unaccepted offer can be replaced.');
        await c.query(
          `INSERT INTO app.standby_applications(id,user_id,route_id,selection,travel_days)
           SELECT $1,user_id,route_id,selection,travel_days FROM app.standby_applications WHERE id=$2`,
          [replacementId, id],
        );
        id = replacementId;
      } else if (row.state !== 'submitted' || row.offer_id) {
        fail(409, 'standby_not_pending', 'This application is not pending.');
      }
      const reason = requireReason(input);
      const now = new Date();
      const ms = expiry.getTime() - now.getTime();
      if (!Number.isFinite(ms) || ms < 60000 || ms > 7 * 86400000)
        fail(400, 'invalid_offer_expiry', 'Allow between one minute and seven days to pay.');
      if (!row.travel_days)
        fail(
          409,
          'standby_days_required',
          'Ask the rider to submit a new request with travel days.',
        );
      const { terms, expiresAt } = await buildOfferTerms(
        c,
        new Pricing(this.options),
        row.selection as CheckoutInput,
        row.travel_days,
        input,
        { now, allowSameDay: true },
      );
      if (expiresAt.getTime() - Date.now() < 60000)
        fail(
          409,
          'offer_service_unavailable',
          'Leave at least one minute to pay before service starts.',
        );
      const overlap = (
        await c.query(
          `SELECT 1 FROM app.billing_periods WHERE user_id=$1 AND state='open' AND effective_ends_at>$2::date`,
          [row.user_id, terms.coverageStart],
        )
      ).rowCount;
      if (overlap)
        fail(409, 'coverage_active', 'Start this offer after the current coverage ends.');
      const offerId = (
        await c.query(
          `INSERT INTO app.standby_offers(application_id,expires_at,offer_key_hash,terms,input_hash)
           VALUES ($1,$2,$3,$4::jsonb,$5) RETURNING id`,
          [id, expiresAt, keyHash, JSON.stringify(terms), inputHash],
        )
      ).rows[0].id as string;
      await c.query(
        `INSERT INTO app.rider_notifications(user_id,kind,source_id,target_type,target_id)
         VALUES ($1,'standby_offered',$2,'standby',$3)`,
        [row.user_id, offerId, id],
      );
      await c.query(
        "UPDATE app.standby_applications SET state='offered',updated_at=clock_timestamp() WHERE id=$1",
        [id],
      );
      await c.query(
        "INSERT INTO app.standby_events(application_id,actor_user_id,action,reason) VALUES ($1,$2,'offer',$3)",
        [id, actor.userId, reason],
      );
      const receipt = view((await this.row(c, id))!);
      await c.query('UPDATE app.standby_offers SET offer_receipt=$2::jsonb WHERE id=$1', [
        offerId,
        JSON.stringify(receipt),
      ]);
      queued = await this.options.offerEmail?.queueOffer(c, row.user_id, offerId);
      return { status: 201, headers: {}, body: { data: receipt } };
    });
    // Never contact the provider inside the offer transaction. If this
    // immediate attempt fails, the ordinary email worker owns the retry.
    if (queued) void this.options.offerEmail?.sendQueued?.(queued).catch(() => undefined);
    return result;
  }
  async accept(actor: Actor, id: string, key: string): Promise<Outcome> {
    const keyHash = createHash('sha256').update(key).digest('hex');
    const accepted = await this.tx(async (c) => {
      await this.eligible(c, actor);
      const row = await this.row(c, id, actor.userId, true);
      if (!row) fail(404, 'not_found', 'Resource not found.');
      if (!row.terms && !row.purchase_id)
        fail(
          409,
          'offer_terms_required',
          'This older offer needs to be replaced with a priced offer.',
        );
      if (row.state === 'offered' && row.offer_state === 'offered') {
        // An older review database may contain multiple offers for one application ID.
        // An unversioned request cannot identify which of those terms the rider saw.
        const historical = await c.query(
          'SELECT 1 FROM app.standby_offers WHERE application_id=$1 AND id<>$2 LIMIT 1',
          [id, row.offer_id],
        );
        if (historical.rowCount)
          fail(409, 'offer_unavailable', 'This offer was replaced. Contact the Trotxi team.');
        if (row.expires_at <= new Date()) fail(409, 'offer_expired', 'This offer has expired.');
        const claimed = await c.query(
          `UPDATE app.standby_offers SET state='accepting',acceptance_key_hash=$2
           WHERE id=$1 AND state='offered' AND expires_at>clock_timestamp() RETURNING id`,
          [row.offer_id, keyHash],
        );
        if (!claimed.rowCount) fail(409, 'offer_unavailable', 'This offer is unavailable.');
      } else if (
        !['accepting', 'checkout_open'].includes(row.offer_state) ||
        row.acceptance_key_hash !== keyHash
      )
        fail(409, 'offer_unavailable', 'This offer is unavailable.');
      return { selection: row.selection as Body, offerId: row.offer_id as string };
    });
    // The financial service freezes authoritative price and opens a *new*
    // Paystack checkout. No previous payment reference is reused.
    let purchase: Outcome;
    try {
      purchase = await this.options.purchases.create(
        actor,
        accepted.selection,
        key,
        accepted.offerId,
      );
    } catch (error) {
      // A definitive refusal happened before a checkout could be returned.
      // Keep uncertain/provider failures locked to the original retry key.
      if (
        error instanceof TransportError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 429
      ) {
        await this.tx(async (c) => {
          const row = await this.row(c, id, actor.userId, true);
          if (
            row?.offer_state === 'accepting' &&
            row.acceptance_key_hash === keyHash &&
            !row.purchase_id
          ) {
            await c.query(
              "UPDATE app.standby_offers SET state='offered',acceptance_key_hash=NULL WHERE id=$1",
              [row.offer_id],
            );
          }
        });
      }
      throw error;
    }
    const purchaseId = (purchase.body as { data: { id: string } }).data.id;
    await this.tx(async (c) => {
      await this.eligible(c, actor);
      const row = await this.row(c, id, actor.userId, true);
      if (!row || row.acceptance_key_hash !== keyHash)
        fail(409, 'offer_unavailable', 'This offer is unavailable.');
      if (row.purchase_id && row.purchase_id !== purchaseId)
        fail(409, 'offer_conflict', 'This offer already has another purchase.');
      await c.query(
        "UPDATE app.standby_offers SET state='checkout_open',purchase_id=$2 WHERE id=$1",
        [row.offer_id, purchaseId],
      );
      await c.query(
        `UPDATE app.standby_applications SET state=CASE WHEN EXISTS(SELECT 1 FROM app.purchases WHERE id=$2 AND state IN ('fulfilled','failed','cancelled')) THEN 'completed' ELSE 'checkout_open' END,updated_at=clock_timestamp() WHERE id=$1`,
        [id, purchaseId],
      );
      if (row.offer_state !== 'checkout_open')
        await c.query(
          "INSERT INTO app.standby_events(application_id,actor_user_id,action) VALUES ($1,$2,'accept')",
          [id, actor.userId],
        );
    });
    return purchase;
  }
}
