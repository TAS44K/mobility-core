import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { accessTokens } from '../../src/auth/credentials.js';
import { createReplacementApp } from '../../src/http/replacement.js';
import { Purchases } from '../../src/payments/purchases.js';
import { PaymentRecovery } from '../../src/payments/recovery.js';
import { PaystackEvidence } from '../../src/payments/provider.js';
import { RefundInitiation } from '../../src/payments/refunds.js';
import { setup } from './financial-fixture.js';

export async function financePlanFixture(t: TestContext, createEnding = true) {
  const f = await setup(t);
  const at = new Date(Date.now() - 12 * 3600_000);
  await f.owner.query('UPDATE app.users SET display_name=$2 WHERE id=$1', [
    f.actor.userId,
    'Fixture Alpha',
  ]);
  await f.owner.query('UPDATE app.users SET display_name=$2 WHERE id=$1', [
    f.other.userId,
    'Fixture Delta',
  ]);
  await f.owner.query(
    "INSERT INTO app.users(role,display_name) VALUES ('commuter','Fixture Empty')",
  );
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const active = await f.buy(randomUUID(), at, f.actor);
  const ended = await f.buy(randomUUID(), at, f.other);
  await f.service.fulfill(f.settle(active, at));
  await f.service.fulfill(f.settle(ended, at));
  const period = await f.period(active.id);
  const endedPeriod = await f.period(ended.id);
  const endMembership = () =>
    f.owner.query(
      "UPDATE app.memberships SET lifecycle='ended',ended_at=now() WHERE user_id=$1 AND lifecycle='open'",
      [f.other.userId],
    );
  if (createEnding) await endMembership();
  const cursorSecret = randomBytes(32);
  const access = {
    secret: randomBytes(32),
    issuer: 'finance-review',
    audience: 'review',
    ttlSeconds: 900,
  };
  const secret = 'sk_test_' + randomBytes(20).toString('hex');
  let recovery!: PaymentRecovery;
  let simulatedRefundId: string | null = null;
  const app = await createReplacementApp({
    pool: f.runtime,
    cursorSecret,
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
    credentialReplayKey: randomBytes(32),
    identity: {
      access,
      pinSecret: randomBytes(32).toString('hex'),
      refreshTtlDays: 1,
      shiftTtlHours: 1,
    },
    boarding: { proofKey: randomBytes(32), avatarUrl: async () => null },
    compose: ({ authorizeSession }) => ({
      payments: (recovery = new PaymentRecovery({
        pool: f.runtime,
        authorizeSession,
        cursorSecret,
        foundation: f.service,
        provider: new PaystackEvidence(secret, randomBytes(32), async () => {
          throw Error('Provider requests are disabled in this fixture');
        }),
        reversePeriod: async () => {
          throw Error('Period reversals are outside this fixture');
        },
      })),
      purchases: new Purchases({
        pool: f.runtime,
        authorizeSession,
        cursorSecret,
        financial: f.service,
      }),
      refunds: new RefundInitiation({
        pool: f.runtime,
        authorizeSession,
        environment: 'test',
        initiate: async () => {
          if (simulatedRefundId) return simulatedRefundId;
          throw Error('Read-only finance fixture');
        },
      }),
    }),
    coordinateReservations: async () => {
      throw Error('Read-only finance fixture');
    },
  });
  t.after(() => app.close());
  async function signStaff(userId: string) {
    const {
      rows: [s],
    } = await f.owner.query(
      "INSERT INTO app.auth_sessions(user_id,expires_at,admin_verified_at,admin_passkey_authenticated_at) VALUES ($1,now()+interval '1 hour',now(),now()) RETURNING id",
      [userId],
    );
    return await accessTokens(access).sign(
      { userId, sessionId: s.id },
      'admin',
      new Date(),
      new Date(Date.now() + 900000),
    );
  }
  const staffToken = await signStaff(f.adminId);
  const seedOpenReviews = async (count: number) => {
    const result = await f.owner.query<{ id: string; purchase_id: string }>(
      `WITH input AS (
         SELECT seq,gen_random_uuid() AS event_id,
                CASE WHEN seq=$1 THEN $3::uuid ELSE $2::uuid END AS purchase_id
         FROM generate_series(1,$1::int) AS seq
       ), events AS (
         INSERT INTO app.payment_events(id,purchase_id,environment,source,payload_hash,ciphertext,state,reason,processed_at)
         SELECT event_id,purchase_id,'test','verify',md5(event_id::text)||md5(seq::text),
                decode(repeat('00',32),'hex'),'quarantined','provider_conflict',now()
         FROM input RETURNING id
       )
       INSERT INTO app.payment_reviews(purchase_id,kind,reason,amount_pesewas,event_id,created_at)
       SELECT i.purchase_id,'manual_review','provider_conflict',i.seq * 100,e.id,
              now() - i.seq * interval '1 second'
       FROM input i JOIN events e ON e.id=i.event_id RETURNING id,purchase_id`,
      [count, active.id, ended.id],
    );
    return result.rows;
  };
  const decisionsFor = async (id: string) => {
    const r = await f.owner.query(
      'SELECT decision FROM app.payment_review_commands WHERE review_id=$1',
      [id],
    );
    return r.rows.map((row) => row.decision);
  };
  const headers = {
    authorization: 'Bearer ' + staffToken,
    'x-trotxi-client': 'ops',
    'x-trotxi-build': '1',
  };
  async function seedComparisons() {
    const buy = async (displayName: string) => {
      const user = (
        await f.owner.query(
          "INSERT INTO app.users(role,display_name) VALUES ('commuter',$1) RETURNING id",
          [displayName],
        )
      ).rows[0].id;
      await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [user]);
      return f.buy(randomUUID(), at, { userId: user, sessionId: user });
    };
    const exact = await buy('Fixture Harmony'),
      different = await buy('Fixture Difference'),
      pending = await buy('Fixture Pending'),
      returned = await buy('Fixture Return');
    const send = async (event: string, data: Record<string, unknown>) => {
      const raw = JSON.stringify({ event, data: { domain: 'test', currency: 'GHS', ...data } });
      const result = await app.inject({
        method: 'POST',
        url: '/webhooks/paystack',
        payload: raw,
        headers: {
          'content-type': 'application/json',
          'x-paystack-signature': createHmac('sha512', secret).update(raw).digest('hex'),
        },
      });
      if (result.statusCode !== 200 && result.statusCode !== 202) throw Error(result.body);
      return recovery.processInbox();
    };
    const charge = (item: typeof exact, id: string, offset = 0) =>
      send('charge.success', {
        id,
        reference: item.attempt.reference,
        amount: item.cashDuePesewas + offset,
        status: 'success',
        paid_at: at.toISOString(),
      });
    await charge(exact, '70201');
    await charge(different, '70202', -2000);
    await charge(returned, '70204');
    const refund = (id: string, state: string, amount: number) =>
      send('refund.' + state, {
        id,
        transaction_reference: returned.attempt.reference,
        amount,
        status: state,
      });
    simulatedRefundId = '40501';
    const requested = await app.inject({
      method: 'POST',
      url: '/v1/ops/purchases/' + returned.id + '/refunds',
      headers: { ...headers, 'idempotency-key': randomUUID() },
      payload: {
        amount: { amountMinor: 1500, currency: 'GHS' },
        reason: 'Isolated partial refund',
      },
    });
    simulatedRefundId = null;
    if (requested.statusCode !== 202) throw Error(requested.body);
    await refund('40501', 'pending', 1500);
    const processed = () => refund('40501', 'processed', 1500);
    const external = () => refund('40502', 'processed', 1500);
    const balance = async () =>
      (
        await f.owner.query(`SELECT (SELECT count(*) FROM app.payment_collections) AS collections,
      (SELECT count(*) FROM app.payment_refunds) AS refunds,(SELECT count(*) FROM app.billing_periods) AS periods,
      (SELECT count(*) FROM app.payment_reversals) AS reversals,(SELECT coalesce(sum(delta_pesewas),0) FROM app.credit_entries) AS credit,
      (SELECT coalesce(sum(delta_rides),0) FROM app.ride_entries) AS rides`)
      ).rows[0];
    const comparisonDecisions = async () =>
      (
        await f.owner.query(
          'SELECT kind,decision,reason FROM app.payment_comparison_decisions ORDER BY created_at',
        )
      ).rows;
    return {
      exact,
      different,
      pending,
      returned,
      processed,
      external,
      charge,
      balance,
      comparisonDecisions,
    };
  }
  return {
    ordinaryStaffHeaders: async () => {
      const id = (await f.owner.query("INSERT INTO app.users(role) VALUES ('admin') RETURNING id"))
        .rows[0].id;
      return { ...headers, authorization: 'Bearer ' + (await signStaff(id)) };
    },
    seedOpenReviews,
    seedComparisons,
    headers,
    decisionsFor,
    app,
    adminId: f.adminId,
    staffToken,
    active,
    ended,
    period,
    endedPeriod,
    endMembership,
    activeRider: f.actor.userId,
    endedRider: f.other.userId,
  };
}
