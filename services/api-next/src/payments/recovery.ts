import {
  comparisonPage,
  getComparison,
  recordComparison,
  type ComparisonDecision,
} from './comparisons.js';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Actor } from '../transport/service.js';
import { canonical } from '../transport/service.js';
import { fail, TransportError } from '../transport/errors.js';
import { cursorCodec } from '../transport/cursor.js';
import { FinancialFoundation } from './foundation.js';
import {
  PaystackEvidence,
  InvalidProviderFacts,
  parseProviderFact,
  refundRank,
  disputeRank,
} from './provider.js';
import type { ProviderFact } from './provider.js';
import { isAuthorizationFailure, type AuthorizeWork } from '../auth/ops-permissions.js';

export interface RecoveryDependencies {
  pool: Pool;
  provider: PaystackEvidence;
  foundation: FinancialFoundation;
  authorizeSession: import('../auth/ops-permissions.js').SessionAuthorizer;
  cursorSecret: Buffer;
  // 013 supplies reservation/pause coordination. Never commit or call an
  // external service here: a thrown error must roll back the complete reversal.
  reversePeriod: (
    c: PoolClient,
    period: { userId: string; periodId: string; purchaseId: string },
  ) => Promise<void>;
  // Deliberately bounded metadata, never raw provider payloads or credentials.
  onFailure?: (event: { resourceId: string; reason: string }) => void;
  /**
   * Settle each webhook event as soon as it is acknowledged instead of leaving
   * it for the next inbox run. On in the running service; tests that drive the
   * inbox step by step leave it off.
   */
  settleOnReceipt?: boolean;
}
export interface MaintenanceResult {
  considered: number;
  succeeded: number;
  blocked: number;
  failed: number;
  failures: { resourceId: string; reason: string }[];
}
const empty = (): MaintenanceResult => ({
  considered: 0,
  succeeded: 0,
  blocked: 0,
  failed: 0,
  failures: [],
});
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const limitOf = (n: number) => {
  if (!Number.isInteger(n) || n < 1 || n > 100)
    fail(400, 'invalid_limit', 'Limit must be between 1 and 100.');
  return n;
};
type Attempt = {
  id: string;
  purchase_id: string;
  user_id: string;
  environment: string;
  state: string;
  amount_pesewas: number;
  currency: string;
  provider_transaction_id: string | null;
};
type EventRow = {
  id: string;
  environment: 'test' | 'live';
  source: 'webhook' | 'verify';
  payload_hash: string;
  ciphertext: Buffer;
  attempts: number;
};
class Conflict extends Error {}
class AwaitingCollection extends Error {}
const context = (e: Pick<EventRow, 'environment' | 'source' | 'payload_hash'>) =>
  `${e.environment}:${e.source}:${e.payload_hash}`;

export function reversalDebt(
  price: number,
  consumed: number,
  granted: number,
  unrecovered: number,
) {
  if (
    ![price, consumed, granted, unrecovered].every(Number.isSafeInteger) ||
    price < 0 ||
    consumed < 0 ||
    granted < 1 ||
    consumed > granted ||
    unrecovered < 0
  )
    throw new Error('invalid_reversal_arithmetic');
  const value =
    (BigInt(price) * BigInt(consumed) * 2n + BigInt(granted)) / (BigInt(granted) * 2n) +
    BigInt(unrecovered);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('invalid_reversal_arithmetic');
  return Number(value);
}

export class PaymentRecovery {
  private readonly cursors;
  constructor(private readonly options: RecoveryDependencies) {
    if (typeof options.reversePeriod !== 'function')
      throw new Error('Transactional period reversal coordinator required');
    this.cursors = cursorCodec(options.cursorSecret);
  }
  private async tx<T>(work: (c: PoolClient) => Promise<T>) {
    const c = await this.options.pool.connect();
    try {
      await c.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='10s'");
      const result = await work(c);
      await c.query('COMMIT');
      return result;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
  private async admin(c: PoolClient, actor: Actor, operation?: string) {
    const r = (
      await c.query('SELECT role,deleted_at FROM app.users WHERE id=$1 FOR SHARE', [actor.userId])
    ).rows[0];
    await this.options.authorizeSession(c, actor, { operation });
    if (!r || r.deleted_at) fail(401, 'unauthenticated', 'Account unavailable.');
    if (r.role !== 'admin') fail(403, 'forbidden', 'Operations access required.');
  }
  private async enqueue(
    raw: Buffer,
    source: 'webhook' | 'verify',
    authorize?: AuthorizeWork,
    receipt?: { attemptId: string; userId: string; paidAt: Date },
  ) {
    if (raw.length < 1 || raw.length > 1048576)
      fail(400, 'invalid_evidence', 'Invalid evidence size.');
    const environment = this.options.provider.environment,
      payload_hash = this.options.provider.hash(raw);
    const ciphertext = this.options.provider.seal(
      raw,
      context({ environment, source, payload_hash }),
    );
    return this.tx(async (c) => {
      if (!receipt) await authorize?.(c);
      const row = (
        await c.query(
          `INSERT INTO app.payment_events(environment,source,payload_hash,ciphertext)
   VALUES ($1,$2,$3,$4) ON CONFLICT(environment,source,payload_hash) DO NOTHING RETURNING id`,
          [environment, source, payload_hash, ciphertext],
        )
      ).rows[0];
      const eventId =
        row?.id ??
        (
          await c.query(
            'SELECT id FROM app.payment_events WHERE environment=$1 AND source=$2 AND payload_hash=$3',
            [environment, source, payload_hash],
          )
        ).rows[0].id;
      if (receipt) {
        // Serialize with offer expiry, and commit the receipt with its evidence.
        await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [receipt.userId]);
        await authorize?.(c);
        await c.query(
          `UPDATE app.checkout_verifications SET verified_paid_at=$2,verified_event_id=$3
           WHERE attempt_id=$1 AND verified_paid_at IS NULL`,
          [receipt.attemptId, receipt.paidAt, eventId],
        );
      }
      return eventId as string;
    });
  }

  async verifyCheckout(userId: string, purchaseId: string, authorize: AuthorizeWork) {
    const attempt = await this.tx(async (c) => {
      await authorize(c);
      return (
        await c.query<Pick<Attempt, 'id' | 'amount_pesewas' | 'currency'> & { reference: string }>(
          `WITH candidate AS (
             SELECT a.id,a.reference,a.amount_pesewas,a.currency
             FROM app.payment_attempts a
             JOIN app.checkout_sessions s ON s.attempt_id=a.id
             WHERE a.purchase_id=$1 AND a.user_id=$2 AND a.environment=$3
               AND a.provider='paystack' AND a.state IN ('pending','unknown')
             ORDER BY a.created_at DESC,a.id DESC LIMIT 1
           ), claimed AS (
             INSERT INTO app.checkout_verifications(attempt_id,requested_at)
             SELECT id,clock_timestamp() FROM candidate
             ON CONFLICT (attempt_id) DO UPDATE SET requested_at=EXCLUDED.requested_at
             WHERE app.checkout_verifications.verified_paid_at IS NULL
               AND app.checkout_verifications.requested_at<=clock_timestamp()-interval '15 seconds'
             RETURNING attempt_id
           )
           SELECT candidate.* FROM candidate JOIN claimed ON claimed.attempt_id=candidate.id`,
          [purchaseId, userId, this.options.provider.environment],
        )
      ).rows[0];
    });
    if (!attempt) return;

    let raw: Buffer, fact: ProviderFact | null;
    try {
      raw = await this.options.provider.verify(attempt.reference);
      fact = parseProviderFact(raw, 'verify');
    } catch {
      fail(503, 'provider_unavailable', 'Could not check your payment yet. Try again shortly.');
    }
    if (
      !fact ||
      fact.reference !== attempt.reference ||
      fact.environment !== this.options.provider.environment ||
      fact.amountPesewas !== attempt.amount_pesewas ||
      fact.currency !== attempt.currency
    )
      fail(503, 'provider_unavailable', 'Could not confirm your payment. Try again shortly.');
    // Unresolved or abandoned sessions can still be paid. Leave their saved
    // checkout alone and let the normal reconciliation worker handle failures.
    if (fact.kind !== 'success') return;
    const eventId = await this.enqueue(raw, 'verify', authorize, {
      attemptId: attempt.id,
      userId,
      paidAt: fact.paidAt,
    });
    return () => this.processSoon(eventId);
  }
  async acceptWebhook(raw: Buffer, signature: unknown) {
    if (!this.options.provider.authenticate(raw, signature))
      fail(401, 'invalid_signature', 'Invalid webhook signature.');
    const id = await this.enqueue(raw, 'webhook');
    // The event is durable before Paystack hears back, then settled at once
    // rather than waiting for the next inbox run. A rider who has just paid
    // should not wait on a cron schedule. The inbox worker stays the safety
    // net: whatever this misses, it finds the row still ready.
    if (this.options.settleOnReceipt) this.processSoon(id);
    return { received: true };
  }

  /** Webhook events being settled right now, so shutdown can wait for them. */
  private readonly inFlight = new Set<Promise<void>>();

  private processSoon(id: string) {
    // After the acknowledgement is on its way, not ahead of it. process()
    // locks the row (SKIP LOCKED) and is idempotent, so racing the worker or
    // a retried webhook settles the event once.
    const run: Promise<void> = new Promise<void>((resolve) => setImmediate(resolve))
      .then(() => this.process(id))
      .then(
        () => undefined,
        // process() records its own failures and schedules a retry; this only
        // catches the database being unreachable, which the worker retries.
        () => undefined,
      )
      .finally(() => this.inFlight.delete(run));
    this.inFlight.add(run);
  }

  /** Resolves once every webhook event already accepted has been tried. */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }
  private async finish(
    c: PoolClient,
    id: string,
    state: 'processed' | 'quarantined',
    reason: string | null = null,
    purchaseId: string | null = null,
  ) {
    await c.query(
      'UPDATE app.payment_events SET state=$2,reason=$3,purchase_id=$4,processed_at=clock_timestamp() WHERE id=$1',
      [id, state, reason, purchaseId],
    );
    return state === 'processed' ? ('succeeded' as const) : ('failed' as const);
  }
  private async eventReview(c: PoolClient, a: Attempt, e: EventRow, reason: string) {
    await c.query(
      `INSERT INTO app.payment_reviews(purchase_id,kind,reason,amount_pesewas,event_id)
   VALUES ($1,'manual_review',$2,$3,$4) ON CONFLICT(event_id,reason) DO NOTHING`,
      [a.purchase_id, reason, a.amount_pesewas, e.id],
    );
  }
  private async process(
    id: string,
    authorize?: AuthorizeWork,
  ): Promise<{ outcome: 'succeeded' | 'blocked' | 'failed' | 'skipped'; reason?: string }> {
    try {
      return await this.tx(async (c) => {
        await authorize?.(c);
        const e = (
          await c.query<EventRow>(
            "SELECT * FROM app.payment_events WHERE id=$1 AND state='ready' AND available_at<=clock_timestamp() FOR UPDATE SKIP LOCKED",
            [id],
          )
        ).rows[0];
        if (!e) return { outcome: 'skipped' };
        let fact: ProviderFact | null;
        try {
          fact = parseProviderFact(this.options.provider.open(e.ciphertext, context(e)), e.source);
        } catch (error) {
          if (!(error instanceof InvalidProviderFacts)) throw error;
          await this.finish(c, id, 'quarantined', 'invalid_facts');
          return { outcome: 'failed', reason: 'invalid_facts' };
        }
        if (!fact) {
          await this.finish(c, id, 'quarantined', 'unsupported_event');
          return { outcome: 'failed', reason: 'unsupported_event' };
        }
        if (fact.environment !== e.environment) {
          await this.finish(c, id, 'quarantined', 'invalid_facts');
          return { outcome: 'failed', reason: 'invalid_facts' };
        }
        const a = (
          await c.query<Attempt>(
            "SELECT * FROM app.payment_attempts WHERE environment=$1 AND reference=$2 AND provider='paystack'",
            [e.environment, fact.reference],
          )
        ).rows[0];
        if (!a) {
          await this.finish(c, id, 'quarantined', 'unknown_reference');
          return { outcome: 'failed', reason: 'unknown_reference' };
        }
        // Lock order: inbox row, rider, attempt/purchase, period. No other path takes
        // an inbox lock while holding the rider; Verify is always outside this TX.
        const user = (
          await c.query('SELECT deleted_at FROM app.users WHERE id=$1 FOR UPDATE', [a.user_id])
        ).rows[0];
        Object.assign(
          a,
          (await c.query('SELECT * FROM app.payment_attempts WHERE id=$1 FOR UPDATE', [a.id]))
            .rows[0],
        );
        if (
          fact.currency !== a.currency ||
          fact.amountPesewas > a.amount_pesewas ||
          (['success', 'failure', 'unresolved'].includes(fact.kind) &&
            fact.amountPesewas !== a.amount_pesewas)
        ) {
          if (fact.kind === 'success' && fact.currency === a.currency)
            await c.query(
              `INSERT INTO app.payment_charge_discrepancies
               (event_id,attempt_id,purchase_id,user_id,environment,provider_transaction_id,amount_pesewas)
               VALUES ($1,$2,$3,$4,$5,$6,$7)`,
              [
                e.id,
                a.id,
                a.purchase_id,
                a.user_id,
                a.environment,
                fact.transactionId,
                fact.amountPesewas,
              ],
            );
          await this.eventReview(c, a, e, 'provider_conflict');
          await this.finish(c, id, 'quarantined', 'provider_conflict', a.purchase_id);
          return { outcome: 'failed', reason: 'provider_conflict' };
        }
        if (fact.kind === 'success') {
          const old = (
            await c.query(
              'SELECT * FROM app.payment_collections WHERE attempt_id=$1 OR (environment=$2 AND provider_transaction_id=$3)',
              [a.id, a.environment, fact.transactionId],
            )
          ).rows;
          if (
            old.some(
              (r) => r.attempt_id !== a.id || r.provider_transaction_id !== fact.transactionId,
            ) ||
            (a.state === 'successful' && a.provider_transaction_id !== fact.transactionId)
          )
            throw new Conflict();
          if (!old.length)
            await c.query(
              `INSERT INTO app.payment_collections(attempt_id,purchase_id,user_id,environment,provider_transaction_id,amount_pesewas,currency,paid_at,event_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
              [
                a.id,
                a.purchase_id,
                a.user_id,
                a.environment,
                fact.transactionId,
                fact.amountPesewas,
                fact.currency,
                fact.paidAt,
                e.id,
              ],
            );
          if (user.deleted_at) {
            await this.eventReview(c, a, e, 'account_unavailable');
            await this.finish(c, id, 'quarantined', 'account_unavailable', a.purchase_id);
            return { outcome: 'failed', reason: 'account_unavailable' };
          }
          const result = await this.options.foundation.fulfillInTransaction(c, fact);
          if (result === 'mismatch') throw new Conflict();
          if (result === 'not_pending') {
            // A new purchase may already exist. Do not move the old failed purchase
            // into the single unresolved slot, or silently grant another period.
            await this.eventReview(c, a, e, 'late_success');
            await this.finish(c, id, 'quarantined', 'late_success', a.purchase_id);
            return { outcome: 'failed', reason: 'late_success' };
          }
        } else if (fact.kind === 'failure') {
          // Paystack reports an initialized checkout the rider has not paid yet
          // as abandoned, and the same link stays payable. While the offer or
          // renewal is still within its payment deadline, abandoned is not a
          // failure: failing it here would turn a later payment into cash
          // without coverage. Past the deadline, offer expiry owns the outcome.
          if (fact.status === 'abandoned' && (await this.stillPayable(c, a.purchase_id))) {
            await this.finish(c, id, 'processed', null, a.purchase_id);
            return { outcome: 'blocked' };
          }
          if (['pending', 'unknown'].includes(a.state)) {
            await c.query(
              "UPDATE app.credit_holds SET state='released',settled_at=clock_timestamp() WHERE purchase_id=$1 AND state='held'",
              [a.purchase_id],
            );
            await c.query("UPDATE app.payment_attempts SET state='failed' WHERE id=$1", [a.id]);
            await c.query(
              "UPDATE app.purchases SET state='failed',failure_code='provider_failed',updated_at=clock_timestamp() WHERE id=$1 AND state IN ('awaiting_payment','processing')",
              [a.purchase_id],
            );
          }
        } else if (fact.kind === 'unresolved') {
          await this.finish(c, id, 'processed', null, a.purchase_id);
          return { outcome: 'blocked' };
        } else {
          // Out-of-order refund/dispute before charge: keep durable work retryable.
          if (
            a.state !== 'successful' &&
            !(await c.query('SELECT 1 FROM app.payment_collections WHERE attempt_id=$1', [a.id]))
              .rowCount
          )
            throw new AwaitingCollection();
          if (fact.kind === 'refund') await this.refund(c, a, e, fact);
          else await this.dispute(c, a, e, fact);
        }
        await this.finish(c, id, 'processed', null, a.purchase_id);
        return { outcome: 'succeeded' };
      });
    } catch (error) {
      if (isAuthorizationFailure(error)) throw error;
      const conflict = error instanceof Conflict,
        waiting = error instanceof AwaitingCollection;
      // Another worker may have succeeded since rollback. Never overwrite its
      // committed acknowledgement. No side effect survived our failed TX.
      await this.tx(async (c) => {
        await authorize?.(c);
        await c.query(
          `UPDATE app.payment_events SET attempts=attempts+1,
    state=CASE WHEN $2 OR attempts>=9 THEN 'quarantined' ELSE 'ready' END,
    reason=CASE WHEN $2 THEN 'provider_conflict' WHEN attempts>=9 THEN 'retry_exhausted' ELSE 'unexpected_error' END,
    processed_at=CASE WHEN $2 OR attempts>=9 THEN clock_timestamp() ELSE NULL END,
    available_at=clock_timestamp()+interval '1 minute'*LEAST(60,power(2,attempts))
    WHERE id=$1 AND state='ready'`,
          [id, conflict],
        );
      });
      const reason = conflict
        ? 'provider_conflict'
        : waiting
          ? 'awaiting_collection'
          : 'unexpected_error';
      this.options.onFailure?.({ resourceId: id, reason });
      return { outcome: waiting ? 'blocked' : 'failed', reason };
    }
  }
  async processInbox(limit = 100, authorize?: AuthorizeWork): Promise<MaintenanceResult> {
    const result = empty();
    const rows = (
      await this.options.pool.query(
        "SELECT id FROM app.payment_events WHERE state='ready' AND available_at<=clock_timestamp() ORDER BY available_at,id LIMIT $1",
        [limitOf(limit)],
      )
    ).rows;
    for (const r of rows) {
      const done = await this.process(r.id, authorize);
      if (done.outcome === 'skipped') continue;
      result.considered++;
      result[done.outcome]++;
      if (done.outcome === 'failed')
        result.failures.push({ resourceId: r.id, reason: done.reason ?? 'unexpected_error' });
    }
    return result;
  }
  /**
   * Verify one attempt with Paystack now and process what it says, through
   * the same persisted, deduplicated evidence path as the worker.
   */
  async settleReference(reference: string, authorize?: AuthorizeWork): Promise<void> {
    if (authorize) await this.tx(authorize);
    const raw = await this.options.provider.verify(reference);
    await this.process(await this.enqueue(raw, 'verify', authorize), authorize);
  }
  async reconcile(
    before: Date,
    limit = 100,
    authorize?: AuthorizeWork,
  ): Promise<MaintenanceResult> {
    if (!Number.isFinite(before.getTime())) fail(400, 'invalid_cutoff', 'Invalid cutoff.');
    const result = empty();
    const rows = (
      await this.options.pool.query(
        "SELECT id,reference FROM app.payment_attempts WHERE environment=$1 AND state IN ('pending','unknown') AND created_at<$2 ORDER BY created_at,id LIMIT $3",
        [this.options.provider.environment, before, limitOf(limit)],
      )
    ).rows;
    for (const row of rows) {
      result.considered++;
      try {
        if (authorize) await this.tx(authorize);
        const raw = await this.options.provider.verify(row.reference),
          id = await this.enqueue(raw, 'verify', authorize),
          done = await this.process(id, authorize);
        // Identical pending evidence may already be processed. Re-reading it must
        // not count as a successful settlement or release the hold.
        const state = (
          await this.options.pool.query('SELECT state FROM app.payment_attempts WHERE id=$1', [
            row.id,
          ])
        ).rows[0].state;
        if (done.outcome === 'failed') {
          result.failed++;
          result.failures.push({ resourceId: row.id, reason: done.reason ?? 'unexpected_error' });
        } else if (['pending', 'unknown'].includes(state)) result.blocked++;
        else result.succeeded++;
      } catch (error) {
        if (isAuthorizationFailure(error)) throw error;
        result.failed++;
        result.failures.push({ resourceId: row.id, reason: 'verification_unavailable' });
      }
    }
    return result;
  }
  /** The same deadline expireUnpaidOffers and fulfilment enforce: an offer
   * until it expires, a renewal until the coverage it buys begins. Legacy
   * purchases with neither have no deadline and keep failing on abandoned. */
  private async stillPayable(c: PoolClient, purchaseId: string) {
    return Boolean(
      (
        await c.query(
          `SELECT 1 FROM app.purchases p LEFT JOIN app.standby_offers o ON o.id=p.offer_id
         WHERE p.id=$1 AND p.state IN ('awaiting_payment','processing')
           AND (o.expires_at>clock_timestamp() OR (p.renewal_of IS NOT NULL
             AND ((p.offer_terms->>'coverageStart')::date::timestamp AT TIME ZONE 'Africa/Accra')>clock_timestamp()))`,
          [purchaseId],
        )
      ).rowCount,
    );
  }
  private async sourceReview(
    c: PoolClient,
    a: Attempt,
    kind: 'refund' | 'dispute',
    sourceId: string,
    amount: number,
    complete: boolean,
  ) {
    // Column is a closed internal enum, not caller input. A replay cannot reopen
    // an ops decision. Amount means the value under review, never gross by accident.
    const column = kind === 'refund' ? 'refund_id' : 'dispute_id';
    await c.query(
      `INSERT INTO app.payment_reviews(purchase_id,kind,reason,amount_pesewas,${column},state)
   VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(${column}) DO UPDATE SET amount_pesewas=EXCLUDED.amount_pesewas,state=EXCLUDED.state
   WHERE app.payment_reviews.state='open'`,
      [a.purchase_id, kind, kind + '_progress', amount, sourceId, complete ? 'resolved' : 'open'],
    );
  }
  private async refund(
    c: PoolClient,
    a: Attempt,
    e: EventRow,
    f: Extract<ProviderFact, { kind: 'refund' }>,
  ) {
    let r = (
      await c.query(
        'SELECT * FROM app.payment_refunds WHERE environment=$1 AND provider_reference=$2',
        [a.environment, f.providerReference],
      )
    ).rows[0];
    if (r && (r.attempt_id !== a.id || r.amount_pesewas !== f.amountPesewas)) throw new Conflict();
    if (!r)
      r = (
        await c.query(
          `INSERT INTO app.payment_refunds(attempt_id,purchase_id,user_id,environment,provider_reference,amount_pesewas,state,event_id)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [
            a.id,
            a.purchase_id,
            a.user_id,
            a.environment,
            f.providerReference,
            f.amountPesewas,
            f.state,
            e.id,
          ],
        )
      ).rows[0];
    else if (refundRank[f.state] > refundRank[r.state as keyof typeof refundRank])
      r = (
        await c.query(
          'UPDATE app.payment_refunds SET state=$2,event_id=$3,updated_at=clock_timestamp() WHERE id=$1 RETURNING *',
          [r.id, f.state, e.id],
        )
      ).rows[0];
    await this.sourceReview(c, a, 'refund', r.id, r.amount_pesewas, r.state === 'processed');
    const total = Number(
      (
        await c.query(
          "SELECT COALESCE(SUM(amount_pesewas),0) AS total FROM app.payment_refunds WHERE purchase_id=$1 AND state='processed'",
          [a.purchase_id],
        )
      ).rows[0].total,
    );
    if (total > a.amount_pesewas) throw new Conflict();
    if (total === a.amount_pesewas && r.state === 'processed') await this.reverse(c, a, r.id);
    await this.releaseAccepted(c, a.purchase_id, total);
  }
  private async reverse(c: PoolClient, a: Attempt, refundId: string) {
    if (
      (await c.query('SELECT 1 FROM app.payment_reversals WHERE purchase_id=$1', [a.purchase_id]))
        .rowCount
    )
      return;
    const p = (await c.query('SELECT * FROM app.purchases WHERE id=$1', [a.purchase_id])).rows[0];
    // A refunded late collection may never have granted coverage or captured
    // credit. Record that cash reversal without inventing entitlement effects.
    if (p.state !== 'fulfilled') return;
    const b = (
      await c.query('SELECT * FROM app.billing_periods WHERE purchase_id=$1 FOR UPDATE', [p.id])
    ).rows[0];
    if (!b) throw new AwaitingCollection();
    const ledger = (
      await c.query(
        `SELECT COALESCE(SUM(delta_rides),0) AS rides,
   GREATEST(0,-COALESCE(SUM(delta_rides) FILTER(WHERE reason IN ('boarding','no_show','returned')),0)) AS consumed
   FROM app.ride_entries WHERE period_id=$1`,
        [b.id],
      )
    ).rows[0];
    const converted = Number(
      (
        await c.query(
          'SELECT COALESCE(SUM(credit_granted_pesewas),0) AS credit FROM app.period_closures WHERE period_id=$1',
          [b.id],
        )
      ).rows[0].credit,
    );
    const available = Number(
      (
        await c.query(
          `SELECT COALESCE((SELECT SUM(delta_pesewas) FROM app.credit_entries WHERE user_id=$1),0)-
   COALESCE((SELECT SUM(amount_pesewas) FROM app.credit_holds WHERE user_id=$1 AND state='held'),0) AS available`,
          [a.user_id],
        )
      ).rows[0].available,
    );
    if (!Number.isSafeInteger(available) || available < 0)
      throw new Error('invalid_credit_balance');
    const recovered = Math.min(converted, available),
      consumed = Number(ledger.consumed),
      rides = Number(ledger.rides);
    const debt = reversalDebt(p.price_pesewas, consumed, p.rides_granted, converted - recovered);
    const r = (
      await c.query(
        `INSERT INTO app.payment_reversals(purchase_id,user_id,period_id,refund_id,rides_removed,consumed_rides,
   conversion_credit_pesewas,recovered_credit_pesewas,restored_credit_pesewas,estimated_debt_pesewas)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [
          p.id,
          a.user_id,
          b.id,
          refundId,
          rides,
          consumed,
          converted,
          recovered,
          p.applied_credit_pesewas,
          debt,
        ],
      )
    ).rows[0];
    // Claw back available conversion credit BEFORE restoring captured credit.
    // Otherwise a refund could recover its own credit restoration.
    if (recovered)
      await c.query(
        "INSERT INTO app.credit_entries(user_id,reason,delta_pesewas,reversal_id) VALUES ($1,'refund_conversion_recovered',$2,$3)",
        [a.user_id, -recovered, r.id],
      );
    if (rides)
      await c.query(
        "INSERT INTO app.ride_entries(user_id,period_id,reason,delta_rides,reversal_id) VALUES ($1,$2,'refund',$3,$4)",
        [a.user_id, b.id, -rides, r.id],
      );
    if (p.applied_credit_pesewas)
      await c.query(
        "INSERT INTO app.credit_entries(user_id,reason,delta_pesewas,reversal_id) VALUES ($1,'refund_restored',$2,$3)",
        [a.user_id, p.applied_credit_pesewas, r.id],
      );
    await this.options.reversePeriod(c, { periodId: b.id, purchaseId: p.id, userId: a.user_id });
    await c.query("UPDATE app.billing_periods SET state='reversed' WHERE id=$1", [b.id]);
    if (consumed || debt)
      await c.query(
        `INSERT INTO app.payment_reviews(purchase_id,kind,reason,amount_pesewas,reversal_id)
   VALUES ($1,'manual_review','consumed_value_after_refund',$2,$3)`,
        [p.id, debt, r.id],
      );
  }
  private async dispute(
    c: PoolClient,
    a: Attempt,
    e: EventRow,
    f: Extract<ProviderFact, { kind: 'dispute' }>,
  ) {
    let d = (
      await c.query('SELECT * FROM app.payment_disputes WHERE environment=$1 AND provider_id=$2', [
        a.environment,
        f.providerId,
      ])
    ).rows[0];
    if (d && d.attempt_id !== a.id) throw new Conflict();
    if (
      d &&
      disputeRank[d.state as keyof typeof disputeRank] === disputeRank[f.state] &&
      (d.resolution !== f.resolution || d.amount_pesewas !== f.amountPesewas)
    )
      throw new Conflict();
    if (!d)
      d = (
        await c.query(
          `INSERT INTO app.payment_disputes(attempt_id,purchase_id,user_id,environment,provider_id,amount_pesewas,state,resolution,event_id)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [
            a.id,
            a.purchase_id,
            a.user_id,
            a.environment,
            f.providerId,
            f.amountPesewas,
            f.state,
            f.resolution,
            e.id,
          ],
        )
      ).rows[0];
    else if (disputeRank[f.state] > disputeRank[d.state as keyof typeof disputeRank])
      d = (
        await c.query(
          'UPDATE app.payment_disputes SET state=$2,resolution=$3,amount_pesewas=$4,event_id=$5,updated_at=clock_timestamp() WHERE id=$1 RETURNING *',
          [d.id, f.state, f.resolution, f.amountPesewas, e.id],
        )
      ).rows[0];
    const b = (
      await c.query('SELECT id FROM app.billing_periods WHERE purchase_id=$1', [a.purchase_id])
    ).rows[0];
    if (!b) {
      await this.sourceReview(
        c,
        a,
        'dispute',
        d.id,
        d.amount_pesewas,
        d.state === 'resolved' && d.resolution === 'declined',
      );
      return;
    }
    await c.query(
      `INSERT INTO app.payment_access_blocks(period_id,purchase_id,user_id,dispute_id)
   VALUES ($1,$2,$3,$4) ON CONFLICT(dispute_id) DO NOTHING`,
      [b.id, a.purchase_id, a.user_id, d.id],
    );
    const declined = d.state === 'resolved' && d.resolution === 'declined';
    if (declined)
      await c.query(
        'UPDATE app.payment_access_blocks SET released_at=clock_timestamp() WHERE dispute_id=$1 AND released_at IS NULL',
        [d.id],
      );
    const total = Number(
      (
        await c.query(
          "SELECT COALESCE(SUM(amount_pesewas),0) AS total FROM app.payment_refunds WHERE purchase_id=$1 AND state='processed'",
          [a.purchase_id],
        )
      ).rows[0].total,
    );
    await this.releaseAccepted(c, a.purchase_id, total);
    const blocked = !!(
      await c.query(
        'SELECT 1 FROM app.payment_access_blocks WHERE dispute_id=$1 AND released_at IS NULL',
        [d.id],
      )
    ).rowCount;
    await this.sourceReview(c, a, 'dispute', d.id, d.amount_pesewas, !blocked);
  }
  private async releaseAccepted(c: PoolClient, purchaseId: string, refunded: number) {
    const accepted = Number(
      (
        await c.query(
          "SELECT COALESCE(SUM(amount_pesewas),0) AS amount FROM app.payment_disputes WHERE purchase_id=$1 AND state='resolved' AND resolution='merchant-accepted'",
          [purchaseId],
        )
      ).rows[0].amount,
    );
    if (accepted > 0 && refunded >= accepted) {
      await c.query(
        `UPDATE app.payment_access_blocks SET released_at=clock_timestamp() WHERE released_at IS NULL AND dispute_id IN
    (SELECT id FROM app.payment_disputes WHERE purchase_id=$1 AND state='resolved' AND resolution='merchant-accepted')`,
        [purchaseId],
      );
      await c.query(
        `UPDATE app.payment_reviews SET state='resolved' WHERE state='open' AND dispute_id IN
    (SELECT id FROM app.payment_disputes WHERE purchase_id=$1 AND state='resolved' AND resolution='merchant-accepted')`,
        [purchaseId],
      );
    }
  }
  async closeEndedPeriods(
    now = new Date(),
    limit = 100,
    authorize?: AuthorizeWork,
  ): Promise<MaintenanceResult> {
    const result = empty();
    const rows = (
      await this.options.pool.query(
        "SELECT id FROM app.billing_periods WHERE state='open' AND effective_ends_at<=$1 ORDER BY effective_ends_at,id LIMIT $2",
        [now, limitOf(limit)],
      )
    ).rows;
    for (const row of rows) {
      result.considered++;
      try {
        if (await this.options.foundation.closePeriod(row.id, now, authorize)) result.succeeded++;
        else result.blocked++;
      } catch (e) {
        if (isAuthorizationFailure(e)) throw e;
        // A period that is refused because something it funds has not settled
        // yet is blocked, not broken: nothing is wrong, the work is not done.
        // Reporting it as a failure sends an operator looking for a fault that
        // does not exist, and hides the periods that genuinely could not close.
        if (
          e instanceof TransportError &&
          [
            'period_payment_blocked',
            'period_close_blocked',
            'period_service_unsettled',
            'period_paused',
          ].includes(e.code)
        )
          result.blocked++;
        else {
          // The code, when the refusal is one of ours, so the report says which
          // period could not close and why rather than only that one did not.
          const reason = e instanceof TransportError ? e.code : 'unexpected_error';
          result.failed++;
          result.failures.push({ resourceId: row.id, reason });
          this.options.onFailure?.({ resourceId: row.id, reason });
        }
      }
    }
    return result;
  }
  async maintenance(
    actor: Actor,
    kind: 'inbox' | 'reconciliation' | 'periods' | 'all',
    limit = 100,
  ) {
    limitOf(limit);
    const operation = {
      inbox: 'runPaymentInbox',
      reconciliation: 'runPaymentReconciliation',
      periods: 'runPeriodClose',
      all: 'runPayments',
    }[kind];
    const authorize: AuthorizeWork = (c) => this.admin(c, actor, operation);
    await this.tx(authorize);
    const now = new Date();
    if (kind === 'inbox') return this.processInbox(limit, authorize);
    if (kind === 'reconciliation')
      return this.reconcile(new Date(now.getTime() - 3600000), limit, authorize);
    if (kind === 'periods') return this.closeEndedPeriods(now, limit, authorize);
    return {
      inbox: await this.processInbox(limit, authorize),
      reconciliation: await this.reconcile(new Date(now.getTime() - 3600000), limit, authorize),
      periods: await this.closeEndedPeriods(now, limit, authorize),
    };
  }
  private review(row: Record<string, any>) {
    return {
      id: row.id,
      kind: row.kind,
      purchaseId: row.purchase_id,
      status: row.state,
      amount: { currency: 'GHS', amountMinor: Number(row.amount_pesewas) },
      reason: row.reason,
      updatedAt: row.updated_at.toISOString(),
      editToken: `"payment-review:${row.id}:${row.version}"`,
    };
  }
  async comparisons(
    actor: Actor,
    limit: number,
    status = 'open',
    sort = 'newest',
    cursor?: string,
    riderId?: string,
  ) {
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 200 ||
      !['open', 'matched', 'flagged'].includes(status) ||
      !['newest', 'oldest'].includes(sort)
    )
      fail(400, 'invalid_query', 'Invalid comparison filter, order or page size.');
    return this.tx(async (c) => {
      await this.admin(c, actor);
      const now = new Date(),
        ctx = JSON.stringify(['payment-comparisons', actor.userId, status, sort, riderId ?? null]);
      const page = await comparisonPage(
        c,
        status,
        sort === 'oldest',
        limit,
        cursor ? this.cursors.decode(cursor, ctx, now) : null,
        riderId,
      );
      return {
        items: page.items,
        nextCursor: page.last
          ? this.cursors.encode(page.last.cursor_time, page.last.id, ctx, now)
          : null,
      };
    });
  }
  async comparison(actor: Actor, id: string, kind: string) {
    return this.tx(async (c) => {
      await this.admin(c, actor);
      return getComparison(c, id, kind);
    });
  }
  async classify(actor: Actor, id: string, body: ComparisonDecision, key: string, token?: string) {
    return this.tx(async (c) => {
      await this.admin(c, actor, 'recordPaymentComparison');
      return recordComparison(c, actor.userId, id, body, key, token);
    });
  }
  async reviews(actor: Actor, limit = 50, cursor?: string) {
    // The reviewed list contract permits 200; maintenance batches still cap
    // at 100 through limitOf, so do not widen that shared worker limit.
    if (!Number.isInteger(limit) || limit < 1 || limit > 200)
      fail(400, 'invalid_limit', 'Limit must be between 1 and 200.');
    return this.tx(async (c) => {
      await this.admin(c, actor);
      const now = new Date(),
        ctx = `payment-reviews:${actor.userId}`,
        after = cursor ? this.cursors.decode(cursor, ctx, now) : null;
      const rows = (
        await c.query(
          `SELECT *,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM app.payment_reviews WHERE state='open' AND ($1::timestamptz IS NULL OR (created_at,id)<($1::timestamptz,$2::uuid))
    ORDER BY created_at DESC,id DESC LIMIT $3`,
          [after?.time ?? null, after?.id ?? null, limit + 1],
        )
      ).rows;
      const page = rows.slice(0, limit),
        last = page.at(-1);
      return {
        items: page.map((r) => this.review(r)),
        nextCursor:
          rows.length > limit && last
            ? this.cursors.encode(last.cursor_time, last.id, ctx, now)
            : null,
      };
    });
  }
  async decide(
    actor: Actor,
    id: string,
    body: { decision: 'resolved' | 'waived'; reason: string },
    key: string,
    ifMatch: string | undefined,
  ) {
    id = id.toLowerCase();
    if (
      !key ||
      key.length > 128 ||
      !['resolved', 'waived'].includes(body.decision) ||
      !body.reason?.trim() ||
      body.reason.length > 2000
    )
      fail(400, 'invalid_request', 'A decision, reason and idempotency key are required.');
    const keyHash = digest(key),
      input = digest(canonical(body));
    return this.tx(async (c) => {
      await this.admin(c, actor, 'resolvePaymentReview');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        JSON.stringify([actor.userId, id, keyHash]),
      ]);
      const row = (await c.query('SELECT * FROM app.payment_reviews WHERE id=$1 FOR UPDATE', [id]))
        .rows[0];
      if (!row) fail(404, 'not_found', 'Review not found.');
      const old = (
        await c.query(
          'SELECT * FROM app.payment_review_commands WHERE actor_user_id=$1 AND review_id=$2 AND key_hash=$3',
          [actor.userId, id, keyHash],
        )
      ).rows[0];
      if (old) {
        if (old.input_hash !== input)
          fail(409, 'idempotency_conflict', 'This key was used for different input.');
        if (old.response_body === null || Date.now() - old.created_at.getTime() >= 7 * 86400000)
          fail(409, 'idempotency_expired', 'Use a new request key.');
        return old.response_body;
      }
      if (!ifMatch) fail(428, 'precondition_required', 'An edit token is required.');
      if (ifMatch !== this.review(row).editToken)
        fail(412, 'precondition_failed', 'The review changed.');
      if (row.state !== 'open') fail(409, 'review_decided', 'This review already has a decision.');
      const updated = (
        await c.query(
          'UPDATE app.payment_reviews SET state=$2,decided_by=$3,decision_reason=$4 WHERE id=$1 RETURNING *',
          [id, body.decision, actor.userId, body.reason],
        )
      ).rows[0];
      const response = this.review(updated);
      await c.query(
        `INSERT INTO app.payment_review_commands(actor_user_id,review_id,key_hash,input_hash,decision,reason,response_body)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [actor.userId, id, keyHash, input, body.decision, body.reason, response],
      );
      return response;
    });
  }
}
