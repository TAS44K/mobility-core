import { beginTransaction } from '../db/transaction.js';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Actor, Body, Outcome, ReservationChange } from '../transport/service.js';
import { canonical } from '../transport/service.js';
import { fail, mapDatabaseError, requireReason, TransportError } from '../transport/errors.js';
import { cursorCodec } from '../transport/cursor.js';
import type { FinancialDependencies, PurchaseLeg } from '../payments/foundation.js';

export const membershipOperations = [
  'getPersonalPause',
  'previewPersonalPause',
  'createPersonalPause',
  'resumePersonalPause',
  'runPersonalPauseResumes',
  'getMembership',
  'listCommuteRequests',
  'createCommuteRequest',
  'withdrawCommuteRequest',
  'listOpsCommuteRequests',
  'decideCommuteRequest',
  'listCommuteEvents',
  'listCommuteSlots',
  'createCommuteSlot',
  'retireCommuteSlot',
  'listReservations',
  'getReservation',
  'rateReservation',
  'decideReservation',
  'allocateReservation',
  'createAccountRestriction',
  'releaseAccountRestriction',
  'runAskDispatch',
  'runReservationDefaults',
] as const;
export type MembershipOperation = (typeof membershipOperations)[number];
export interface MembershipOptions {
  pool: Pool;
  authorizeSession: FinancialDependencies['authorizeSession'];
  cursorSecret: Buffer;
  // Must read authoritative pricing using THIS client, never an external call.
  // Until pricing is composed, application of a transfer fails closed.
  fareForSelection?: (c: PoolClient, selectionId: string) => Promise<number | null>;
  now?: () => Date;
}
type Row = Record<string, any>;
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const date = (d: Date) => d.toISOString().slice(0, 10); // Africa/Accra is UTC.
/** When the evening ask for tomorrow runs (service-maintenance.yml, 21:00 Accra). */
const ASK_HOUR = 21;
const departureChanged = 'This departure is no longer available. Refresh to see your next journey.';
// Never require a bus to confirm. At the same departure time prefer an available
// seat, then a stable run order. The reservation trigger still enforces capacity.
const departureOrder = `t.scheduled_at,
  EXISTS (SELECT 1 FROM app.vehicles v WHERE v.id=t.vehicle_id AND v.capacity >
    (SELECT count(*) FROM app.reservations seat WHERE seat.trip_id=t.id
      AND seat.status IN ('reserved','boarded','no_show'))) DESC,
  t.run_number,t.id`;
// pg parses DATE as local midnight; preserve its calendar fields on every host.
const dayString = (d: Date | string) =>
  d instanceof Date
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    : d;
const iso = (d: Date) => d.toISOString();
const token = (r: Row) => `"membership:${r.id}:${r.version}"`;
const id = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    fail(404, 'not_found', 'Resource not found.');
  return value.toLowerCase();
};
const audit = (r: Row) => ({
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
  version: r.version,
});
const ops = (op: string) =>
  [
    'listOpsCommuteRequests',
    'decideCommuteRequest',
    'listCommuteEvents',
    'listCommuteSlots',
    'createCommuteSlot',
    'retireCommuteSlot',
    'createAccountRestriction',
    'releaseAccountRestriction',
    'runAskDispatch',
    'runReservationDefaults',
    'runPersonalPauseResumes',
    'allocateReservation',
  ].includes(op);

export class MembershipService {
  private readonly cursors;
  constructor(private readonly options: MembershipOptions) {
    this.cursors = cursorCodec(options.cursorSecret);
  }
  private now() {
    return this.options.now?.() ?? new Date();
  }
  private async tx<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.options.pool.connect();
    try {
      await beginTransaction(c);
      const out = await work(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK');
      throw mapDatabaseError(e);
    } finally {
      c.release();
    }
  }
  private async authorize(c: PoolClient, actor: Actor, operation: string) {
    await this.options.authorizeSession(c, actor, { operation });
    const user = (
      await c.query('SELECT role FROM app.users WHERE id=$1 AND deleted_at IS NULL FOR SHARE', [
        actor.userId,
      ])
    ).rows[0];
    if (!user) fail(401, 'unauthenticated', 'Account unavailable.');
    if (user.role !== (ops(operation) ? 'admin' : 'commuter'))
      fail(403, 'forbidden', 'This operation is not permitted.');
  }
  private async lockUser(c: PoolClient, userId: string) {
    if (
      !(
        await c.query(
          "SELECT id FROM app.users WHERE id=$1 AND deleted_at IS NULL AND role='commuter' FOR UPDATE",
          [userId],
        )
      ).rowCount
    )
      fail(404, 'not_found', 'Rider not found.');
  }
  private async expireUnallocatedJourneys(c: PoolClient, userId: string) {
    // Caller holds the rider lock. Release yesterday's unfulfilled intent before
    // either total-ride or offered-direction allowance checks. Today's and
    // future holds remain valid; allocated seats still require normal settlement.
    await c.query(
      `UPDATE app.reservations SET status='unseated',journey_confirmed=false
       WHERE user_id=$1 AND status='pending' AND journey_confirmed AND service_date<$2::date`,
      [userId, date(this.now())],
    );
  }
  private async period(c: PoolClient, userId: string) {
    await c.query('SELECT app.settle_personal_pauses($1)', [userId]);
    const b = (
      await c.query(
        "SELECT b.*,p.fare_pesewas,to_jsonb(p)->'offer_terms' AS offer_terms FROM app.billing_periods b JOIN app.purchases p ON p.id=b.purchase_id WHERE b.user_id=$1 AND b.state='open' AND b.starts_at<=$2 ORDER BY b.starts_at DESC LIMIT 1 FOR UPDATE OF b",
        [userId, this.now()],
      )
    ).rows[0];
    if (!b) fail(409, 'coverage_required', 'Current paid coverage is required.');
    return b;
  }
  private async blocks(c: PoolClient, userId: string, periodId: string | null) {
    return (
      await c.query(
        `SELECT 'ops_restriction' AS kind,'account' AS scope,NULL::uuid AS "periodId" FROM app.account_restrictions WHERE user_id=$1 AND released_at IS NULL
      UNION ALL SELECT 'dispute','period',period_id FROM app.payment_access_blocks WHERE period_id=$2 AND released_at IS NULL
      UNION ALL SELECT 'paused','period',period_id FROM app.membership_pauses WHERE period_id=$2 AND ended_at IS NULL
      UNION ALL SELECT 'paused','period',period_id FROM app.personal_pauses WHERE period_id=$2 AND app.personal_pause_blocks(period_id,app.personal_pause_now())`,
        [userId, periodId],
      )
    ).rows;
  }
  private async periodForDeparture(
    c: PoolClient,
    userId: string,
    day: string,
    direction: string,
    tripId: string | null,
  ) {
    await c.query('SELECT app.settle_personal_pauses($1)', [userId]);
    // The rider lock protects assignment changes. Discover without a trip lock,
    // lock funding first, then reserve() locks/rechecks the departure. Upcoming
    // paid coverage may fund a future trip without becoming current coverage.
    const periods = (
      await c.query(
        `SELECT b.*,p.fare_pesewas,to_jsonb(p)->'offer_terms' AS offer_terms
         FROM app.billing_periods b JOIN app.purchases p ON p.id=b.purchase_id
         WHERE b.user_id=$1 AND b.state='open' AND EXISTS (
           SELECT 1 FROM app.commute_assignments a
           JOIN app.commute_selection_legs l ON l.selection_id=a.selection_id
           JOIN app.trips t ON t.schedule_id=l.schedule_id AND t.service_date=$2
           WHERE a.period_id=b.id AND a.effective_from<=$2
             AND (a.effective_to IS NULL OR $2<a.effective_to) AND l.direction=$3
             AND ($4::uuid IS NULL OR t.id=$4)
             AND b.starts_at<=t.scheduled_at AND t.scheduled_at<b.effective_ends_at
         ) ORDER BY b.starts_at FOR UPDATE OF b`,
        [userId, day, direction, tripId],
      )
    ).rows;
    if (!periods.length)
      fail(
        409,
        'coverage_required',
        'This journey is unavailable on your plan. Refresh to see your next journey.',
      );
    if (periods.length !== 1) fail(409, 'departure_unavailable', departureChanged);
    return periods[0]!;
  }
  assertCheckoutAllowed: NonNullable<FinancialDependencies['assertCheckoutAllowed']> = async (
    c,
    b,
  ) => {
    await c.query('SELECT app.settle_personal_pauses($1)', [b.userId]);
    const periods = (
      await c.query("SELECT id FROM app.billing_periods WHERE membership_id=$1 AND state='open'", [
        b.membershipId,
      ])
    ).rows;
    if ((await this.blocks(c, b.userId, null)).length)
      fail(409, 'membership_blocked', 'Resolve the current membership block first.');
    for (const period of periods) {
      if (
        (await this.blocks(c, b.userId, period.id)).length ||
        (
          await c.query(
            "SELECT 1 FROM app.personal_pauses WHERE period_id=$1 AND state='planned'",
            [period.id],
          )
        ).rowCount
      )
        fail(
          409,
          'membership_blocked',
          'Resolve pauses and payment blocks before buying renewal coverage.',
        );
    }
  };
  assertPeriodCanClose: NonNullable<FinancialDependencies['assertPeriodCanClose']> = async (
    c,
    b,
  ) => {
    await c.query('SELECT app.settle_personal_pauses($1)', [b.userId]);
    if (
      (
        await c.query(`SELECT 1 FROM app.personal_pauses WHERE period_id=$1 AND state='planned'`, [
          b.periodId,
        ])
      ).rowCount
    )
      fail(409, 'period_paused', 'Personal pause time must settle before period close.');
    if (
      (
        await c.query(
          'SELECT 1 FROM app.membership_pauses WHERE period_id=$1 AND ended_at IS NULL',
          [b.periodId],
        )
      ).rowCount
    )
      fail(409, 'period_paused', 'Resume coverage before closing it.');
    if (
      (
        await c.query(
          "SELECT 1 FROM app.reservations WHERE period_id=$1 AND (status='reserved' OR (status IN ('boarded','no_show') AND settled_at IS NULL))",
          [b.periodId],
        )
      ).rowCount
    )
      fail(409, 'period_service_unsettled', 'Funded service must settle before period close.');
  };
  private async selection(c: PoolClient, routeId: string, legs: PurchaseLeg[]) {
    const s = (
      await c.query('INSERT INTO app.commute_selections(route_id) VALUES ($1) RETURNING id', [
        id(routeId),
      ])
    ).rows[0].id;
    for (const l of legs)
      await c.query('INSERT INTO app.commute_selection_legs VALUES ($1,$2,$3,$4,$5,$6)', [
        s,
        l.direction,
        id(l.scheduleId),
        id(l.patternVersionId),
        id(l.pickupOccurrenceId),
        id(l.dropoffOccurrenceId),
      ]);
    return s as string;
  }
  private async selectionView(c: PoolClient, selectionId: string, view = false) {
    return (await this.selectionViews(c, [selectionId], view)).get(selectionId)!;
  }
  private async selectionViews(c: PoolClient, ids: string[], view = false) {
    const selections = (
      await c.query(
        'SELECT s.id,s.route_id,r.name FROM app.commute_selections s JOIN app.routes r ON r.id=s.route_id WHERE s.id=ANY($1::uuid[])',
        [ids],
      )
    ).rows;
    const legs = (
      await c.query(
        `SELECT l.selection_id, l.direction,l.schedule_id AS "scheduleId",l.pattern_version_id AS "patternVersionId",l.pickup_occurrence_id AS "pickupOccurrenceId",l.dropoff_occurrence_id AS "dropoffOccurrenceId",
      to_char(d.local_departure,'HH24:MI') AS "localDeparture",d.time_zone AS "timeZone",a.name AS "pickupName",b.name AS "dropoffName"
      FROM app.commute_selection_legs l JOIN app.service_schedules d ON d.id=l.schedule_id JOIN app.route_pattern_stops a ON a.id=l.pickup_occurrence_id JOIN app.route_pattern_stops b ON b.id=l.dropoff_occurrence_id WHERE l.selection_id=ANY($1::uuid[]) ORDER BY l.selection_id,l.direction`,
        [ids],
      )
    ).rows;
    const bySelection = new Map<string, Row[]>();
    for (const { selection_id, ...leg } of legs) {
      const group = bySelection.get(selection_id) ?? [];
      group.push(leg);
      bySelection.set(selection_id, group);
    }
    return new Map(
      selections.map(
        (s) =>
          [
            s.id,
            {
              routeId: s.route_id,
              routeName: s.name,
              legs: (bySelection.get(s.id) ?? []).map((l) =>
                view
                  ? l
                  : {
                      direction: l.direction,
                      scheduleId: l.scheduleId,
                      patternVersionId: l.patternVersionId,
                      pickupOccurrenceId: l.pickupOccurrenceId,
                      dropoffOccurrenceId: l.dropoffOccurrenceId,
                    },
              ),
            },
          ] as const,
      ),
    );
  }
  materializeAssignment: NonNullable<FinancialDependencies['materializeAssignment']> = async (
    c,
    b,
  ) => {
    const p = (
      await c.query('SELECT route_id FROM app.purchases WHERE id=$1 AND user_id=$2', [
        b.purchaseId,
        b.userId,
      ])
    ).rows[0];
    const legs = (
      await c.query(
        'SELECT direction,schedule_id AS "scheduleId",pattern_version_id AS "patternVersionId",pickup_occurrence_id AS "pickupOccurrenceId",dropoff_occurrence_id AS "dropoffOccurrenceId" FROM app.purchase_legs WHERE purchase_id=$1 ORDER BY direction',
        [b.purchaseId],
      )
    ).rows as PurchaseLeg[];
    const selection = await this.selection(c, p.route_id, legs);
    // Period closure owns assignment/slot cleanup. A prepaid period must leave
    // the current assignment usable, including if the renewal is later refunded.
    await c.query(
      'INSERT INTO app.commute_assignments(user_id,membership_id,period_id,selection_id,purchase_id,effective_from) VALUES ($1,$2,$3,$4,$5,$6)',
      [b.userId, b.membershipId, b.periodId, selection, b.purchaseId, date(b.now)],
    );
    // Not b.now: for an offered purchase that is the coverage start, midnight,
    // not the moment the payment landed. The ask cut-off is about the clock.
    await this.askIfLate(c, b.userId, this.now());
  };
  // Caller already owns rider/period locks. No nested transaction or ledger write.
  reversePeriod = async (
    c: PoolClient,
    b: { userId: string; periodId: string; purchaseId: string },
  ) => {
    await this.cancelFuture(c, b.periodId, null, true);
  };
  private async cancelFuture(
    c: PoolClient,
    periodId: string,
    from: string | null,
    reversing = false,
  ) {
    await c.query(
      `SELECT t.id FROM app.trips t WHERE EXISTS(SELECT 1 FROM app.reservations r WHERE r.trip_id=t.id AND r.period_id=$1 AND r.status IN ('reserved','pending','unseated')) ORDER BY t.id FOR UPDATE`,
      [periodId],
    );
    if (
      !reversing &&
      (
        await c.query(
          `SELECT 1 FROM app.reservations r JOIN app.trips t ON t.id=r.trip_id WHERE r.period_id=$1 AND
      ((r.status IN ('boarded','no_show') AND r.settled_at IS NULL) OR (r.status='reserved' AND (t.status<>'scheduled' OR t.scheduled_at<=$2)))`,
          [periodId, this.now()],
        )
      ).rowCount
    )
      fail(409, 'service_unsettled', 'Settle current service before changing the commute.');
    await c.query(
      "UPDATE app.reservations SET status='operator_cancelled' WHERE period_id=$1 AND status IN ('reserved','pending','unseated') AND ($2::date IS NULL OR service_date>=$2)",
      [periodId, from],
    );
  }
  // Transport owns the trip lock. NEVER acquire rider or period locks here:
  // finance/reserve acquire them before trip locks. Cancellation changes no money.
  coordinateReservations = async (c: PoolClient, change: ReservationChange) => {
    const t = change.before;
    if (change.operation === 'cancelTrip') {
      // Charges are append-only and no ride-return path exists, so a trip
      // that already debited riders (boarding is allowed before start on the
      // service day) must be operated, not cancelled.
      if (
        (await c.query('SELECT 1 FROM app.reservation_charges WHERE trip_id=$1 LIMIT 1', [t.id]))
          .rowCount
      )
        fail(
          409,
          'trip_has_charged_riders',
          'Riders have already boarded this trip. Start and complete it instead of cancelling.',
        );
      await c.query(
        "UPDATE app.reservations SET status='operator_cancelled' WHERE trip_id=$1 AND (status IN ('reserved','unseated') OR (status='pending' AND NOT journey_confirmed))",
        [t.id],
      );
      return;
    }
    if (change.operation === 'assignTrip') {
      // Explicit null removes a vehicle; it is not an omitted patch field.
      const vehicle = 'vehicleId' in change.input ? change.input.vehicleId : t.vehicle_id;
      const n = (
        await c.query(
          "SELECT count(*)::int AS n FROM app.reservations WHERE trip_id=$1 AND status IN ('reserved','boarded','no_show')",
          [t.id],
        )
      ).rows[0].n;
      const capacity = vehicle
        ? (await c.query('SELECT capacity FROM app.vehicles WHERE id=$1 FOR SHARE', [vehicle]))
            .rows[0]?.capacity
        : 0;
      if (n > Number(capacity ?? 0))
        fail(
          409,
          'reserved_capacity',
          'The replacement vehicle cannot carry existing reservations.',
        );
    }
    if (change.operation === 'rescheduleTrip') {
      const when = new Date(String(change.input.scheduledAt));
      if (
        (
          await c.query(
            `SELECT 1 FROM app.reservations r JOIN app.billing_periods b ON b.id=r.period_id WHERE r.trip_id=$1 AND r.status='reserved' AND NOT(b.starts_at<=$2 AND $2<b.effective_ends_at)`,
            [t.id, when],
          )
        ).rowCount
      )
        fail(
          409,
          'funded_departure_outside_coverage',
          'The new time falls outside funded coverage.',
        );
    }
  };
  private async requestViews(c: PoolClient, rows: Row[], admin: boolean) {
    if (!rows.length) return [];
    const selections = await this.selectionViews(
      c,
      rows.map((r) => r.selection_id),
    );
    // Only expand rows from the authorized page. Never read names for riders.
    const extras = await c.query(
      `SELECT r.id, EXISTS(SELECT 1 FROM app.membership_pauses p WHERE p.request_id=r.id AND p.ended_at IS NULL) AS paused
        ${admin ? ',u.display_name AS rider_name' : ''}
        FROM app.commute_requests r
        ${admin ? 'LEFT JOIN app.users u ON u.id=r.user_id AND u.deleted_at IS NULL' : ''}
        WHERE r.id=ANY($1::uuid[])`,
      [rows.map((r) => r.id)],
    );
    const byId = new Map(extras.rows.map((row) => [row.id, row]));
    return rows.map((r) => {
      const s = selections.get(r.selection_id)!;
      const extra = byId.get(r.id)!;
      return {
        id: r.id,
        status: r.status,
        requested: {
          routeId: s.routeId,
          legs: s.legs,
          requestedDate: dayString(r.requested_date),
          pauseIfWaitlisted: r.pause_consent,
          ...(r.note ? { note: r.note } : {}),
        },
        effectiveDate: r.effective_date ? dayString(r.effective_date) : null,
        paused: extra.paused,
        decisionNote: r.decision_note,
        ...audit(r),
        ...(admin
          ? {
              riderId: r.user_id,
              riderName: extra.rider_name ?? null,
              routeName: s.routeName,
              slotId: r.slot_id,
              decidedBy: r.decided_by,
              editToken: token(r),
            }
          : {}),
      };
    });
  }
  private async slotViews(c: PoolClient, rows: Row[]) {
    if (!rows.length) return [];
    const selections = await this.selectionViews(
      c,
      rows.map((r) => r.selection_id),
    );
    return rows.map((r) => {
      const s = selections.get(r.selection_id)!;
      return {
        id: r.id,
        routeId: s.routeId,
        legs: s.legs,
        availableFrom: dayString(r.available_from),
        state: r.state,
        editToken: token(r),
        ...audit(r),
      };
    });
  }
  private reservationView(r: Row) {
    return {
      id: r.id,
      tripId: r.trip_id,
      tripStatus: r.trip_status ?? null,
      tripScheduledAt: r.trip_scheduled_at ? iso(r.trip_scheduled_at) : null,
      travelDate: dayString(r.service_date),
      direction: r.direction,
      status: r.status,
      source: r.source,
      journeyConfirmed:
        r.journey_confirmed || ['reserved', 'boarded', 'no_show'].includes(r.status),
      pickupOccurrenceId: r.pickup_occurrence_id,
      dropoffOccurrenceId: r.dropoff_occurrence_id,
      ...audit(r),
    };
  }
  private restrictionView(r: Row) {
    return {
      id: r.id,
      userId: r.user_id,
      reason: r.reason,
      reviewAt: iso(r.review_at),
      active: r.released_at === null,
      editToken: token(r),
      ...audit(r),
    };
  }
  private async render(c: PoolClient, op: string, resource: string, admin: boolean) {
    if (op === 'rateReservation') {
      const rating = (
        await c.query('SELECT stars,rated_at FROM app.ride_ratings WHERE reservation_id=$1', [
          resource,
        ])
      ).rows[0];
      if (!rating?.stars) fail(404, 'not_found', 'Rating unavailable.');
      return { stars: rating.stars, ratedAt: iso(rating.rated_at) };
    }
    if (op === 'createPersonalPause' || op === 'resumePersonalPause')
      return this.personalPauseView(c, resource);
    if (op.includes('CommuteSlot'))
      return (
        await this.slotViews(
          c,
          (await c.query('SELECT * FROM app.commute_slots WHERE id=$1', [resource])).rows,
        )
      )[0]!;
    if (op.includes('Restriction'))
      return this.restrictionView(
        (await c.query('SELECT * FROM app.account_restrictions WHERE id=$1', [resource])).rows[0],
      );
    if (op === 'decideReservation' || op === 'allocateReservation')
      return {
        reservation: this.reservationView(
          (
            await c.query(
              'SELECT r.*,t.status AS trip_status,t.scheduled_at AS trip_scheduled_at FROM app.reservations r LEFT JOIN app.trips t ON t.id=r.trip_id WHERE r.id=$1',
              [resource],
            )
          ).rows[0],
        ),
        pass: null,
      };
    return (
      await this.requestViews(
        c,
        (await c.query('SELECT * FROM app.commute_requests WHERE id=$1', [resource])).rows,
        admin,
      )
    )[0]!;
  }
  private match(r: Row, supplied?: string) {
    if (!supplied) fail(428, 'precondition_required', 'Supply the current edit token.');
    if (supplied !== token(r))
      fail(412, 'precondition_failed', 'Reload this resource before editing.');
  }
  private async commandOutcome(c: PoolClient, op: string, resource: string): Promise<Outcome> {
    // Replay renders current state, not a retained snapshot of erasable notes.
    // Its HTTP status and current edit token still obey the original contract.
    const data = await this.render(c, op, resource, ops(op));
    return {
      status: op.startsWith('create') ? 201 : 200,
      body: { data },
      headers: 'editToken' in data ? { ETag: String(data.editToken) } : {},
    } as Outcome;
  }
  async command(
    actor: Actor,
    op: MembershipOperation,
    target: string | undefined,
    input: Body,
    key: string,
    match?: string,
    parentUserId?: string,
  ): Promise<Outcome> {
    if (!key || key.length > 128) fail(400, 'idempotency_key_required', 'Supply a request key.');
    // Normalize identifier fields only; UUID-looking text in a rider's note
    // is still their text, not an identifier we are entitled to rewrite.
    const normalize = (value: Body[string], key = ''): Body[string] => {
      if (Array.isArray(value)) return value.map((v) => normalize(v));
      if (value !== null && typeof value === 'object')
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v, k)]));
      return typeof value === 'string' && (key === 'id' || key.endsWith('Id')) ? id(value) : value;
    };
    const normalized = normalize(input) as Body;
    const scope = target ? id(target) : actor.userId.toLowerCase();
    return this.tx(async (c) => {
      // Every command authorizes exactly once before target discovery. Rider
      // commands first lock only their authenticated own user, preserving the
      // financial/auth lock order without conditioning authorization on a
      // caller-supplied target or whether its database row exists.
      if (!ops(op)) await this.lockUser(c, actor.userId);
      await this.authorize(c, actor, op);
      // Discover the subject without exposing it, then re-read under rider lock.
      let userId = actor.userId;
      if (op === 'decideCommuteRequest')
        userId = (await c.query('SELECT user_id FROM app.commute_requests WHERE id=$1', [scope]))
          .rows[0]?.user_id;
      if (op === 'createAccountRestriction') userId = scope;
      if (op === 'releaseAccountRestriction')
        userId = (
          await c.query('SELECT user_id FROM app.account_restrictions WHERE id=$1', [scope])
        ).rows[0]?.user_id;
      if (op === 'allocateReservation')
        userId = (await c.query('SELECT user_id FROM app.reservations WHERE id=$1', [scope]))
          .rows[0]?.user_id;
      if (
        [
          'decideCommuteRequest',
          'createAccountRestriction',
          'releaseAccountRestriction',
          'allocateReservation',
        ].includes(op)
      ) {
        if (!userId) fail(404, 'not_found', 'Resource not found.');
        await this.lockUser(c, userId);
      }
      if (parentUserId && id(parentUserId) !== userId)
        fail(404, 'not_found', 'Restriction not found.');
      // Foreign rider resources are refused before receipt lookup or If-Match.
      if (
        op === 'rateReservation' &&
        !(
          await c.query('SELECT 1 FROM app.reservations WHERE id=$1 AND user_id=$2', [
            scope,
            actor.userId,
          ])
        ).rowCount
      )
        fail(404, 'not_found', 'Reservation not found.');
      if (
        (op === 'withdrawCommuteRequest' || op === 'resumePersonalPause') &&
        !(
          await c.query(
            `SELECT 1 FROM app.${op === 'resumePersonalPause' ? 'personal_pauses' : 'commute_requests'} WHERE id=$1 AND user_id=$2`,
            [scope, actor.userId],
          )
        ).rowCount
      )
        fail(404, 'not_found', 'Request not found.');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        JSON.stringify([actor.userId, op, scope, digest(key)]),
      ]);
      // A hash of one of five scores would disclose the score after erasure.
      // Rating replays compare against the erasable source row instead.
      const hash = digest(op === 'rateReservation' ? 'ride-rating' : canonical(normalized));
      const old = (
        await c.query(
          'SELECT * FROM app.membership_commands WHERE actor_user_id=$1 AND operation=$2 AND target=$3 AND key_hash=$4',
          [actor.userId, op, scope, digest(key)],
        )
      ).rows[0];
      if (old) {
        if (old.input_hash !== hash)
          fail(409, 'idempotency_conflict', 'This key was used for different input.');
        if (op === 'rateReservation') {
          const rating = (
            await c.query('SELECT stars FROM app.ride_ratings WHERE reservation_id=$1', [scope])
          ).rows[0];
          if (rating?.stars == null) fail(404, 'not_found', 'Rating unavailable.');
          if (rating.stars !== normalized.stars)
            fail(409, 'idempotency_conflict', 'This key was used for different input.');
        }
        if (Date.now() - old.created_at.getTime() >= 7 * 86400000)
          fail(409, 'idempotency_expired', 'Use a new request key.');
        return this.commandOutcome(c, op, old.resource_id);
      }
      // An Ops decision says why; the request row keeps only the latest note,
      // so the event keeps each one.
      const reason = op === 'decideCommuteRequest' ? requireReason({ reason: input.note }) : null;
      const resource = await this.mutate(c, actor, op, scope, normalized, match);
      const receipt = randomUUID();
      await c.query(
        'INSERT INTO app.membership_commands(id,actor_user_id,operation,target,key_hash,input_hash,resource_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [receipt, actor.userId, op, scope, digest(key), hash, resource],
      );
      await c.query(
        'INSERT INTO app.membership_events(command_id,actor_user_id,resource_id,action,reason) VALUES ($1,$2,$3,$4,$5)',
        [
          receipt,
          actor.userId,
          resource,
          op === 'decideCommuteRequest' ? String(input.action) : op,
          reason,
        ],
      );
      return this.commandOutcome(c, op, resource);
    });
  }
  private async mutate(
    c: PoolClient,
    actor: Actor,
    op: MembershipOperation,
    target: string,
    input: Body,
    match?: string,
  ): Promise<string> {
    const now = this.now();
    if (op === 'rateReservation') {
      const stars = input.stars;
      if (typeof stars !== 'number' || !Number.isInteger(stars) || stars < 1 || stars > 5)
        fail(400, 'invalid_request', 'Choose a rating from one to five stars.');
      // Own-rider lock is already held. Trip lock precedes reservation lock,
      // as in boarding and reservation coordination.
      const reservation = (
        await c.query('SELECT trip_id FROM app.reservations WHERE id=$1 AND user_id=$2', [
          target,
          actor.userId,
        ])
      ).rows[0];
      if (!reservation) fail(404, 'not_found', 'Reservation not found.');
      const trip = (
        await c.query('SELECT status FROM app.trips WHERE id=$1 FOR SHARE', [reservation.trip_id])
      ).rows[0];
      const row = (
        await c.query('SELECT status FROM app.reservations WHERE id=$1 FOR UPDATE', [target])
      ).rows[0];
      if (row.status !== 'boarded' || trip?.status !== 'completed')
        fail(
          409,
          'rating_not_available',
          'You can rate a ride after you have boarded and the trip is complete.',
        );
      const previous = (
        await c.query('SELECT stars FROM app.ride_ratings WHERE reservation_id=$1', [target])
      ).rows[0];
      if (previous) {
        if (previous.stars !== stars)
          fail(409, 'rating_already_submitted', 'You have already rated this ride.');
        return target;
      }
      await c.query(
        'INSERT INTO app.ride_ratings(reservation_id,stars,rated_at) VALUES ($1,$2,$3)',
        [target, stars, now],
      );
      return target;
    }
    if (op === 'createPersonalPause')
      return (await this.insertPersonalPause(c, actor.userId, input)).id;
    if (op === 'resumePersonalPause') {
      await this.period(c, actor.userId);
      const resumeDate = this.personalDate(input.resumeDate);
      const row = (
        await c.query(
          `UPDATE app.personal_pauses SET resume_date=$3 WHERE id=$1 AND user_id=$2
        AND state='planned' AND resume_date>$3 RETURNING id`,
          [target, actor.userId, resumeDate],
        )
      ).rows[0];
      if (!row) fail(409, 'personal_resume_not_allowed', 'Choose an earlier future service day.');
      return row.id;
    }
    if (op === 'createCommuteRequest') {
      const b = await this.period(c, actor.userId);
      if (b.offer_terms)
        fail(
          409,
          'fresh_offer_required',
          'Request a new subscription offer to change a priced journey.',
        );
      if (b.effective_ends_at <= now || String(input.requestedDate) < date(now))
        fail(409, 'coverage_required', 'Choose a date within current service.');
      const selection = await this.selection(
        c,
        String(input.routeId),
        input.legs as unknown as PurchaseLeg[],
      );
      return (
        await c.query(
          'INSERT INTO app.commute_requests(user_id,membership_id,period_id,selection_id,requested_date,pause_consent,note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
          [
            actor.userId,
            b.membership_id,
            b.id,
            selection,
            input.requestedDate,
            input.pauseIfWaitlisted ?? false,
            input.note ?? null,
          ],
        )
      ).rows[0].id;
    }
    if (op === 'createCommuteSlot') {
      const selection = await this.selection(
        c,
        String(input.routeId),
        input.legs as unknown as PurchaseLeg[],
      );
      return (
        await c.query(
          'INSERT INTO app.commute_slots(selection_id,available_from) VALUES ($1,$2) RETURNING id',
          [selection, input.availableFrom],
        )
      ).rows[0].id;
    }
    if (op === 'retireCommuteSlot') {
      const r = (await c.query('SELECT * FROM app.commute_slots WHERE id=$1 FOR UPDATE', [target]))
        .rows[0];
      if (!r) fail(404, 'not_found', 'Slot not found.');
      this.match(r, match);
      if (r.state !== 'available')
        fail(409, 'slot_in_use', 'Only an available slot can be retired.');
      await c.query("UPDATE app.commute_slots SET state='retired' WHERE id=$1", [target]);
      return target;
    }
    if (op === 'createAccountRestriction')
      return (
        await c.query(
          'INSERT INTO app.account_restrictions(user_id,actor_user_id,reason,review_at) VALUES ($1,$2,$3,$4) RETURNING id',
          [target, actor.userId, input.reason, input.reviewAt],
        )
      ).rows[0].id;
    if (op === 'releaseAccountRestriction') {
      const r = (
        await c.query('SELECT * FROM app.account_restrictions WHERE id=$1 FOR UPDATE', [target])
      ).rows[0];
      if (!r) fail(404, 'not_found', 'Restriction not found.');
      this.match(r, match);
      if (r.released_at) fail(409, 'restriction_released', 'Restriction already released.');
      await c.query(
        'UPDATE app.account_restrictions SET released_at=$2,released_by=$3,release_reason=$4 WHERE id=$1',
        [target, now, actor.userId, input.reason],
      );
      return target;
    }
    if (op === 'decideReservation') return this.reserve(c, actor, input);
    if (op === 'allocateReservation') {
      const r = (await c.query('SELECT * FROM app.reservations WHERE id=$1', [target])).rows[0];
      if (!r || r.status !== 'pending' || !r.journey_confirmed)
        fail(
          409,
          'journey_not_waiting',
          'Only confirmed journeys waiting for a bus can be allocated.',
        );
      const trip = (await c.query('SELECT * FROM app.trips WHERE id=$1', [id(input.tripId)]))
        .rows[0];
      if (
        !trip ||
        trip.schedule_id !== r.schedule_id ||
        dayString(trip.service_date) !== dayString(r.service_date)
      )
        fail(
          409,
          'allocation_mismatch',
          'Choose a bus run for the same scheduled journey and service date.',
        );
      return this.reserve(
        c,
        { userId: r.user_id, sessionId: actor.sessionId },
        {
          travelDate: dayString(r.service_date),
          direction: r.direction,
          decision: 'confirm',
          tripId: trip.id,
        },
        'allocation',
      );
    }
    const r = (await c.query('SELECT * FROM app.commute_requests WHERE id=$1 FOR UPDATE', [target]))
      .rows[0];
    if (!r) fail(404, 'not_found', 'Request not found.');
    if (op === 'decideCommuteRequest') this.match(r, match);
    if (!['submitted', 'waitlisted', 'approved'].includes(r.status))
      fail(409, 'request_terminal', 'This request is already closed.');
    const action = op === 'withdrawCommuteRequest' ? 'cancel' : String(input.action);
    if (
      ['approve', 'apply', 'pause'].includes(action) &&
      (await c.query('SELECT app.has_pending_renewal($1) AS blocked', [r.period_id])).rows[0]
        .blocked
    )
      fail(
        409,
        'renewal_dates_locked',
        'Resolve the upcoming renewal before changing the commute.',
      );
    const b = (
      await c.query(
        "SELECT b.*,p.fare_pesewas,to_jsonb(p)->'offer_terms' AS offer_terms FROM app.billing_periods b JOIN app.purchases p ON p.id=b.purchase_id WHERE b.id=$1 FOR UPDATE OF b",
        [r.period_id],
      )
    ).rows[0];
    if (b.state !== 'open') fail(409, 'coverage_required', 'This coverage has ended.');
    const pause = (
      await c.query(
        'SELECT * FROM app.membership_pauses WHERE request_id=$1 AND ended_at IS NULL FOR UPDATE',
        [r.id],
      )
    ).rows[0];
    if (['cancel', 'reject', 'waitlist'].includes(action)) {
      if (pause)
        fail(409, 'resume_required', 'Resume coverage before closing or changing the request.');
      if (r.slot_id)
        await c.query("UPDATE app.commute_slots SET state='available' WHERE id=$1", [r.slot_id]);
      await c.query(
        'UPDATE app.commute_requests SET status=$2,slot_id=NULL,effective_date=NULL,decision_note=$3,decided_by=$4 WHERE id=$1',
        [
          r.id,
          action === 'waitlist' ? 'waitlisted' : action === 'reject' ? 'rejected' : 'cancelled',
          input.note ?? null,
          actor.userId,
        ],
      );
      return r.id;
    }
    if (action === 'pause') {
      if (r.status !== 'waitlisted' || !r.pause_consent || pause || b.effective_ends_at <= now)
        fail(409, 'pause_not_allowed', 'Pause requires consent and current waitlisted coverage.');
      if ((await this.blocks(c, r.user_id, b.id)).length)
        fail(409, 'membership_blocked', 'Resolve existing restrictions first.');
      await this.cancelFuture(c, b.id, null);
      await c.query(
        'INSERT INTO app.membership_pauses(request_id,period_id,user_id,started_at,ends_before) VALUES ($1,$2,$3,$4,$5)',
        [r.id, b.id, r.user_id, now, b.effective_ends_at],
      );
    } else if (action === 'resume') {
      await this.resume(c, r, b, pause, now);
    } else if (action === 'approve') {
      if (r.status === 'approved') fail(409, 'already_approved', 'Request already holds a slot.');
      const slot = (
        await c.query('SELECT * FROM app.commute_slots WHERE id=$1 FOR UPDATE', [id(input.slotId)])
      ).rows[0];
      const effective = String(input.effectiveDate);
      const ends = pause
        ? new Date(pause.ends_before.getTime() + now.getTime() - pause.started_at.getTime())
        : b.effective_ends_at;
      if (
        !slot ||
        slot.state !== 'available' ||
        dayString(slot.available_from) > effective ||
        dayString(r.requested_date) > effective ||
        effective < date(now) ||
        effective >= date(ends)
      )
        fail(409, 'slot_unavailable', 'Select an available slot and valid effective date.');
      const offered = await this.selectionView(c, slot.selection_id),
        requested = await this.selectionView(c, r.selection_id);
      if (
        offered.routeId !== requested.routeId ||
        canonical(offered.legs) !== canonical(requested.legs)
      )
        fail(409, 'slot_mismatch', 'The slot must match both requested legs.');
      await c.query("UPDATE app.commute_slots SET state='held' WHERE id=$1", [slot.id]);
      await c.query(
        "UPDATE app.commute_requests SET status='approved',slot_id=$2,effective_date=$3,decided_by=$4 WHERE id=$1",
        [r.id, slot.id, effective, actor.userId],
      );
    } else if (action === 'apply') {
      if (r.status !== 'approved' || dayString(r.effective_date) > date(now))
        fail(409, 'application_not_due', 'Approved effective date has not arrived.');
      if (b.offer_terms)
        fail(
          409,
          'fresh_offer_required',
          'Changing a priced journey requires a new subscription offer.',
        );
      const fare = await this.options.fareForSelection?.(c, r.selection_id);
      if (!Number.isSafeInteger(fare) || fare !== b.fare_pesewas)
        fail(409, 'fare_review_required', 'Transfer pricing requires review.');
      if (pause) await this.resume(c, r, b, pause, now);
      else if (b.effective_ends_at <= now || (await this.blocks(c, r.user_id, b.id)).length)
        fail(409, 'membership_blocked', 'Current usable coverage is required.');
      await this.cancelFuture(c, b.id, date(now));
      // Never backdate a commute over already-operated service. Approved date is
      // the earliest application date; actual assignment starts on application.
      await c.query(
        "UPDATE app.commute_slots SET state='available' WHERE id IN (SELECT r.slot_id FROM app.commute_requests r JOIN app.commute_assignments a ON a.request_id=r.id WHERE a.period_id=$1 AND a.effective_to IS NULL)",
        [b.id],
      );
      await c.query(
        'UPDATE app.commute_assignments SET effective_to=greatest(effective_from,$2::date) WHERE period_id=$1 AND effective_to IS NULL',
        [b.id, date(now)],
      );
      await c.query(
        'INSERT INTO app.commute_assignments(user_id,membership_id,period_id,selection_id,request_id,effective_from) VALUES ($1,$2,$3,$4,$5,$6)',
        [r.user_id, b.membership_id, b.id, r.selection_id, r.id, date(now)],
      );
      await c.query("UPDATE app.commute_requests SET status='applied' WHERE id=$1", [r.id]);
      await c.query("UPDATE app.commute_slots SET state='assigned' WHERE id=$1", [r.slot_id]);
    } else fail(400, 'invalid_action', 'Unsupported request action.');
    await c.query('UPDATE app.commute_requests SET decision_note=$2,decided_by=$3 WHERE id=$1', [
      r.id,
      input.note,
      actor.userId,
    ]);
    return r.id;
  }
  private async resume(c: PoolClient, r: Row, b: Row, pause: Row | undefined, now: Date) {
    if (!pause) fail(409, 'not_paused', 'Coverage is not paused.');
    if ((await this.blocks(c, r.user_id, b.id)).some((x) => x.kind !== 'paused'))
      fail(409, 'membership_blocked', 'Resolve the independent access block first.');
    const end = new Date(pause.ends_before.getTime() + now.getTime() - pause.started_at.getTime());
    await c.query('UPDATE app.billing_periods SET effective_ends_at=$2 WHERE id=$1', [b.id, end]);
    await c.query(
      "UPDATE app.membership_pauses SET ended_at=$2,ends_after=$3,end_reason='resumed' WHERE id=$1",
      [pause.id, now, end],
    );
  }
  private async reserve(
    c: PoolClient,
    actor: Actor,
    input: Body,
    mode: 'confirmation' | 'ask' | 'default' | 'allocation' = 'confirmation',
  ): Promise<string> {
    const day = String(input.travelDate),
      direction = String(input.direction),
      now = this.now();
    if (day < date(now)) fail(409, 'service_day_past', 'Cannot change a past service day.');
    await this.expireUnallocatedJourneys(c, actor.userId);
    // A Home decline names a specific offered departure. Retain its full leg
    // so the rider can reverse it after a reload. A date-only decline still
    // needs no coverage. For targeted writes lock the period before the trip.
    const decline = input.decision === 'decline';
    const funding =
      decline && !input.tripId
        ? null
        : await this.periodForDeparture(
            c,
            actor.userId,
            day,
            direction,
            input.tripId ? id(input.tripId) : null,
          );
    const old = (
      await c.query(
        "SELECT * FROM app.reservations WHERE user_id=$1 AND service_date=$2 AND direction=$3 AND status<>'operator_cancelled'",
        [actor.userId, day, direction],
      )
    ).rows[0];
    if (old && ['boarded', 'no_show'].includes(old.status))
      fail(409, 'reservation_terminal', 'This service has already settled.');
    if (old?.trip_id && input.tripId) {
      await c.query('SELECT id FROM app.trips WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [
        [old.trip_id, id(input.tripId)],
      ]);
    }
    if (mode === 'allocation' && old?.trip_id) {
      const current = (
        await c.query(
          'SELECT status,journey_confirmed FROM app.reservations WHERE id=$1 FOR UPDATE',
          [old.id],
        )
      ).rows[0];
      if (current?.status !== 'pending' || !current.journey_confirmed)
        fail(
          409,
          'journey_not_waiting',
          'This journey is no longer waiting for allocation. Refresh the manifest.',
        );
    }
    // A delayed Home decline must still refer to the same undecided journey.
    // An intervening confirmation, reassignment or departure cancels the skip.
    if (input.decision === 'decline' && input.tripId) {
      const offered = await this.nextJourney(c, actor.userId, now);
      if (
        !offered ||
        offered.tripId !== id(input.tripId) ||
        offered.travelDate !== day ||
        offered.direction !== direction
      ) {
        fail(409, 'departure_unavailable', departureChanged);
      }
    }
    // Without an explicit choice the rider is answering the original prompt.
    // Never reinterpret that tap as consent to travel at a different time.
    const chooseRun =
      mode === 'confirmation' &&
      ((old?.status === 'unseated' && (!decline || !!input.tripId)) ||
        (!!input.tripId && old?.status === 'pending' && !old.journey_confirmed));
    if (
      old?.trip_id &&
      !chooseRun &&
      mode !== 'allocation' &&
      !(old.status === 'pending' && old.journey_confirmed)
    ) {
      const trip = (await c.query('SELECT * FROM app.trips WHERE id=$1 FOR UPDATE', [old.trip_id]))
        .rows[0];
      if (trip.status !== 'scheduled' || trip.scheduled_at <= now)
        fail(409, 'service_started', departureChanged);
    }
    if (decline && !input.tripId) {
      if (old) {
        await c.query(
          "UPDATE app.reservations SET status='declined',source='confirmation',journey_confirmed=false WHERE id=$1",
          [old.id],
        );
        return old.id;
      }
      return (
        await c.query(
          "INSERT INTO app.reservations(user_id,service_date,direction,status,source) VALUES ($1,$2,$3,'declined','confirmation') RETURNING id",
          [actor.userId, day, direction],
        )
      ).rows[0].id;
    }
    const b = funding!;
    if (b.offer_terms) {
      const terms = b.offer_terms as import('./offer-terms.js').OfferTerms;
      const offeredLeg = terms.legs.find((l) => l.direction === direction);
      if (!offeredLeg?.travelDays.includes(new Date(`${day}T00:00:00Z`).getUTCDay() || 7))
        fail(409, 'travel_day_not_covered', 'This weekday is not included in your offer.');
      const balance = (
        await c.query('SELECT * FROM app.offer_ride_balances($1) WHERE direction=$2', [
          b.id,
          direction,
        ])
      ).rows[0];
      const alreadyHeld =
        old?.period_id === b.id &&
        (old?.status === 'reserved' || (old?.status === 'pending' && old?.journey_confirmed))
          ? 1
          : 0;
      if (!balance || balance.granted - balance.charged - balance.held + alreadyHeld <= 0)
        fail(409, 'journey_rides_exhausted', 'No rides remain for this direction.');
    }
    if ((await this.blocks(c, actor.userId, b.id)).length)
      fail(409, 'membership_blocked', 'Resolve the current access block first.');
    const leg = (
      await c.query(
        `SELECT a.id AS assignment_id,a.selection_id,l.* FROM app.commute_assignments a JOIN app.commute_selection_legs l ON l.selection_id=a.selection_id WHERE a.period_id=$1 AND a.effective_from<=$2 AND (a.effective_to IS NULL OR $2<a.effective_to) AND l.direction=$3`,
        [b.id, day, direction],
      )
    ).rows[0];
    if (!leg) fail(409, 'commute_unavailable', 'No effective commute for this date.');
    const trips = (
      await c.query(
        `SELECT t.* FROM app.trips t WHERE t.schedule_id=$1 AND t.service_date=$2
           AND ($3::uuid IS NULL OR t.id=$3) AND t.status='scheduled'
           AND t.scheduled_at>$4 AND t.scheduled_at>=$5 AND t.scheduled_at<$6
           ORDER BY ${departureOrder} LIMIT 1 FOR UPDATE OF t`,
        [
          leg.schedule_id,
          day,
          input.tripId
            ? id(input.tripId)
            : chooseRun || (old?.status === 'pending' && old?.journey_confirmed)
              ? null
              : (old?.trip_id ?? null),
          now,
          b.starts_at,
          b.effective_ends_at,
        ],
      )
    ).rows;
    const t = trips[0];
    if (!t) fail(409, 'departure_unavailable', departureChanged);
    const rides = Number(
      (
        await c.query(
          'SELECT coalesce(sum(delta_rides),0) AS n FROM app.ride_entries WHERE period_id=$1',
          [b.id],
        )
      ).rows[0].n,
    );
    const held = Number(
      (
        await c.query(
          "SELECT count(*) AS n FROM app.reservations WHERE period_id=$1 AND (status='reserved' OR (status='pending' AND journey_confirmed)) AND id<>$2",
          [b.id, old?.id ?? randomUUID()],
        )
      ).rows[0].n,
    );
    if (rides <= held && mode !== 'ask')
      fail(409, 'rides_unavailable', 'No unreserved rides remain.');
    const values = [
      actor.userId,
      day,
      direction,
      b.id,
      leg.assignment_id,
      leg.selection_id,
      t.id,
      leg.schedule_id,
      leg.pattern_version_id,
      leg.pickup_occurrence_id,
      leg.dropoff_occurrence_id,
      decline ? 'declined' : mode === 'ask' ? 'pending' : 'reserved',
      mode === 'ask'
        ? 'default'
        : mode === 'allocation'
          ? (old?.source ?? 'confirmation')
          : mode === 'confirmation'
            ? 'confirmation'
            : 'default',
      mode !== 'ask' && !decline,
    ];
    const write = async () => {
      if (old) {
        await c.query(
          "UPDATE app.reservations SET period_id=$4,assignment_id=$5,selection_id=$6,trip_id=$7,schedule_id=$8,pattern_version_id=$9,pickup_occurrence_id=$10,dropoff_occurrence_id=$11,status=$12,source=$13,journey_confirmed=$14 WHERE user_id=$1 AND service_date=$2 AND direction=$3 AND status<>'operator_cancelled'",
          values,
        );
        return old.id;
      }
      return (
        await c.query(
          'INSERT INTO app.reservations(user_id,service_date,direction,period_id,assignment_id,selection_id,trip_id,schedule_id,pattern_version_id,pickup_occurrence_id,dropoff_occurrence_id,status,source,journey_confirmed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id',
          values,
        )
      ).rows[0].id;
    };
    if (decline || mode !== 'confirmation') return write();
    // A full or unassigned bus defers seat allocation, never the rider's confirmation.
    await c.query('SAVEPOINT journey_seat');
    try {
      const rid = await write();
      await c.query('RELEASE SAVEPOINT journey_seat');
      return rid;
    } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT journey_seat');
      if (
        (e as { code?: string; message?: string }).code !== '23514' ||
        (e as Error).message !== 'reservation_capacity'
      )
        throw e;
      values[11] = 'pending';
      const rid = await write();
      await c.query('RELEASE SAVEPOINT journey_seat');
      return rid;
    }
  }
  /**
   * Riders the evening ask should reach for one service day and direction:
   * open coverage on that day's scheduled trip, a travel day in their offer,
   * no reservation yet, and nothing pausing or blocking them. One query for
   * the 21:00 batch and for a rider who pays after it ran.
   */
  private async askCandidates(
    c: PoolClient,
    day: string,
    direction: string,
    routeId: string | null,
    limit: number,
    now: Date,
    userId: string | null = null,
  ): Promise<{ id: string }[]> {
    return (
      await c.query(
        `SELECT DISTINCT b.user_id AS id FROM app.billing_periods b JOIN app.memberships m ON m.id=b.membership_id AND m.lifecycle='open'
        JOIN app.purchases purchase ON purchase.id=b.purchase_id
        JOIN app.users u ON u.id=b.user_id AND u.deleted_at IS NULL
        JOIN app.commute_assignments a ON a.period_id=b.id AND a.effective_from<=$1 AND (a.effective_to IS NULL OR $1<a.effective_to)
        JOIN app.commute_selection_legs l ON l.selection_id=a.selection_id AND l.direction=$2
        JOIN app.commute_selections s ON s.id=l.selection_id
        JOIN app.trips t ON t.schedule_id=l.schedule_id AND t.service_date=$1 AND t.status='scheduled' AND t.scheduled_at>$4
        WHERE b.state='open' AND b.starts_at<=t.scheduled_at AND t.scheduled_at<b.effective_ends_at
        AND (purchase.offer_terms IS NULL OR EXISTS(
          SELECT 1 FROM jsonb_array_elements(purchase.offer_terms->'legs') ol
          WHERE ol->>'direction'=$2 AND (ol->'travelDays') @> to_jsonb(ARRAY[extract(isodow FROM $1::date)::integer])))
        AND ($3::uuid IS NULL OR s.route_id=$3)
        AND NOT EXISTS(SELECT 1 FROM app.reservations r WHERE r.user_id=b.user_id AND r.service_date=$1 AND r.direction=$2)
        AND NOT EXISTS(SELECT 1 FROM app.membership_pauses p WHERE p.period_id=b.id AND p.ended_at IS NULL)
        AND NOT app.personal_pause_blocks(b.id,$1::date::timestamp AT TIME ZONE 'Africa/Accra')
        AND NOT EXISTS(SELECT 1 FROM app.payment_access_blocks p WHERE p.period_id=b.id AND p.released_at IS NULL)
        AND NOT EXISTS(SELECT 1 FROM app.account_restrictions r WHERE r.user_id=b.user_id AND r.released_at IS NULL)
        AND ($6::uuid IS NULL OR b.user_id=$6)
        ORDER BY b.user_id LIMIT $5`,
        [day, direction, routeId, now, limit, userId],
      )
    ).rows;
  }

  /**
   * A rider who pays after the 21:00 ask for tomorrow would otherwise get no
   * seat: the batch has passed them by and the midnight defaults only confirm
   * reservations the ask created. So fulfilment asks them itself, with the
   * batch's own eligibility. Before 21:00 the batch will reach them instead.
   *
   * Runs inside fulfilment, so it never throws: a full bus or any other
   * refusal leaves the rider to book in the app, and the payment stands.
   */
  private async askIfLate(c: PoolClient, userId: string, now: Date) {
    if (now.getUTCHours() < ASK_HOUR) return; // Africa/Accra is UTC.
    const day = date(new Date(now.getTime() + 86400000));
    for (const direction of ['outbound', 'return']) {
      const eligible = await this.askCandidates(c, day, direction, null, 1, now, userId);
      if (!eligible.length) continue;
      await c.query('SAVEPOINT late_ask');
      try {
        const reservation = await this.reserve(
          c,
          { userId, sessionId: '' },
          { travelDate: day, direction, decision: 'confirm' },
          'ask',
        );
        // The rider's own purchase asked; there is no operator behind it.
        await c.query(
          'INSERT INTO app.reservation_prompts(reservation_id,requested_by) VALUES ($1,$2)',
          [reservation, userId],
        );
        await c.query('RELEASE SAVEPOINT late_ask');
      } catch {
        await c.query('ROLLBACK TO SAVEPOINT late_ask');
      }
    }
  }

  async maintenance(
    actor: Actor,
    op: 'runAskDispatch' | 'runReservationDefaults',
    input: { travelDate: string; direction: string; limit?: number; routeId?: string },
  ): Promise<Outcome> {
    const limit = input.limit ?? 100,
      day = input.travelDate;
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !/^\d{4}-\d\d-\d\d$/.test(day) ||
      day < date(this.now()) ||
      !['outbound', 'return'].includes(input.direction)
    )
      fail(400, 'invalid_request', 'Invalid service-day batch.');
    const candidates = await this.tx(async (c) => {
      await this.authorize(c, actor, op);
      if (op === 'runReservationDefaults')
        return (
          await c.query(
            `SELECT r.user_id AS id FROM app.reservations r JOIN app.commute_selections s ON s.id=r.selection_id
        WHERE r.service_date=$1 AND r.direction=$2 AND r.status='pending' AND NOT r.journey_confirmed AND ($3::uuid IS NULL OR s.route_id=$3) ORDER BY r.created_at,r.id LIMIT $4`,
            [day, input.direction, input.routeId ?? null, limit],
          )
        ).rows;
      return this.askCandidates(c, day, input.direction, input.routeId ?? null, limit, this.now());
    });
    const result = {
      considered: candidates.length,
      succeeded: 0,
      blocked: 0,
      failed: 0,
      failures: [] as { resourceId: string; reason: string }[],
    };
    for (const rider of candidates) {
      try {
        const changed = await this.tx(async (c) => {
          await this.lockUser(c, rider.id);
          await this.authorize(c, actor, op);
          const current = (
            await c.query(
              'SELECT * FROM app.reservations WHERE user_id=$1 AND service_date=$2 AND direction=$3 ORDER BY created_at DESC LIMIT 1',
              [rider.id, day, input.direction],
            )
          ).rows[0];
          if (op === 'runAskDispatch' && current) return false;
          if (
            op === 'runReservationDefaults' &&
            (current?.status !== 'pending' || current.journey_confirmed)
          )
            return false;
          await c.query('SAVEPOINT booking');
          try {
            const reservation = await this.reserve(
              c,
              { userId: rider.id, sessionId: '' },
              { travelDate: day, direction: input.direction, decision: 'confirm' },
              op === 'runAskDispatch' ? 'ask' : 'default',
            );
            if (op === 'runAskDispatch')
              await c.query(
                'INSERT INTO app.reservation_prompts(reservation_id,requested_by) VALUES ($1,$2)',
                [reservation, actor.userId],
              );
            return true;
          } catch (e) {
            await c.query('ROLLBACK TO SAVEPOINT booking');
            if (op === 'runReservationDefaults' && current) {
              const capacity =
                (e as { message?: string }).message === 'reservation_capacity' ||
                (e instanceof TransportError && e.code === 'rides_unavailable');
              const blocked =
                e instanceof TransportError &&
                [
                  'membership_blocked',
                  'coverage_required',
                  'commute_unavailable',
                  'departure_unavailable',
                  'service_started',
                ].includes(e.code);
              if (capacity || blocked) {
                await c.query('UPDATE app.reservations SET status=$2 WHERE id=$1', [
                  current.id,
                  capacity ? 'unseated' : 'operator_cancelled',
                ]);
                return false;
              }
            }
            throw e;
          }
        });
        if (changed) result.succeeded++;
        else result.blocked++;
      } catch (e) {
        result.failed++;
        result.failures.push({
          resourceId: rider.id,
          reason:
            e instanceof TransportError && [401, 403, 404, 409].includes(e.status)
              ? e.code
              : 'unexpected_error',
        });
      }
    }
    return { status: 200, body: { data: result }, headers: {} };
  }
  async read(
    actor: Actor,
    op: MembershipOperation,
    query: Record<string, string | undefined> = {},
    target?: string,
  ): Promise<Outcome> {
    return this.tx(async (c) => {
      if (!ops(op)) await this.lockUser(c, actor.userId);
      await this.authorize(c, actor, op);
      if (!ops(op)) await this.expireUnallocatedJourneys(c, actor.userId);
      if (op === 'getPersonalPause') {
        await c.query('SELECT app.settle_personal_pauses($1)', [actor.userId]);
        const row = (
          await c.query(
            'SELECT id FROM app.personal_pauses WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',
            [actor.userId],
          )
        ).rows[0];
        return {
          status: 200,
          headers: {},
          body: { data: row ? await this.personalPauseView(c, row.id) : null },
        } as Outcome;
      }
      if (op === 'getMembership')
        return {
          status: 200,
          body: { data: await this.membership(c, actor.userId) },
          headers: {},
        } as Outcome;
      if (op === 'getReservation') {
        // Read through the owned reservation, not the public trip catalogue:
        // history must remain visible after a route is archived, while a
        // pending or declined decision legitimately has no trip or stops.
        const row = (
          await c.query(
            `SELECT r.*,t.id AS detail_trip_id,t.scheduled_at AS trip_scheduled_at,
              t.status AS trip_status,t.completed_at AS trip_completed_at,
              v.label AS vehicle_label,v.plate AS vehicle_plate,
              debit.id AS debit_id,debit.delta_rides AS rides_debited,receipt_purchase.plan AS receipt_plan,
              CASE WHEN debit.id IS NOT NULL AND r.status='boarded' AND t.status='completed' THEN
                (SELECT coalesce(sum(e.delta_rides),0)::integer FROM app.ride_entries e
                  WHERE e.user_id=r.user_id AND e.period_id=r.period_id
                  AND (e.created_at,e.id)<=(debit.created_at,debit.id))
                ELSE NULL END AS rides_after_debit,
              rating.stars AS rating_stars,rating.rated_at,
              rt.id AS route_id,rt.name AS route_name,
              pickup.name AS pickup_name,pickup.latitude AS pickup_latitude,
              pickup.longitude AS pickup_longitude,pickup.ordinal AS pickup_ordinal,
              dropoff.name AS dropoff_name,dropoff.latitude AS dropoff_latitude,
              dropoff.longitude AS dropoff_longitude,dropoff.ordinal AS dropoff_ordinal
            FROM app.reservations r
            LEFT JOIN app.trips t ON t.id=r.trip_id
            LEFT JOIN app.ride_ratings rating ON rating.reservation_id=r.id
            LEFT JOIN app.ride_entries debit ON debit.reservation_id=r.id AND debit.user_id=r.user_id
            LEFT JOIN app.billing_periods receipt_period ON receipt_period.id=r.period_id AND receipt_period.user_id=r.user_id
            LEFT JOIN app.purchases receipt_purchase ON receipt_purchase.id=receipt_period.purchase_id AND receipt_purchase.user_id=r.user_id
            LEFT JOIN app.vehicles v ON v.id=t.vehicle_id
            LEFT JOIN app.route_pattern_versions pv ON pv.id=r.pattern_version_id
            LEFT JOIN app.route_patterns p ON p.id=pv.pattern_id
            LEFT JOIN app.routes rt ON rt.id=p.route_id
            LEFT JOIN app.route_pattern_stops pickup
              ON pickup.id=r.pickup_occurrence_id AND pickup.pattern_version_id=r.pattern_version_id
            LEFT JOIN app.route_pattern_stops dropoff
              ON dropoff.id=r.dropoff_occurrence_id AND dropoff.pattern_version_id=r.pattern_version_id
            WHERE r.id=$1 AND r.user_id=$2`,
            [id(target), actor.userId],
          )
        ).rows[0];
        if (!row) fail(404, 'not_found', 'Reservation not found.');
        const stop = (kind: 'pickup' | 'dropoff') =>
          row[`${kind}_name`] === null
            ? null
            : {
                occurrenceId: row[`${kind}_occurrence_id`],
                name: row[`${kind}_name`],
                location: {
                  latitude: row[`${kind}_latitude`],
                  longitude: row[`${kind}_longitude`],
                },
                ordinal: row[`${kind}_ordinal`],
              };
        return {
          status: 200,
          headers: {},
          body: {
            data: {
              reservation: this.reservationView(row),
              receipt:
                row.status === 'boarded' && row.trip_status === 'completed' && row.debit_id !== null
                  ? {
                      reference: row.debit_id,
                      plan: row.receipt_plan,
                      rideDeductedAt: iso(row.settled_at),
                      tripCompletedAt: iso(row.trip_completed_at),
                      ridesUsed: -row.rides_debited,
                      ridesRemainingAfter: row.rides_after_debit,
                    }
                  : null,
              rating:
                row.rating_stars === null
                  ? null
                  : { stars: row.rating_stars, ratedAt: iso(row.rated_at) },
              route: row.route_id === null ? null : { id: row.route_id, name: row.route_name },
              trip:
                row.detail_trip_id === null
                  ? null
                  : {
                      id: row.detail_trip_id,
                      scheduledAt: iso(row.trip_scheduled_at),
                      status: row.trip_status,
                      vehicleLabel:
                        row.status === 'pending' && row.journey_confirmed
                          ? null
                          : row.vehicle_label,
                      vehiclePlate:
                        row.status === 'pending' && row.journey_confirmed
                          ? null
                          : row.vehicle_plate,
                    },
              pickupStop: stop('pickup'),
              dropoffStop: stop('dropoff'),
            },
          },
        } as Outcome;
      }
      const limit = Number(query.limit ?? 50);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200)
        fail(400, 'invalid_query', 'Invalid page limit.');
      const table =
        op === 'listCommuteSlots'
          ? 'commute_slots'
          : op === 'listReservations'
            ? 'reservations'
            : op === 'listCommuteEvents'
              ? 'membership_events'
              : 'commute_requests';
      const filters: Record<string, string> = {};
      if (
        ['listCommuteRequests', 'listOpsCommuteRequests'].includes(op) &&
        query.status !== undefined
      ) {
        if (
          !['submitted', 'waitlisted', 'approved', 'applied', 'rejected', 'cancelled'].includes(
            query.status,
          )
        )
          fail(400, 'invalid_query', 'Unknown commute request status.');
        filters.status = query.status;
      }
      if (op === 'listCommuteSlots' && query.routeId !== undefined) {
        if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(query.routeId))
          fail(400, 'invalid_query', 'Supply a valid route identifier.');
        filters.routeId = query.routeId.toLowerCase();
      }
      if (op === 'listReservations') {
        if ((query.fromDate === undefined) !== (query.toDate === undefined))
          fail(400, 'invalid_query', 'Supply both reservation dates.');
        const today = date(this.now());
        filters.fromDate = query.fromDate ?? date(new Date(Date.parse(today) - 6 * 86400000));
        filters.toDate = query.toDate ?? today;
        const validDate = (value: string) =>
          /^\d{4}-\d{2}-\d{2}$/.test(value) &&
          Number.isFinite(Date.parse(value)) &&
          date(new Date(value)) === value;
        if (
          !validDate(filters.fromDate) ||
          !validDate(filters.toDate) ||
          filters.fromDate > filters.toDate ||
          Date.parse(filters.toDate) - Date.parse(filters.fromDate) >= 31 * 86400000
        )
          fail(400, 'invalid_query', 'Supply an ordered range of at most 31 calendar days.');
      }
      const clock = table === 'membership_events' ? 'occurred_at' : 'created_at';
      const context = canonical([
        actor.userId,
        op,
        target ? id(target) : null,
        `${clock},id`,
        filters,
      ]);
      const cursor = query.cursor ? this.cursors.decode(query.cursor, context, this.now()) : null;
      let where = 'true';
      const args: unknown[] = [];
      if (op === 'listCommuteEvents') {
        const request = (
          await c.query(
            'SELECT r.id FROM app.commute_requests r JOIN app.users u ON u.id=r.user_id AND u.deleted_at IS NULL WHERE r.id=$1',
            [id(target)],
          )
        ).rows[0];
        if (!request) fail(404, 'not_found', 'Request not found.');
        args.push(request.id);
        where = 'x.resource_id=$1';
      } else if (!ops(op)) {
        args.push(actor.userId);
        where = 'x.user_id=$1';
      } else if (op === 'listOpsCommuteRequests')
        where = 'EXISTS(SELECT 1 FROM app.users u WHERE u.id=x.user_id AND u.deleted_at IS NULL)';
      if (filters.status !== undefined) {
        args.push(filters.status);
        where += ` AND x.status=$${args.length}`;
      }
      if (filters.routeId !== undefined) {
        args.push(filters.routeId);
        where += ` AND EXISTS(SELECT 1 FROM app.commute_selections s WHERE s.id=x.selection_id AND s.route_id=$${args.length}::uuid)`;
      }
      if (filters.fromDate !== undefined) {
        args.push(filters.fromDate, filters.toDate);
        where += ` AND x.service_date BETWEEN $${args.length - 1}::date AND $${args.length}::date`;
      }
      if (cursor) {
        args.push(cursor.time, cursor.id);
        where += ` AND (x.${clock},x.id)<($${args.length - 1}::timestamptz,$${args.length}::uuid)`;
      }
      args.push(limit + 1);
      const rows = (
        await c.query(
          `SELECT x.*,${table === 'reservations' ? 't.status AS trip_status,t.scheduled_at AS trip_scheduled_at,' : ''}to_char(x.${clock} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time FROM app.${table} x ${table === 'reservations' ? 'LEFT JOIN app.trips t ON t.id=x.trip_id' : ''} WHERE ${where} ORDER BY x.${clock} DESC,x.id DESC LIMIT $${args.length}`,
          args,
        )
      ).rows;
      const page = rows.slice(0, limit);
      const data =
        table === 'commute_slots'
          ? await this.slotViews(c, page)
          : table === 'commute_requests'
            ? await this.requestViews(c, page, ops(op))
            : page.map((r) =>
                table === 'reservations'
                  ? this.reservationView(r)
                  : { id: r.id, action: r.action, note: r.reason, occurredAt: iso(r.occurred_at) },
              );
      const last = rows[limit - 1];
      return {
        status: 200,
        body: {
          data,
          page: {
            nextCursor:
              rows.length > limit
                ? this.cursors.encode(last.cursor_time, last.id, context, this.now())
                : null,
          },
        },
        headers: {},
      } as Outcome;
    });
  }
  private personalDate(value: unknown): string {
    if (
      typeof value !== 'string' ||
      !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      fail(400, 'invalid_request', 'Supply a real calendar date.');
    return value;
  }
  private async personalPauseView(c: PoolClient, pauseId: string): Promise<Body> {
    const p = (
      await c.query(
        `SELECT *,to_char(start_date,'YYYY-MM-DD') AS start_day,to_char(resume_date,'YYYY-MM-DD') AS resume_day,
      CASE WHEN state='terminated' THEN 'terminated' WHEN resume_date<=(app.personal_pause_now() AT TIME ZONE 'Africa/Accra')::date THEN 'resumed'
      WHEN start_date<=(app.personal_pause_now() AT TIME ZONE 'Africa/Accra')::date THEN 'paused' ELSE 'scheduled' END AS phase,
      ends_before+make_interval(days=>resume_date-start_date) AS expected_end FROM app.personal_pauses WHERE id=$1`,
        [pauseId],
      )
    ).rows[0];
    return {
      id: p.id,
      startDate: p.start_day,
      resumeDate: p.resume_day,
      status: p.phase,
      projectedEndsAt: p.state === 'terminated' ? null : iso(p.expected_end),
      extensionApplied: p.state === 'completed',
    };
  }
  private async insertPersonalPause(c: PoolClient, userId: string, input: Body) {
    const start = this.personalDate(input.startDate),
      resume = this.personalDate(input.resumeDate);
    const b = await this.period(c, userId);
    if ((await c.query('SELECT app.has_pending_renewal($1) AS blocked', [b.id])).rows[0].blocked)
      fail(
        409,
        'renewal_dates_locked',
        'Resolve the upcoming renewal before changing coverage dates.',
      );
    if ((await c.query('SELECT 1 FROM app.personal_pauses WHERE period_id=$1', [b.id])).rowCount)
      fail(409, 'personal_pause_used', 'This paid period already has a personal pause.');
    const cancelled = (
      await c.query(
        `SELECT id FROM app.reservations WHERE period_id=$1 AND service_date>=$2 AND service_date<$3
      AND status IN ('pending','reserved','unseated') ORDER BY service_date,direction`,
        [b.id, start, resume],
      )
    ).rows.map((r) => r.id);
    const row = (
      await c.query(
        `INSERT INTO app.personal_pauses(period_id,user_id,start_date,original_resume_date,resume_date,ends_before)
      VALUES ($1,$2,$3,$4,$4,$5) RETURNING id`,
        [b.id, userId, start, resume, b.effective_ends_at],
      )
    ).rows[0];
    return { id: row.id as string, cancelled };
  }
  async previewPersonalPause(actor: Actor, input: Body): Promise<Outcome> {
    return this.tx(async (c) => {
      await this.lockUser(c, actor.userId);
      await this.authorize(c, actor, 'previewPersonalPause');
      // Validate through the exact database rules without keeping a pause,
      // cancellation, version increment or command. No provider calls occur.
      await c.query('SAVEPOINT preview');
      const created = await this.insertPersonalPause(c, actor.userId, input);
      const view = await this.personalPauseView(c, created.id);
      await c.query('ROLLBACK TO SAVEPOINT preview');
      return {
        status: 200,
        headers: {},
        body: {
          data: {
            startDate: view.startDate!,
            resumeDate: view.resumeDate!,
            projectedEndsAt: view.projectedEndsAt!,
            cancelledReservationIds: created.cancelled,
          },
        },
      };
    });
  }
  async resumeDuePersonalPauses(actor: Actor, limit = 100): Promise<Outcome> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      fail(400, 'invalid_request', 'Invalid batch limit.');
    const rows = await this.tx(async (c) => {
      await this.authorize(c, actor, 'runPersonalPauseResumes');
      return (
        await c.query(
          `SELECT id,user_id FROM app.personal_pauses WHERE state='planned'
        AND resume_date<=(app.personal_pause_now() AT TIME ZONE 'Africa/Accra')::date ORDER BY resume_date,id LIMIT $1`,
          [limit],
        )
      ).rows;
    });
    const result = {
      considered: rows.length,
      succeeded: 0,
      blocked: 0,
      failed: 0,
      failures: [] as { resourceId: string; reason: string }[],
    };
    for (const row of rows)
      try {
        const n = await this.tx(async (c) => {
          await this.lockUser(c, row.user_id);
          await this.authorize(c, actor, 'runPersonalPauseResumes');
          return Number(
            (await c.query('SELECT app.settle_personal_pauses($1) n', [row.user_id])).rows[0].n,
          );
        });
        if (n) result.succeeded++;
        else result.blocked++;
      } catch {
        result.failed++;
        result.failures.push({ resourceId: row.id, reason: 'personal_resume_failed' });
      }
    return { status: 200, headers: {}, body: { data: result } };
  }
  // Only suggest undecided journeys. Home merges these with existing decisions
  // by departure time. reserve() rechecks eligibility under the usual locks.
  private async nextJourney(c: PoolClient, userId: string, now: Date) {
    const row = (
      await c.query(
        `SELECT t.id,t.service_date,t.scheduled_at,l.direction
       FROM app.billing_periods b
       JOIN app.purchases purchase ON purchase.id=b.purchase_id
       JOIN app.commute_assignments a ON a.period_id=b.id
       JOIN app.commute_selection_legs l ON l.selection_id=a.selection_id
       JOIN app.trips t ON t.schedule_id=l.schedule_id
         AND t.service_date>=a.effective_from AND (a.effective_to IS NULL OR t.service_date<a.effective_to)
       WHERE b.user_id=$1 AND b.state='open' AND t.status='scheduled'
         AND t.service_date>=$2 AND t.scheduled_at>$3
         AND t.scheduled_at>=b.starts_at AND t.scheduled_at<b.effective_ends_at
         AND NOT EXISTS(SELECT 1 FROM app.reservations r LEFT JOIN app.trips prior ON prior.id=r.trip_id
           WHERE r.user_id=b.user_id AND r.service_date=t.service_date AND r.direction=l.direction
           AND r.status NOT IN ('operator_cancelled','unseated')
           AND NOT (r.status='pending' AND NOT r.journey_confirmed AND prior.scheduled_at<=$3))
         AND NOT EXISTS(SELECT 1 FROM app.membership_pauses p WHERE p.period_id=b.id AND p.ended_at IS NULL)
         AND NOT app.personal_pause_blocks(b.id,app.personal_pause_now())
         AND NOT app.personal_pause_blocks(b.id,t.service_date::timestamp AT TIME ZONE 'Africa/Accra')
         AND NOT EXISTS(SELECT 1 FROM app.payment_access_blocks p WHERE p.period_id=b.id AND p.released_at IS NULL)
         AND NOT EXISTS(SELECT 1 FROM app.account_restrictions r WHERE r.user_id=b.user_id AND r.released_at IS NULL)
         AND (SELECT sum(delta_rides) FROM app.ride_entries WHERE period_id=b.id) >
           (SELECT count(*) FROM app.reservations r WHERE r.period_id=b.id AND
             (r.status='reserved' OR (r.status='pending' AND r.journey_confirmed)))
         AND (purchase.offer_terms IS NULL OR (
           EXISTS(SELECT 1 FROM jsonb_array_elements(purchase.offer_terms->'legs') ol
             WHERE ol->>'direction'=l.direction AND (ol->'travelDays') @> to_jsonb(ARRAY[extract(isodow FROM t.service_date)::integer]))
           AND EXISTS(SELECT 1 FROM app.offer_ride_balances(b.id) bal
             WHERE bal.direction=l.direction AND bal.granted>bal.charged+bal.held)))
       ORDER BY ${departureOrder} LIMIT 1`,
        [userId, date(now), now],
      )
    ).rows[0];
    return row
      ? {
          tripId: row.id,
          travelDate: dayString(row.service_date),
          direction: row.direction,
          scheduledAt: iso(row.scheduled_at),
        }
      : null;
  }
  private async membership(c: PoolClient, userId: string) {
    await c.query('SELECT app.settle_personal_pauses($1)', [userId]);
    const m = (await c.query('SELECT * FROM app.memberships WHERE user_id=$1', [userId])).rows[0];
    const now = this.now();
    const periods = (
      await c.query(
        "SELECT * FROM app.billing_periods WHERE user_id=$1 AND state='open' ORDER BY starts_at",
        [userId],
      )
    ).rows;
    const b = periods.filter((p) => p.starts_at <= now).at(-1);
    const upcoming = periods.find((p) => p.starts_at > now);
    const blocks = await this.blocks(c, userId, b?.id ?? null),
      paused = blocks.some((x) => x.kind === 'paused');
    const current = b && b.starts_at <= now && (b.effective_ends_at > now || paused) ? b : null;
    const a = current
      ? (
          await c.query(
            'SELECT * FROM app.commute_assignments WHERE period_id=$1 AND effective_from<=$2 AND (effective_to IS NULL OR $2<effective_to)',
            [b.id, date(now)],
          )
        ).rows[0]
      : null;
    const r = (
      await c.query(
        `SELECT coalesce((SELECT sum(delta_rides) FROM app.ride_entries WHERE period_id=$2),0)::text AS rides,
      coalesce((SELECT sum(delta_pesewas) FROM app.credit_entries WHERE user_id=$1),0)::text AS credit,
      coalesce((SELECT sum(amount_pesewas) FROM app.credit_holds WHERE user_id=$1 AND state='held'),0)::text AS held`,
        [userId, current?.id ?? null],
      )
    ).rows[0];
    const credit = Number(r.credit),
      held = Number(r.held),
      rides = Number(r.rides);
    if (![credit, held, rides].every(Number.isSafeInteger) || credit < held || rides < 0)
      fail(409, 'balance_requires_review', 'Balances require reconciliation.');
    const ended = (
      await c.query(
        'SELECT max(effective_ends_at) AS ended FROM app.billing_periods WHERE user_id=$1 AND effective_ends_at<=$2',
        [userId, now],
      )
    ).rows[0].ended;
    const money = (n: number) => ({ amountMinor: n, currency: 'GHS' });
    // A period renews automatically while its card renewal is still pending.
    const renewing = new Set(
      (
        await c.query(
          `SELECT period_id FROM app.auto_renewals WHERE user_id=$1
           AND state IN ('scheduled','reminded','charging','failed')`,
          [userId],
        )
      ).rows.map((row) => row.period_id as string),
    );
    const mode = (periodId: string) => (renewing.has(periodId) ? 'automatic' : 'manual');
    return {
      membership: m ? { id: m.id, lifecycle: m.lifecycle } : null,
      nextJourney:
        m?.lifecycle === 'open' && (current || upcoming)
          ? await this.nextJourney(c, userId, now)
          : null,
      upcomingCoverage: upcoming
        ? {
            id: upcoming.id,
            startsAt: iso(upcoming.starts_at),
            endsAt: iso(upcoming.effective_ends_at),
            state: upcoming.state,
            paused: false,
            renewalMode: mode(upcoming.id),
          }
        : null,
      coverage: current
        ? {
            id: b.id,
            startsAt: iso(b.starts_at),
            endsAt: paused ? null : iso(b.effective_ends_at),
            state: b.state,
            paused,
            renewalMode: mode(b.id),
          }
        : null,
      lastCoverageEndedAt: ended ? iso(ended) : null,
      access: { canReserve: !!current && !!a && blocks.length === 0 && rides > 0, blocks },
      commute: a
        ? {
            id: a.id,
            ...(await this.selectionView(c, a.selection_id, true)),
            effectiveFrom: dayString(a.effective_from),
            effectiveTo: a.effective_to ? dayString(a.effective_to) : null,
          }
        : null,
      entitlements: {
        remainingRides: rides,
        credit: money(credit),
        heldCredit: money(held),
        availableCredit: money(credit - held),
      },
    };
  }
}
