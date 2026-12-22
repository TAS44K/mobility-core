import { beginTransaction } from '../db/transaction.js';
import type { SessionAuthorizer } from '../auth/ops-permissions.js';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Actor } from '../transport/service.js';
import { canonical } from '../transport/service.js';
import { fail, mapDatabaseError } from '../transport/errors.js';
import { appliedCredit, billingEnd, isAvailablePlan, priceTerms, whole } from './terms.js';
import type { Plan, PricedTerms } from './terms.js';
import type { OfferTerms } from '../membership/offer-terms.js';
import { expireUnpaidOffers } from './offer-expiry.js';

export interface PurchaseLeg {
  direction: 'outbound' | 'return';
  scheduleId: string;
  patternVersionId: string;
  pickupOccurrenceId: string;
  dropoffOccurrenceId: string;
}
export interface CheckoutInput {
  plan: Plan;
  routeId: string;
  legs: PurchaseLeg[];
  useCredit: boolean;
}
/**
 * A reusable card Paystack returned with a verified payment. The code and the
 * email it is bound to are secrets; the rest identifies the card to the rider.
 */
export interface CardAuthorization {
  code: string;
  email: string;
  signature: string;
  last4: string;
  brand: string;
  expMonth: number;
  expYear: number;
  bank: string | null;
}
export interface Settlement {
  reference: string;
  environment: 'test' | 'live';
  amountPesewas: number;
  currency: string;
  transactionId: string;
  paidAt: Date;
  channel: string | null;
  feesPesewas: number | null;
  /** Only for a card payment Paystack marks reusable. */
  authorization?: CardAuthorization;
}
interface Boundary {
  userId: string;
  membershipId: string;
  now: Date;
}
export interface FinancialDependencies {
  pool: Pool;
  environment: 'test' | 'live';
  /** Only historical-model tests may opt out. Runtime always requires an offer. */
  requireOffer?: boolean;
  authorizeSession: SessionAuthorizer;
  subscriptionActive?: (client: PoolClient, userId: string, purchaseId: string) => Promise<void>;
  // These MUST use this transaction client. No HTTP/provider calls or commits.
  // 012 supplies applicable account/period blocks; 013 supplies pause/reservation
  // facts and assignment materialization. Missing adapters fail closed.
  assertCheckoutAllowed?: (client: PoolClient, input: Boundary) => Promise<void>;
  assertPeriodCanClose?: (
    client: PoolClient,
    input: Boundary & { periodId: string },
  ) => Promise<void>;
  materializeAssignment?: (
    client: PoolClient,
    input: Boundary & { purchaseId: string; periodId: string },
  ) => Promise<void>;
  quote?: (client: PoolClient, input: CheckoutInput & Boundary) => Promise<PricedTerms>;
  /**
   * A purchase was fulfilled, with the reusable card Paystack returned if it
   * was paid by one. Runs in the fulfilment transaction; auto-renewal decides
   * whether to keep the card and whether to schedule the next renewal.
   */
  purchaseSettled?: (
    client: PoolClient,
    input: {
      userId: string;
      purchaseId: string;
      periodId: string;
      attemptId: string;
      environment: 'test' | 'live';
      authorization?: CardAuthorization;
    },
  ) => Promise<void>;
}
/** An automatic renewal: the next period on frozen terms, owed by the rider. */
export interface RenewalCheckout {
  terms: OfferTerms;
  renews: string;
  authorize: import('../auth/ops-permissions.js').AuthorizeWork;
}
type PurchaseRow = {
  id: string;
  membership_id: string;
  user_id: string;
  state: string;
  failure_code?: string | null;
  plan: Plan;
  price_pesewas: number;
  cash_due_pesewas: number;
  applied_credit_pesewas: number;
  rides_granted: number;
  conversion_rate_pesewas: number;
  input_hash: string;
  created_at: Date;
  offer_id?: string | null;
  offer_terms?: OfferTerms | null;
  renewal_of?: string | null;
};
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const normalized = (input: CheckoutInput): CheckoutInput => ({
  ...input,
  routeId: input.routeId.toLowerCase(),
  legs: input.legs
    .map((l) => ({
      ...l,
      scheduleId: l.scheduleId.toLowerCase(),
      patternVersionId: l.patternVersionId.toLowerCase(),
      pickupOccurrenceId: l.pickupOccurrenceId.toLowerCase(),
      dropoffOccurrenceId: l.dropoffOccurrenceId.toLowerCase(),
    }))
    .sort((a, b) => a.direction.localeCompare(b.direction)),
});

export class FinancialFoundation {
  constructor(private readonly options: FinancialDependencies) {
    if (!['test', 'live'].includes(options.environment))
      throw new Error('Explicit payment environment required');
  }
  private async tx<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.options.pool.connect();
    try {
      await beginTransaction(c);
      const result = await work(c);
      await c.query('COMMIT');
      return result;
    } catch (e) {
      await c.query('ROLLBACK');
      throw mapDatabaseError(e);
    } finally {
      c.release();
    }
  }
  private async lock(c: PoolClient, userId: string) {
    const user = (
      await c.query('SELECT id FROM app.users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [
        userId,
      ])
    ).rows[0];
    if (!user) fail(401, 'unauthenticated', 'Account unavailable.');
  }
  private async balances(c: PoolClient, userId: string) {
    const r = (
      await c.query(
        `SELECT
    COALESCE((SELECT SUM(delta_pesewas) FROM app.credit_entries WHERE user_id=$1),0)::text AS credit,
    COALESCE((SELECT SUM(amount_pesewas) FROM app.credit_holds WHERE user_id=$1 AND state='held'),0)::text AS held`,
        [userId],
      )
    ).rows[0];
    const credit = Number(r.credit),
      held = Number(r.held);
    if (!Number.isSafeInteger(credit) || !Number.isSafeInteger(held) || credit < held || held < 0)
      fail(409, 'invalid_credit_balance', 'Credit requires reconciliation.');
    return { credit, held, available: credit - held };
  }
  async checkout(
    actor: Actor,
    raw: CheckoutInput,
    key: string,
    now = new Date(),
    offerId?: string,
    renewal?: RenewalCheckout,
  ) {
    if (!key || key.length > 128 || !Number.isFinite(now.getTime()))
      fail(400, 'invalid_request', 'Invalid checkout request.');
    const input = normalized(raw),
      hash = digest(canonical({ ...input, legs: input.legs.map((leg) => ({ ...leg })) }));
    if (
      !isAvailablePlan(input.plan) ||
      typeof input.useCredit !== 'boolean' ||
      input.legs.length !== 2
    )
      fail(400, 'invalid_request', 'Invalid purchase selection.');
    return this.tx(async (c) => {
      if (renewal) await renewal.authorize(c);
      await this.lock(c, actor.userId);
      // A renewal has no rider session: the maintenance operator who runs it
      // is reauthorized in this transaction before touching the rider's funds.
      if (!renewal) await this.options.authorizeSession(c, actor);
      if (this.options.requireOffer !== false) await expireUnpaidOffers(c, actor.userId, now);
      const old = (
        await c.query<PurchaseRow>(
          'SELECT * FROM app.purchases WHERE user_id=$1 AND checkout_key_hash=$2',
          [actor.userId, digest(key)],
        )
      ).rows[0];
      if (old) {
        const historicalOffer =
          offerId &&
          !old.offer_id &&
          (
            await c.query(
              'SELECT 1 FROM app.standby_offers WHERE id=$1 AND purchase_id=$2 AND terms IS NULL',
              [offerId, old.id],
            )
          ).rowCount;
        if (old.input_hash !== hash || (offerId && old.offer_id !== offerId && !historicalOffer))
          fail(409, 'idempotency_conflict', 'This key was used for different input.');
        const clock = (await c.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
        if (clock.getTime() - old.created_at.getTime() >= 7 * 86400000)
          fail(409, 'idempotency_expired', 'Use a new request key.');
        return this.purchaseResult(c, old);
      }
      if (this.options.requireOffer !== false && !offerId && !renewal)
        fail(409, 'offer_required', 'Request and accept an Ops subscription offer before paying.');
      if (!this.options.assertCheckoutAllowed || !this.options.quote)
        fail(503, 'financial_dependencies_unavailable', 'Checkout is not configured.');
      let offered: OfferTerms | null = renewal?.terms ?? null;
      if (offerId) {
        const offer = (
          await c.query(
            `SELECT o.*,a.selection,a.user_id FROM app.standby_offers o
           JOIN app.standby_applications a ON a.id=o.application_id
           WHERE o.id=$1 AND a.user_id=$2 FOR UPDATE OF a,o`,
            [offerId, actor.userId],
          )
        ).rows[0];
        if (
          !offer?.terms ||
          offer.state !== 'accepting' ||
          offer.acceptance_key_hash !== digest(key) ||
          offer.expires_at <= new Date() ||
          digest(canonical(JSON.parse(JSON.stringify(normalized(offer.selection))))) !== hash
        )
          fail(409, 'offer_unavailable', 'This offer is unavailable.');
        if (
          !(
            await c.query(
              `SELECT 1 FROM app.commuter_phone_verifications
          WHERE user_id=$1 AND phone_hash IS NOT NULL AND revoked_at IS NULL FOR SHARE`,
              [actor.userId],
            )
          ).rowCount
        )
          fail(409, 'phone_verification_required', 'Verify your phone before paying.');
        offered = offer.terms as OfferTerms;
      }
      if (
        (
          await c.query(
            "SELECT id FROM app.purchases WHERE user_id=$1 AND state IN ('awaiting_payment','processing','review_required')",
            [actor.userId],
          )
        ).rowCount
      )
        fail(409, 'purchase_unresolved', 'Resolve the existing purchase first.');
      let membership = (
        await c.query('SELECT * FROM app.memberships WHERE user_id=$1 FOR UPDATE', [actor.userId])
      ).rows[0];
      if (membership?.lifecycle === 'ended')
        fail(409, 'membership_ended', 'Membership requires an explicit new-service decision.');
      if (!membership)
        membership = (
          await c.query('INSERT INTO app.memberships(user_id) VALUES ($1) RETURNING *', [
            actor.userId,
          ])
        ).rows[0];
      const boundary = { userId: actor.userId, membershipId: membership.id, now };
      await this.options.assertCheckoutAllowed(c, boundary);
      const periods = (
        await c.query(
          "SELECT id,starts_at,effective_ends_at FROM app.billing_periods WHERE membership_id=$1 AND state='open' ORDER BY starts_at FOR UPDATE",
          [membership.id],
        )
      ).rows;
      for (const open of periods) {
        if (offered && open.starts_at > now)
          fail(409, 'renewal_already_paid', 'Upcoming coverage has already been paid.');
        if (offered && open.effective_ends_at > new Date(`${offered.coverageStart}T00:00:00Z`))
          fail(409, 'coverage_active', 'The offer overlaps existing paid coverage.');
        if (!offered && open.effective_ends_at > now)
          fail(409, 'coverage_active', 'Current paid coverage has not ended.');
        // Never convert current unused rides to credit for an early renewal.
        if (open.effective_ends_at <= now) await this.closeOne(c, open.id, boundary);
      }
      // Validate the immutable transport references before freezing the quote.
      // A paid offer can cover a published service that has not started yet.
      const serviceAt = offered
        ? new Date(Math.max(Date.parse(`${offered.coverageStart}T00:00:00Z`), now.getTime()))
        : now;
      for (const leg of input.legs) {
        const r = (
          await c.query(
            `SELECT s.id FROM app.service_schedules s
     JOIN app.route_pattern_versions v ON v.id=s.pattern_version_id JOIN app.route_patterns p ON p.id=v.pattern_id
     JOIN app.routes r ON r.id=p.route_id JOIN app.route_pattern_stops a ON a.id=$4 AND a.pattern_version_id=v.id
     JOIN app.route_pattern_stops b ON b.id=$5 AND b.pattern_version_id=v.id
     WHERE s.id=$1 AND v.id=$2 AND p.route_id=$3 AND p.direction=$6 AND a.ordinal<b.ordinal
     AND r.archived_at IS NULL AND v.state='published' AND v.effective_from<=$7
     AND (v.effective_to IS NULL OR v.effective_to>$7)
     AND s.effective_from<=($7::timestamptz AT TIME ZONE 'Africa/Accra')::date
     AND (s.effective_to IS NULL OR s.effective_to>=($7::timestamptz AT TIME ZONE 'Africa/Accra')::date)
     FOR SHARE OF s,v,p,r`,
            [
              leg.scheduleId,
              leg.patternVersionId,
              input.routeId,
              leg.pickupOccurrenceId,
              leg.dropoffOccurrenceId,
              leg.direction,
              serviceAt,
            ],
          )
        ).rowCount;
        if (!r)
          fail(
            409,
            'invalid_commute_selection',
            'Select ordered stops and service legs valid for coverage.',
          );
      }
      const quoted = offered
        ? {
            pricePesewas: offered.price.amountMinor,
            ridesGranted: offered.legs.reduce((sum, leg) => sum + leg.ridesGranted, 0),
            farePesewas: Math.max(...offered.legs.map((leg) => leg.fare.amountMinor)),
            priceMultiplierBp: 10000,
            conversionRatePesewas: 0,
          }
        : await this.options.quote(c, { ...input, ...boundary });
      const terms = offered ? quoted : priceTerms(quoted);
      if (!offered && terms.pricePesewas !== quoted.pricePesewas)
        fail(409, 'invalid_quote', 'Price does not match its terms.');
      const balances = await this.balances(c, actor.userId);
      const applied = appliedCredit(terms.pricePesewas, balances.available, input.useCredit);
      const p = (
        await c.query<PurchaseRow>(
          `INSERT INTO app.purchases(membership_id,user_id,route_id,plan,price_pesewas,
    applied_credit_pesewas,cash_due_pesewas,currency,rides_granted,fare_pesewas,price_multiplier_bp,conversion_rate_pesewas,checkout_key_hash,input_hash${offered ? (renewal ? ',renewal_of,offer_terms' : ',offer_id,offer_terms') : ''})
    VALUES ($1,$2,$3,$4,$5,$6,$7,'GHS',$8,$9,$10,$11,$12,$13${offered ? ',$14,$15::jsonb' : ''}) RETURNING *`,
          [
            membership.id,
            actor.userId,
            input.routeId,
            input.plan,
            terms.pricePesewas,
            applied,
            terms.pricePesewas - applied,
            terms.ridesGranted,
            terms.farePesewas,
            terms.priceMultiplierBp,
            terms.conversionRatePesewas,
            digest(key),
            hash,
            ...(offered ? [renewal ? renewal.renews : offerId, JSON.stringify(offered)] : []),
          ],
        )
      ).rows[0]!;
      for (const l of input.legs)
        await c.query('INSERT INTO app.purchase_legs VALUES ($1,$2,$3,$4,$5,$6)', [
          p.id,
          l.direction,
          l.scheduleId,
          l.patternVersionId,
          l.pickupOccurrenceId,
          l.dropoffOccurrenceId,
        ]);
      if (applied > 0)
        await c.query(
          'INSERT INTO app.credit_holds(purchase_id,user_id,amount_pesewas) VALUES ($1,$2,$3)',
          [p.id, actor.userId, applied],
        );
      const reference = 'tx-' + randomUUID().replaceAll('-', '');
      await c.query(
        "INSERT INTO app.payment_attempts(purchase_id,user_id,provider,environment,reference,amount_pesewas,currency) VALUES ($1,$2,'paystack',$3,$4,$5,'GHS')",
        [p.id, actor.userId, this.options.environment, reference, p.cash_due_pesewas],
      );
      if (offered && offerId) {
        const row = (
          await c.query(
            "UPDATE app.standby_offers SET state='checkout_open',purchase_id=$2 WHERE id=$1 RETURNING application_id",
            [offerId, p.id],
          )
        ).rows[0];
        await c.query(
          "UPDATE app.standby_applications SET state='checkout_open',updated_at=clock_timestamp() WHERE id=$1",
          [row.application_id],
        );
        await c.query(
          "INSERT INTO app.standby_events(application_id,actor_user_id,action) VALUES ($1,$2,'accept')",
          [row.application_id, actor.userId],
        );
      }
      return this.purchaseResult(c, p);
    });
  }
  private async purchaseResult(c: PoolClient, p: PurchaseRow) {
    const attempt = (
      await c.query(
        'SELECT id,reference,state FROM app.payment_attempts WHERE purchase_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',
        [p.id],
      )
    ).rows[0];
    return {
      id: p.id,
      membershipId: p.membership_id,
      state: p.state,
      pricePesewas: p.price_pesewas,
      appliedCreditPesewas: p.applied_credit_pesewas,
      cashDuePesewas: p.cash_due_pesewas,
      attempt,
    };
  }
  async fulfill(
    s: Settlement,
  ): Promise<'fulfilled' | 'already_fulfilled' | 'not_pending' | 'mismatch'> {
    return this.tx((c) => this.fulfillInTransaction(c, s));
  }
  // Inbox processing owns the transaction: effect and acknowledgement commit
  // together. No nested transaction, network call or independent pool query.
  async fulfillInTransaction(
    c: PoolClient,
    s: Settlement,
  ): Promise<'fulfilled' | 'already_fulfilled' | 'not_pending' | 'mismatch'> {
    if (
      s.environment !== this.options.environment ||
      s.currency !== 'GHS' ||
      !s.transactionId ||
      !Number.isFinite(s.paidAt.getTime())
    )
      return 'mismatch';
    try {
      whole(s.amountPesewas, 100);
      if (s.feesPesewas !== null) whole(s.feesPesewas);
    } catch {
      return 'mismatch';
    }
    const peek = (
      await c.query(
        "SELECT user_id FROM app.payment_attempts WHERE provider='paystack' AND environment=$1 AND reference=$2",
        [s.environment, s.reference],
      )
    ).rows[0];
    if (!peek) return 'not_pending';
    await this.lock(c, peek.user_id);
    const a = (
      await c.query(
        "SELECT * FROM app.payment_attempts WHERE provider='paystack' AND environment=$1 AND reference=$2 FOR UPDATE",
        [s.environment, s.reference],
      )
    ).rows[0];
    if (a.amount_pesewas !== s.amountPesewas || a.currency !== s.currency) return 'mismatch';
    const p = (
      await c.query<PurchaseRow>('SELECT * FROM app.purchases WHERE id=$1 FOR UPDATE', [
        a.purchase_id,
      ])
    ).rows[0]!;
    if (
      a.state === 'successful' &&
      a.provider_transaction_id === s.transactionId &&
      ['offer_expired', 'offer_coverage_conflict'].includes(p.failure_code ?? '')
    )
      return 'not_pending';
    if (a.state === 'successful')
      return a.provider_transaction_id === s.transactionId && p.state === 'fulfilled'
        ? 'already_fulfilled'
        : 'mismatch';
    if (
      !['pending', 'unknown'].includes(a.state) ||
      !['awaiting_payment', 'processing'].includes(p.state)
    )
      return 'not_pending';
    if (!this.options.materializeAssignment)
      fail(503, 'financial_dependencies_unavailable', 'Fulfilment is not configured.');
    const coverageStart = p.offer_terms
      ? new Date(`${p.offer_terms.coverageStart}T00:00:00Z`)
      : s.paidAt;
    const start = p.offer_id && s.paidAt > coverageStart ? s.paidAt : coverageStart;
    const end = p.offer_terms
      ? new Date(`${p.offer_terms.coverageEnd}T00:00:00Z`)
      : billingEnd(p.plan, s.paidAt);
    if (p.offer_id || p.renewal_of) {
      // Manual offers use their saved deadline, which can be on the first
      // coverage day. Automatic renewals still expire at coverage start.
      const offer = p.offer_id
        ? (await c.query('SELECT expires_at FROM app.standby_offers WHERE id=$1', [p.offer_id]))
            .rows[0]
        : { expires_at: coverageStart };
      const overlap = (
        await c.query(
          `SELECT 1 FROM app.billing_periods WHERE membership_id=$1 AND state<>'reversed'
         AND starts_at<$3 AND effective_ends_at>$2`,
          [p.membership_id, start, end],
        )
      ).rowCount;
      if (s.paidAt >= offer.expires_at || overlap) {
        // Collection evidence stays in recovery's ledger for Ops refund/review.
        // An expired service promise must not hold credit or the purchase slot.
        await c.query(
          "UPDATE app.credit_holds SET state='released',settled_at=clock_timestamp() WHERE purchase_id=$1 AND state='held'",
          [p.id],
        );
        await c.query(
          "UPDATE app.payment_attempts SET state='successful',provider_transaction_id=$2,paid_at=$3,channel=$4,fees_pesewas=$5 WHERE id=$1",
          [a.id, s.transactionId, s.paidAt, s.channel, s.feesPesewas],
        );
        await c.query(
          "UPDATE app.purchases SET state='failed',failure_code=$2,updated_at=clock_timestamp() WHERE id=$1",
          [p.id, overlap ? 'offer_coverage_conflict' : 'offer_expired'],
        );
        return 'not_pending';
      }
    }
    const now = (await c.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
    await c.query(
      "UPDATE app.payment_attempts SET state='successful',provider_transaction_id=$2,paid_at=$3,channel=$4,fees_pesewas=$5 WHERE id=$1",
      [a.id, s.transactionId, s.paidAt, s.channel, s.feesPesewas],
    );
    await c.query("UPDATE app.purchases SET state='fulfilled',updated_at=$2 WHERE id=$1", [
      p.id,
      now,
    ]);
    const period = (
      await c.query(
        `INSERT INTO app.billing_periods(purchase_id,membership_id,user_id,starts_at,original_ends_at,effective_ends_at)
    VALUES ($1,$2,$3,$4,$5,$5) RETURNING id`,
        [p.id, p.membership_id, p.user_id, start, end],
      )
    ).rows[0];
    if (p.applied_credit_pesewas > 0) {
      await this.balances(c, p.user_id);
      const hold = await c.query(
        "UPDATE app.credit_holds SET state='captured',settled_at=$2 WHERE purchase_id=$1 AND state='held' RETURNING amount_pesewas",
        [p.id, now],
      );
      if (hold.rowCount !== 1 || hold.rows[0].amount_pesewas !== p.applied_credit_pesewas)
        fail(409, 'credit_hold_missing', 'Reserved credit requires reconciliation.');
      await c.query(
        "INSERT INTO app.credit_entries(user_id,reason,delta_pesewas,purchase_id) VALUES ($1,'purchase_applied',$2,$3)",
        [p.user_id, -p.applied_credit_pesewas, p.id],
      );
    }
    await c.query(
      "INSERT INTO app.ride_entries(user_id,period_id,reason,delta_rides) VALUES ($1,$2,'allocation',$3)",
      [p.user_id, period.id, p.rides_granted],
    );
    await this.options.materializeAssignment(c, {
      userId: p.user_id,
      membershipId: p.membership_id,
      purchaseId: p.id,
      periodId: period.id,
      now: start,
    });
    // Before the confirmation email, which says whether this card will renew.
    await this.options.purchaseSettled?.(c, {
      userId: p.user_id,
      purchaseId: p.id,
      periodId: period.id,
      attemptId: a.id,
      environment: s.environment,
      ...(s.authorization ? { authorization: s.authorization } : {}),
    });
    await this.options.subscriptionActive?.(c, p.user_id, p.id);
    return 'fulfilled';
  }
  private async closeOne(c: PoolClient, periodId: string, b: Boundary) {
    if (!this.options.assertPeriodCanClose)
      fail(503, 'financial_dependencies_unavailable', 'Period close is not configured.');
    const period = (
      await c.query('SELECT * FROM app.billing_periods WHERE id=$1 FOR UPDATE', [periodId])
    ).rows[0];
    if (!period || period.user_id !== b.userId || period.membership_id !== b.membershipId)
      fail(409, 'invalid_period_owner', 'Invalid period.');
    if (period.state !== 'open' || period.effective_ends_at > b.now) return false;
    if (
      (
        await c.query(
          'SELECT 1 FROM app.payment_access_blocks WHERE period_id=$1 AND released_at IS NULL LIMIT 1',
          [periodId],
        )
      ).rowCount
    )
      fail(409, 'period_payment_blocked', 'A payment dispute blocks this period.');
    await this.options.assertPeriodCanClose(c, { ...b, periodId });
    // The coordinator can settle a due personal pause while holding this rider
    // and period. Never close against the pre-extension snapshot.
    const currentEnd = (
      await c.query('SELECT effective_ends_at FROM app.billing_periods WHERE id=$1', [periodId])
    ).rows[0].effective_ends_at;
    if (currentEnd > b.now) return false;
    const p = (
      await c.query<PurchaseRow>('SELECT * FROM app.purchases WHERE id=$1', [period.purchase_id])
    ).rows[0]!;
    const rides = Number(
      (
        await c.query(
          'SELECT COALESCE(SUM(delta_rides),0)::text AS rides FROM app.ride_entries WHERE period_id=$1',
          [periodId],
        )
      ).rows[0].rides,
    );
    if (!Number.isSafeInteger(rides) || rides < 0 || rides > p.rides_granted)
      fail(409, 'invalid_ride_balance', 'Period requires reconciliation.');
    let credit = whole(rides * p.conversion_rate_pesewas);
    let breakdown: { direction: string; rides: number; creditPerRide: number }[] | null = null;
    if (p.offer_terms) {
      const balances = (
        await c.query('SELECT * FROM app.offer_ride_balances($1) ORDER BY direction', [periodId])
      ).rows;
      breakdown = balances.map((row) => ({
        direction: row.direction,
        rides: row.granted - row.charged,
        creditPerRide: row.credit_rate,
      }));
      if (
        breakdown.some((row) => row.rides < 0) ||
        breakdown.reduce((sum, row) => sum + row.rides, 0) !== rides
      )
        fail(409, 'invalid_ride_balance', 'Journey balances require reconciliation.');
      credit = whole(breakdown.reduce((sum, row) => sum + row.rides * row.creditPerRide, 0));
    }
    const close = (
      await c.query(
        `INSERT INTO app.period_closures(period_id,user_id,rides_converted,conversion_rate_pesewas,credit_granted_pesewas,closed_at${breakdown ? ',journey_breakdown' : ''})
   VALUES ($1,$2,$3,$4,$5,$6${breakdown ? ',$7::jsonb' : ''}) RETURNING id`,
        [
          periodId,
          b.userId,
          rides,
          p.conversion_rate_pesewas,
          credit,
          b.now,
          ...(breakdown ? [JSON.stringify(breakdown)] : []),
        ],
      )
    ).rows[0];
    if (rides > 0)
      await c.query(
        "INSERT INTO app.ride_entries(user_id,period_id,reason,delta_rides,closure_id) VALUES ($1,$2,'converted',$3,$4)",
        [b.userId, periodId, -rides, close.id],
      );
    if (credit > 0)
      await c.query(
        "INSERT INTO app.credit_entries(user_id,reason,delta_pesewas,closure_id) VALUES ($1,'month_end_conversion',$2,$3)",
        [b.userId, credit, close.id],
      );
    await c.query("UPDATE app.billing_periods SET state='closed' WHERE id=$1", [periodId]);
    return true;
  }
  async closePeriod(
    periodId: string,
    now = new Date(),
    authorize?: import('../auth/ops-permissions.js').AuthorizeWork,
  ) {
    return this.tx(async (c) => {
      await authorize?.(c);
      const p = (
        await c.query('SELECT user_id,membership_id FROM app.billing_periods WHERE id=$1', [
          periodId,
        ])
      ).rows[0];
      if (!p) fail(404, 'not_found', 'Period not found.');
      await this.lock(c, p.user_id);
      return this.closeOne(c, periodId, { userId: p.user_id, membershipId: p.membership_id, now });
    });
  }
  async balance(actor: Actor) {
    return this.tx(async (c) => {
      await this.lock(c, actor.userId);
      await this.options.authorizeSession(c, actor);
      return this.balances(c, actor.userId);
    });
  }
}
