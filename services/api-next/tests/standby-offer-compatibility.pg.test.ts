import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AccountService } from '../src/account/service.js';
import { PushExpiredError, PushSendError, type PushSender } from '../src/notifications/fcm.js';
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
