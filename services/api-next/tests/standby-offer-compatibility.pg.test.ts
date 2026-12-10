import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
