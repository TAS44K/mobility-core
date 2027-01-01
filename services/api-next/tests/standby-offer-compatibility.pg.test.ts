import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { inspectPurchase, passed } from '../scripts/verify-staging-offer.js';
import { PaystackEvidence } from '../src/payments/provider.js';
import { PaymentRecovery } from '../src/payments/recovery.js';
import { EmailAuth } from '../src/auth/email-auth.js';
import { hashToken, newRefresh } from '../src/auth/credentials.js';
import { AccountService } from '../src/account/service.js';
import { PushExpiredError, PushSendError, type PushSender } from '../src/notifications/fcm.js';
import { TransactionalEmail } from '../src/notifications/email.js';
import { EmailSendError, type EmailMessage } from '../src/notifications/resend.js';
import { RiderInbox } from '../src/notifications/inbox.js';
import { PushNotifications } from '../src/notifications/push.js';
import { offeredFixture } from './helpers/standby-offer-fixture.js';

test('The live Ops waitlist preserves the existing rider acceptance request', async (t) => {
  const f = await offeredFixture(t);
  await f.verify();
  const application = await f.join();
  const issued = await f.offer(application.id);
  const withdrawal = await f.call(
    'POST',
    '/v1/ops/standby/' + application.id + '/offers/withdraw',
    {
      who: 'ops',
      payload: { offerId: issued.offer.id },
    },
  );
  assert.equal(withdrawal.statusCode, 404);
  assert.equal(f.initialized(), 0);
  const key = randomUUID();
  const accepted = await f.accept(application.id, key);
  assert.equal(accepted.statusCode, 201, accepted.body);
  assert.equal((await f.accept(application.id, key)).statusCode, 201);
  assert.equal(f.initialized(), 1);
});

test('Historical offer data cannot charge a rider for ambiguous replacement terms', async (t) => {
  const f = await offeredFixture(t);
  await f.verify();
  const application = await f.join();
  const issued = await f.offer(application.id);
  await f.owner.query(
    `INSERT INTO app.standby_offers(application_id, state, expires_at, offer_key_hash)
     VALUES ($1, 'cancelled', clock_timestamp(), $2)`,
    [application.id, 'b'.repeat(64)],
  );
  const accepted = await f.accept(application.id);
  assert.equal(accepted.statusCode, 409, accepted.body);
  assert.equal(accepted.json().error.code, 'offer_unavailable');
  assert.equal(f.initialized(), 0);
  await f.owner.query("UPDATE app.standby_offers SET state='cancelled' WHERE id=$1", [
    issued.offer.id,
  ]);
  await f.owner.query("UPDATE app.standby_applications SET state='submitted' WHERE id=$1", [
    application.id,
  ]);
  const reissue = await f.call('POST', '/v1/ops/standby/' + application.id + '/offers', {
    who: 'ops',
    payload: f.offerInput,
  });
  assert.equal(reissue.statusCode, 409, reissue.body);
  assert.equal(reissue.json().error.code, 'standby_not_pending');
});

async function offerMailFixture(
  t: TestContext,
  { immediate = false, retry = false, staging = false } = {},
) {
  const sent: { message: EmailMessage; key: string }[] = [];
  const attempts: Promise<void>[] = [];
  let email!: TransactionalEmail;
  const f = await offeredFixture(t, false, (pool) => {
    email = new TransactionalEmail({
      pool,
      encryptionKey: randomBytes(32),
      staging,
      sender: {
        send: async (message, key) => {
          sent.push({ message, key });
          if (retry && sent.length === 1) throw new EmailSendError(true);
          return 'offer-provider-id';
        },
      },
    });
    return {
      queueOffer: (c, userId, offerId) => email.queueOffer(c, userId, offerId),
      ...(immediate
        ? {
            sendQueued: (id: string) => {
              const attempt = email.sendQueued(id);
              attempts.push(attempt);
              return attempt;
            },
          }
        : {}),
    };
  });
  await f.owner.query("UPDATE app.users SET email='rider@example.com' WHERE id=$1", [
    f.actor.userId,
  ]);
  await f.verify();
  const rows = async () =>
    (await f.owner.query("SELECT * FROM app.email_outbox WHERE kind='standby_offered'")).rows;
  return { ...f, email, attempts, sent, rows };
}

test('An offer without a push device sends one email after commit, even on replay', async (t) => {
  const f = await offerMailFixture(t, { immediate: true });
  const app = await f.join();
  const key = randomUUID();
  const { offer } = await f.offer(app.id, key);
  await Promise.all(f.attempts);
  await f.offer(app.id, key);
  assert.equal(f.attempts.length, 1);
  const rows = await f.rows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_id, offer.id);
  assert.equal(rows[0].state, 'accepted');
  assert.equal(rows[0].payload_ciphertext, null);
  assert.equal((await f.email.drain()).considered, 0);
  assert.equal(f.sent.length, 1);
  const { message } = f.sent[0]!;
  assert.equal(message.to, 'rider@example.com');
  assert.equal(message.subject, 'Your Trotxi plan offer is ready');
  for (const content of [message.text, message.html!]) {
    assert.match(content, /Notifications/);
    assert.match(content, /Ghana time/);
    const deadline = new Date(offer.expiresAt);
    const hour = deadline.getUTCHours();
    const time = `${hour % 12 || 12}:${String(deadline.getUTCMinutes()).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
    assert.ok(content.toLowerCase().includes(`${time} ghana time`));
    assert.doesNotMatch(content, /STAGING|paystack|GHS/i);
    assert.ok(!content.includes(offer.id) && !content.includes(app.id));
  }
});

test('An offer can still be issued without a confirmed contact email', async (t) => {
  const f = await offerMailFixture(t, { immediate: true });
  await f.owner.query('UPDATE app.users SET email=NULL WHERE id=$1', [f.actor.userId]);
  await f.owner.query(
    "INSERT INTO app.email_credentials(user_id,email) VALUES ($1,'pending@example.com')",
    [f.actor.userId],
  );
  const app = await f.join();
  await f.offer(app.id);
  assert.equal(f.attempts.length, 0);
  assert.equal((await f.rows()).length, 0);
  assert.equal(
    (
      await f.owner.query(
        "SELECT 1 FROM app.rider_notifications WHERE target_id=$1 AND kind='standby_offered'",
        [app.id],
      )
    ).rowCount,
    1,
  );
});

for (const state of ['unread', 'read', 'expired', 'old', 'withdrawn', 'already emailed']) {
  test(`Contact verification catches up only one eligible offer: ${state}`, async (t) => {
    const f = await offerMailFixture(t, { immediate: true });
    const user = f.actor.userId;
    if (state !== 'already emailed')
      await f.owner.query('UPDATE app.users SET email=NULL WHERE id=$1', [user]);
    const app = await f.join();
    const { offer } = await f.offer(app.id);
    await Promise.all(f.attempts);
    assert.equal(f.sent.length, state === 'already emailed' ? 1 : 0);
    if (state === 'withdrawn')
      assert.equal((await f.call('POST', `/v1/me/standby/${app.id}/withdraw`)).statusCode, 200);
    if (state === 'expired')
      await f.owner.query(`ALTER TABLE app.standby_offers DISABLE TRIGGER immutable_offer_terms;
        UPDATE app.standby_offers SET expires_at=clock_timestamp()-interval '1 minute';
        ALTER TABLE app.standby_offers ENABLE TRIGGER immutable_offer_terms`);
    if (state === 'read')
      await f.owner.query(
        'UPDATE app.rider_notifications SET read_at=clock_timestamp() WHERE source_id=$1',
        [offer.id],
      );
    if (state === 'old')
      await f.owner
        .query(`ALTER TABLE app.rider_notifications DISABLE TRIGGER protect_rider_notification;
        UPDATE app.rider_notifications SET created_at=clock_timestamp()-interval '24 hours' WHERE kind='standby_offered';
        ALTER TABLE app.rider_notifications ENABLE TRIGGER protect_rider_notification`);
    const token = newRefresh();
    await f.owner.query(
      "INSERT INTO app.email_credentials(user_id,email,password_hash) VALUES ($1,'rider@example.com',$2)",
      [user, randomUUID()],
    );
    await f.owner.query(
      `INSERT INTO app.email_auth_challenges(id,user_id,purpose,token_hash,credential_version,expires_at)
       VALUES ($1,$2,'contact',$3,1,clock_timestamp()+interval '10 minutes')`,
      [randomUUID(), user, hashToken(token)],
    );
    const send = f.email.sendQueued;
    f.email.sendQueued = (id) => {
      const attempt = send(id);
      f.attempts.push(attempt);
      return attempt;
    };
    const auth = new EmailAuth({
      pool: f.runtime,
      secret: randomBytes(32),
      mail: f.email,
      authorize: async () => assert.fail(),
      issue: async () => assert.fail(),
    });
    const confirm = () => auth.handle('confirmContactEmail', undefined, { token }, '127.0.0.1');
    await confirm();
    await Promise.all(f.attempts);
    await assert.rejects(confirm(), { code: 'invalid_email_link' });
    const expected = state === 'unread' || state === 'already emailed' ? 1 : 0;
    assert.equal(f.sent.length, expected);
    assert.equal((await f.rows()).length, expected);
    if (expected) {
      assert.equal(f.sent[0]!.message.to, 'rider@example.com');
      assert.equal((await f.rows())[0].source_id, offer.id);
    }
    assert.equal((await f.email.drain()).considered, 0);
  });
}

test('A rolled back offer never sends or leaves mail behind', async (t) => {
  const f = await offerMailFixture(t, { immediate: true });
  const app = await f.join();
  await f.owner.query(`
    CREATE FUNCTION app.reject_offer_mail() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'abort at commit'; END $$;
    CREATE CONSTRAINT TRIGGER reject_offer_mail AFTER INSERT ON app.email_outbox
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.reject_offer_mail();
  `);
  const result = await f.call('POST', `/v1/ops/standby/${app.id}/offers`, {
    who: 'ops',
    payload: f.offerInput,
  });
  assert.equal(result.statusCode, 500);
  assert.equal(f.attempts.length, 0);
  assert.equal((await f.rows()).length, 0);
  assert.equal(
    (await f.owner.query('SELECT 1 FROM app.standby_offers WHERE application_id=$1', [app.id]))
      .rowCount,
    0,
  );
});

test('Failed offer mail stays encrypted and retries with the same provider key', async (t) => {
  const f = await offerMailFixture(t, { immediate: true, retry: true, staging: true });
  const app = await f.join();
  await f.offer(app.id);
  await Promise.all(f.attempts);
  const [row] = await f.rows();
  assert.equal(row.state, 'pending');
  assert.ok(row.payload_ciphertext && !JSON.stringify(row).includes('rider@example.com'));
  await f.owner.query('UPDATE app.email_outbox SET next_attempt_at=clock_timestamp() WHERE id=$1', [
    row.id,
  ]);
  await Promise.all([f.email.drain(), f.email.drain()]);
  assert.equal(f.sent.length, 2);
  assert.equal(f.sent[0]!.key, f.sent[1]!.key);
  assert.match(f.sent[1]!.message.subject, /STAGING TEST/);
  assert.equal((await f.rows())[0].state, 'accepted');
});

for (const reason of ['withdrawn', 'expired', 'accepted', 'read', 'email changed']) {
  test(`Offer email cancels if ${reason} before dispatch`, async (t) => {
    const f = await offerMailFixture(t);
    const app = await f.join();
    const { offer } = await f.offer(app.id);
    if (reason === 'withdrawn')
      assert.equal((await f.call('POST', `/v1/me/standby/${app.id}/withdraw`)).statusCode, 200);
    if (reason === 'expired')
      await f.owner.query(`ALTER TABLE app.standby_offers DISABLE TRIGGER immutable_offer_terms;
        UPDATE app.standby_offers SET expires_at=clock_timestamp()-interval '1 minute';
        ALTER TABLE app.standby_offers ENABLE TRIGGER immutable_offer_terms`);
    if (reason === 'accepted') assert.equal((await f.accept(app.id)).statusCode, 201);
    if (reason === 'read')
      await f.owner.query(
        'UPDATE app.rider_notifications SET read_at=clock_timestamp() WHERE source_id=$1',
        [offer.id],
      );
    if (reason === 'email changed')
      await f.owner.query("UPDATE app.users SET email='changed@example.com' WHERE id=$1", [
        f.actor.userId,
      ]);
    assert.equal((await f.email.drain()).cancelled, 1);
    assert.equal(f.sent.length, 0);
    assert.equal((await f.rows())[0].payload_ciphertext, null);
  });
}

async function offerPushFixture(
  t: TestContext,
  options: { noDevice?: boolean; error?: PushSendError } = {},
) {
  const f = await offeredFixture(t);
  await f.verify();
  const deviceKey = Buffer.alloc(32, 2);
  const account = new AccountService({
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    deviceKey,
  });
  const register = (actor: typeof f.actor, token: string) =>
    account.handle(
      actor,
      'registerDevice',
      { platform: 'android', token },
      undefined,
      randomUUID(),
    );
  // Service alerts use device registration, independent of optional news and promotions.
  if (!options.noDevice) await register(f.actor, 'rider-device');
  await register(f.other, 'other-device');
  const application = await f.join();
  const key = randomUUID();
  const { offer } = await f.offer(application.id, key);
  const notices = await f.owner.query(
    `SELECT id FROM app.rider_notifications WHERE user_id=$1 AND kind='standby_offered'
       AND source_id=$2 AND target_type='standby' AND target_id=$3`,
    [f.actor.userId, offer.id, application.id],
  );
  assert.equal(notices.rowCount, 1);
  const noticeId = notices.rows[0].id;
  const calls: Parameters<PushSender['send']>[] = [];
  const push = new PushNotifications({
    pool: f.runtime,
    deviceKey,
    sender: {
      send: async (...args) => {
        calls.push(args);
        if (options.error) throw options.error;
        return 'mock-receipt';
      },
    },
  });
  return {
    ...f,
    register,
    application,
    key,
    offerId: offer.id,
    noticeId,
    calls,
    push,
  };
}

test('An offer replay and concurrent drains alert the registered rider once, using the owned inbox notice', async (t) => {
  const f = await offerPushFixture(t);
  await f.register(f.actor, 'late-device');
  assert.equal((await f.offer(f.application.id, f.key)).offer.id, f.offerId);
  const results = await Promise.all([f.push.drain(), f.push.drain()]);
  assert.equal(results[0].accepted + results[1].accepted, 1);
  assert.equal((await f.push.drain()).considered, 0);
  const deliveries = await f.owner.query(
    `SELECT id FROM app.push_deliveries WHERE user_id=$1 AND rider_notification_id=$2 AND state='accepted'`,
    [f.actor.userId, f.noticeId],
  );
  assert.equal(deliveries.rowCount, 1);
  assert.deepEqual(f.calls, [
    [
      'rider-device',
      deliveries.rows[0].id,
      f.noticeId,
      'inbox_update',
      new Date(f.offerInput.expiresAt),
    ],
  ]);
});

test('An offer expiring during provider authorization is cancelled without retrying or revoking the device', async (t) => {
  const f = await offerPushFixture(t, { error: new PushExpiredError() });
  const result = await f.push.drain();
  assert.equal(result.cancelled, 1);
  assert.equal(result.retried, 0);
  assert.equal(result.failed, 0);
  assert.equal((await f.push.drain()).considered, 0);
  assert.equal(f.calls.length, 1);
  const rows = await f.owner.query(
    `SELECT p.state,p.failure_code,d.revoked_at FROM app.push_deliveries p
       JOIN app.push_devices d ON d.id=p.device_id WHERE p.rider_notification_id=$1`,
    [f.noticeId],
  );
  assert.deepEqual(rows.rows, [{ state: 'cancelled', failure_code: 'expired', revoked_at: null }]);
});

for (const reason of [
  'no device',
  'withdrawn',
  'expired',
  'accepted',
  'ambiguous',
  'transferred',
  'revoked',
  'read',
]) {
  const retry = ['expired', 'transferred', 'revoked', 'read'].includes(reason);
  test(`Offer push skips ${reason} before ${retry ? 'retry' : 'dispatch'}`, async (t) => {
    const f = await offerPushFixture(t, {
      noDevice: reason === 'no device',
      error: retry ? new PushSendError(true) : undefined,
    });
    if (retry) {
      assert.equal((await f.push.drain()).retried, 1);
      await f.owner.query(
        'UPDATE app.push_deliveries SET next_attempt_at=clock_timestamp() WHERE rider_notification_id=$1',
        [f.noticeId],
      );
    }
    if (reason === 'expired') {
      // Age the otherwise immutable terms only in this isolated test database.
      await f.owner.query(`ALTER TABLE app.standby_offers DISABLE TRIGGER immutable_offer_terms;
        UPDATE app.standby_offers SET expires_at=clock_timestamp()-interval '1 minute';
        ALTER TABLE app.standby_offers ENABLE TRIGGER immutable_offer_terms`);
    } else if (reason === 'withdrawn') {
      const result = await f.call('POST', `/v1/me/standby/${f.application.id}/withdraw`);
      assert.equal(result.statusCode, 200, result.body);
    } else if (reason === 'accepted') {
      assert.equal((await f.accept(f.application.id)).statusCode, 201);
    } else if (reason === 'ambiguous') {
      await f.owner.query(
        `INSERT INTO app.standby_offers(application_id,state,expires_at,offer_key_hash)
           VALUES($1,'cancelled',clock_timestamp(),$2)`,
        [f.application.id, 'b'.repeat(64)],
      );
    } else if (reason === 'transferred') {
      await f.register(f.other, 'rider-device');
    } else if (reason === 'revoked') {
      await f.owner.query(
        'UPDATE app.push_devices SET revoked_at=clock_timestamp(),token_ciphertext=NULL WHERE user_id=$1',
        [f.actor.userId],
      );
    } else if (reason === 'read') {
      const inbox = new RiderInbox({
        pool: f.runtime,
        authorizeSession: f.dependencies.authorizeSession,
        cursorSecret: Buffer.alloc(32, 11),
      });
      await inbox.markRead(f.actor, f.noticeId);
    }
    const result = await f.push.drain();
    if (retry) assert.equal(result.cancelled, 1);
    assert.equal(result.accepted, 0);
    assert.equal(f.calls.length, retry ? 1 : 0);
  });
}

for (const withDevice of [true, false]) {
  test(`Staging proof checks a paid offer and replay with device registration ${withDevice}`, async (t) => {
    const f = await offerPushFixture(t, { noDevice: !withDevice });
    assert.equal((await f.push.drain()).accepted, withDevice ? 1 : 0);
    const acceptance = await f.accept(f.application.id);
    assert.equal(acceptance.statusCode, 201);
    const purchase = acceptance.json().data.id;
    const check = () => inspectPurchase(f.runtime, purchase, new Date(0));
    assert.equal(passed(await check(), false), false);
    await assert.rejects(inspectPurchase(f.runtime, randomUUID(), new Date(0)), /No matching/);
    const row = await f.owner.query(
      'SELECT reference,amount_pesewas FROM app.payment_attempts WHERE purchase_id=$1',
      [purchase],
    );
    const secret = 'sk_test_' + randomBytes(24).toString('hex');
    const recovery = new PaymentRecovery({
      pool: f.runtime,
      provider: new PaystackEvidence(secret, randomBytes(32), async () =>
        assert.fail('unexpected provider call'),
      ),
      foundation: f.financial,
      authorizeSession: f.dependencies.authorizeSession,
      cursorSecret: randomBytes(32),
      reversePeriod: f.membership.reversePeriod,
      settleOnReceipt: withDevice,
    });
    const raw = Buffer.from(
      JSON.stringify({
        event: 'charge.success',
        data: {
          id: '90101',
          reference: row.rows[0].reference,
          domain: 'test',
          currency: 'GHS',
          amount: row.rows[0].amount_pesewas,
          status: 'success',
          paid_at: new Date().toISOString(),
          channel: 'card',
          fees: 0,
        },
      }),
    );
    const signature = createHmac('sha512', secret).update(raw).digest('hex');
    await assert.rejects(recovery.acceptWebhook(Buffer.concat([raw, Buffer.from(' ')]), signature));
    await Promise.all([
      recovery.acceptWebhook(raw, signature),
      recovery.acceptWebhook(raw, signature),
    ]);
    await recovery.settled();
    await recovery.processInbox();
    assert.equal((await recovery.processInbox()).considered, 0);
    const evidence = await check();
    assert.deepEqual(evidence, { offer: true, webhook: true, coverage: true, push: withDevice });
    assert.equal(passed(evidence, true), withDevice);
    assert.equal(passed(evidence, false), true);
    await assert.rejects(
      inspectPurchase(f.runtime, purchase, new Date(Date.now() + 60000)),
      /No matching/,
    );
  });
}

const routePrefs = {
  origin: '  Okponglo ',
  destination: 'Circle   Overhead',
  plan: 'monthly',
  travelDays: [5, 3, 1],
  outboundTime: '07:00',
  returnTime: '17:00',
  notes: 'Near the station',
};
const interestUrl = '/v1/me/route-interests';
const opsInterestUrl = '/v1/ops/route-interests';

test('Route interest is owner scoped, deduplicated, withdrawable and erased with the account', async (t) => {
  const f = await offeredFixture(t);
  const key = randomUUID();
  const submit = (payload = routePrefs) => f.call('POST', interestUrl, { key, payload });
  assert.equal((await submit()).statusCode, 409);
  await f.verify();
  assert.equal((await submit({ ...routePrefs, destination: 'okponglo' })).statusCode, 400);
  assert.equal((await submit({ ...routePrefs, travelDays: [1, 1] })).statusCode, 400);
  const first = await submit();
  assert.equal(first.statusCode, 201, first.body);
  const request = first.json().data;
  assert.deepEqual(request.preferences.travelDays, [1, 3, 5]);
  assert.equal(request.preferences.destination, 'Circle Overhead');
  assert.equal((await submit()).json().data.id, request.id);
  assert.equal((await submit({ ...routePrefs, destination: 'Osu' })).statusCode, 409);
  assert.equal(
    (await f.call('POST', interestUrl, { payload: { ...routePrefs, origin: 'OKPONGLO' } }))
      .statusCode,
    409,
  );
  assert.equal((await f.call('GET', interestUrl)).json().data.length, 1);
  assert.equal((await f.call('GET', interestUrl, { who: 'other' })).json().data.length, 0);
  assert.notEqual((await f.call('GET', opsInterestUrl)).statusCode, 200);
  const withdraw = interestUrl + '/' + request.id + '/withdraw';
  assert.equal((await f.call('POST', withdraw, { who: 'other' })).statusCode, 404);
  assert.equal((await f.call('POST', withdraw)).json().data.state, 'withdrawn');
  assert.equal((await f.call('POST', withdraw)).statusCode, 200);
  assert.deepEqual((await f.call('GET', opsInterestUrl, { who: 'ops' })).json().data, []);
  await f.owner.query('UPDATE app.users SET deleted_at=now() WHERE id=$1', [f.actor.userId]);
  assert.deepEqual(
    (await f.owner.query('SELECT preferences FROM app.route_interests WHERE id=$1', [request.id]))
      .rows[0].preferences,
    {},
  );
});

test('Route demand becomes an ordinary priced offer atomically without charging the rider', async (t) => {
  const f = await offerMailFixture(t);
  const response = await f.call('POST', interestUrl, { payload: routePrefs });
  assert.equal(response.statusCode, 201, response.body);
  const id = response.json().data.id;
  const list = () => f.call('GET', opsInterestUrl, { who: 'ops' });
  assert.equal((await list()).json().data[0].id, id);
  const key = randomUUID();
  const payload = {
    routeId: f.input.routeId,
    legs: f.input.legs,
    offer: { ...f.offerInput, reason: 'Route requested by rider' },
  };
  const send = (body = payload) =>
    f.call('POST', opsInterestUrl + '/' + id + '/offers', { who: 'ops', key, payload: body });
  assert.equal((await send({ ...payload, routeId: randomUUID() })).statusCode, 409);
  assert.equal(
    (await send({ ...payload, offer: { ...payload.offer, coverageEnd: f.start } })).statusCode,
    400,
  );
  assert.equal((await list()).json().data.length, 1);
  assert.deepEqual((await f.call('GET', '/v1/me/standby')).json().data, []);
  const sent = await send();
  assert.equal(sent.statusCode, 201, sent.body);
  assert.equal(sent.json().data.state, 'offered');
  assert.equal(sent.json().data.selection.useCredit, false);
  assert.equal(sent.json().data.id, id);
  assert.deepEqual((await send()).json().data, sent.json().data);
  assert.equal((await f.rows()).length, 1);
  assert.equal((await f.rows())[0].source_id, sent.json().data.offer.id);
  assert.equal((await send({ ...payload, routeId: randomUUID() })).statusCode, 409);
  assert.equal((await f.call('POST', interestUrl + '/' + id + '/withdraw')).statusCode, 409);
  assert.equal((await list()).json().data.length, 0);
  assert.equal((await f.call('GET', '/v1/me/standby')).json().data[0].id, id);
  assert.equal(
    (
      await f.owner.query(
        "SELECT 1 FROM app.rider_notifications WHERE target_id=$1 AND kind='standby_offered'",
        [id],
      )
    ).rowCount,
    1,
  );
  assert.equal(f.initialized(), 0);
  const accepted = await f.accept(id);
  assert.equal(accepted.statusCode, 201, accepted.body);
});

async function expireOffer(f: Awaited<ReturnType<typeof offerMailFixture>>) {
  await f.owner.query(`ALTER TABLE app.standby_offers DISABLE TRIGGER immutable_offer_terms;
    UPDATE app.standby_offers SET expires_at=clock_timestamp()-interval '1 minute';
    ALTER TABLE app.standby_offers ENABLE TRIGGER immutable_offer_terms`);
}

test('Expired offer can be replaced once with fresh consent and a replayable receipt', async (t) => {
  const f = await offerMailFixture(t);
  const app = await f.join();
  const originalKey = randomUUID();
  const first = await f.offer(app.id, originalKey);
  const send = (payload = f.offerInput, key = randomUUID()) =>
    f.call('POST', '/v1/ops/standby/' + app.id + '/offers', { who: 'ops', payload, key });
  assert.equal((await send()).statusCode, 409);
  await expireOffer(f);
  assert.equal((await send({ ...f.offerInput, coverageEnd: f.start })).statusCode, 400);
  assert.equal((await f.call('GET', '/v1/me/standby')).json().data[0].state, 'offered');
  const key = randomUUID();
  const replacement = { ...f.offerInput, price: { amountMinor: 8200, currency: 'GHS' } };
  const [one, two] = await Promise.all([
    f.offer(app.id, key, replacement),
    f.offer(app.id, key, replacement),
  ]);
  assert.deepEqual(two, one);
  assert.notEqual(one.id, app.id);
  assert.notEqual(one.offer.id, first.offer.id);
  assert.deepEqual(one.selection, first.selection);
  assert.deepEqual(one.travelDays, first.travelDays);
  assert.equal(one.offer.terms.price.amountMinor, 8200);
  assert.deepEqual(await f.offer(app.id, originalKey), first);
  assert.equal((await send(f.offerInput, key)).json().error.code, 'idempotency_conflict');
  assert.equal((await send()).statusCode, 409);
  assert.equal((await f.rows()).length, 2);
  assert.equal(
    (
      await f.owner.query(
        "SELECT 1 FROM app.standby_events WHERE application_id=$1 AND offer_id=$2 AND action='withdraw_offer'",
        [app.id, first.offer.id],
      )
    ).rowCount,
    1,
  );
  assert.equal((await f.accept(app.id)).statusCode, 409);
  assert.equal(f.initialized(), 0);
  assert.equal((await f.accept(one.id)).statusCode, 201);
  assert.equal(f.initialized(), 1);
});

test('Expired standby offer only gives way when a new route match succeeds', async (t) => {
  const f = await offerMailFixture(t);
  const old = await f.join();
  await f.offer(old.id);
  const interest = (await f.call('POST', interestUrl, { payload: routePrefs })).json().data;
  const payload = {
    routeId: f.input.routeId,
    legs: f.input.legs,
    offer: { ...f.offerInput, reason: 'Match new route' },
  };
  const send = (body = payload) =>
    f.call('POST', opsInterestUrl + '/' + interest.id + '/offers', { who: 'ops', payload: body });
  assert.equal((await send()).json().error.code, 'standby_already_joined');
  await expireOffer(f);
  assert.equal((await send({ ...payload, routeId: randomUUID() })).statusCode, 409);
  const list = async () => (await f.call('GET', '/v1/me/standby')).json().data;
  assert.equal((await list())[0].state, 'offered');
  const result = await send();
  assert.equal(result.statusCode, 201, result.body);
  assert.equal(result.json().data.id, interest.id);
  const [current, previous] = await list();
  assert.equal(current.state, 'offered');
  assert.equal(previous.state, 'withdrawn');
  assert.equal(previous.offer.state, 'cancelled');
  assert.equal((await f.accept(old.id)).statusCode, 409);
  assert.equal(f.initialized(), 0);
});

test('Active checkout cannot be replaced by sending another offer', async (t) => {
  const f = await offerMailFixture(t);
  const app = await f.join();
  await f.offer(app.id);
  assert.equal((await f.accept(app.id)).statusCode, 201);
  await expireOffer(f);
  const result = await f.call('POST', '/v1/ops/standby/' + app.id + '/offers', {
    who: 'ops',
    payload: f.offerInput,
  });
  assert.equal(result.statusCode, 409);
  assert.equal((await f.rows()).length, 1);
  assert.equal(f.initialized(), 1);
});
