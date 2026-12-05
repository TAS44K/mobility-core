import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { offeredFixture } from './helpers/standby-offer-fixture.js';

test('OPS-RIDER-OFFER-01 withdrawal applies to one outstanding offer and preserves the original queue request', async (t) => {
  const f = await offeredFixture(t);
  await f.verify();
  const application = await f.join();
  const key = randomUUID();
  const first = await f.offer(application.id, key);
  const path = '/v1/ops/standby/' + application.id + '/offers/withdraw';
  const withdraw = (offerId: string, who = 'ops') =>
    f.call('POST', path, { who, client: 'ops', payload: { offerId } });
  const paid = async () =>
    Number((await f.owner.query('SELECT count(*) FROM app.purchases')).rows[0].count);
  const notices = async () =>
    Number((await f.owner.query('SELECT count(*) FROM app.rider_notifications')).rows[0].count);
  const countBefore = await notices();
  const paidBefore = await paid();
  assert.equal((await withdraw(first.offer.id, 'rider')).statusCode, 403);
  assert.equal((await withdraw(randomUUID())).statusCode, 404);
  const ok = await withdraw(first.offer.id);
  assert.equal(ok.statusCode, 204, ok.body);
  assert.equal((await withdraw(first.offer.id)).statusCode, 204);
  const page = await f.call('GET', '/v1/me/standby');
  assert.equal(page.statusCode, 200, page.body);
  const [kept] = page.json().data;
  assert.deepEqual(
    [kept.id, kept.state, kept.createdAt, kept.offer.id, kept.offer.state],
    [application.id, 'submitted', application.createdAt, first.offer.id, 'cancelled'],
  );
  assert.deepEqual(kept.selection, application.selection);
  assert.equal(await notices(), countBefore);
  assert.equal(await paid(), paidBefore);
  assert.equal(f.initialized(), 0);
  const second = await f.offer(application.id);
  assert.notEqual(second.offer.id, first.offer.id);
  const replay = await f.offer(application.id, key);
  assert.equal(replay.offer.id, first.offer.id);
  assert.equal((await withdraw(first.offer.id)).statusCode, 204);
  const after = await f.call('GET', '/v1/ops/standby?state=offered', { who: 'ops' });
  assert.equal(after.json().data.length, 1);
  assert.equal(after.json().data[0].offer.id, second.offer.id);
  assert.equal(after.json().routeDemand[0].requests, 1);
  const accept = '/v1/me/standby/' + application.id + '/accept';
  assert.equal(
    (await f.call('POST', accept, { match: '"' + first.offer.id + '"' })).statusCode,
    412,
  );
  assert.equal((await f.call('POST', accept)).statusCode, 428);
  assert.equal(f.initialized(), 0);
  const accepted = await f.call('POST', accept, { match: '"' + second.offer.id + '"' });
  assert.equal(accepted.statusCode, 201, accepted.body);
  assert.equal((await withdraw(second.offer.id)).statusCode, 409);
  assert.equal(f.initialized(), 1);
  const events = await f.owner.query(
    "SELECT offer_id,actor_user_id FROM app.standby_events WHERE application_id=$1 AND action='withdraw_offer'",
    [application.id],
  );
  assert.deepEqual(events.rows, [{ offer_id: first.offer.id, actor_user_id: f.adminId }]);
});

test('OPS-RIDER-OFFER-02 concurrent withdrawal and rider acceptance have a single winner', async (t) => {
  const f = await offeredFixture(t);
  await f.verify();
  const a = await f.join();
  const issued = await f.offer(a.id);
  const [withdraw, accept] = await Promise.all([
    f.call('POST', '/v1/ops/standby/' + a.id + '/offers/withdraw', {
      who: 'ops',
      payload: { offerId: issued.offer.id },
    }),
    f.call('POST', '/v1/me/standby/' + a.id + '/accept', { match: '"' + issued.offer.id + '"' }),
  ]);
  assert.ok(
    (withdraw.statusCode === 204 && accept.statusCode === 409) ||
      (withdraw.statusCode === 409 && accept.statusCode === 201),
    JSON.stringify([
      [withdraw.statusCode, withdraw.body],
      [accept.statusCode, accept.body],
    ]),
  );
  const [row] = (await f.call('GET', '/v1/me/standby')).json().data;
  assert.equal(row.state, withdraw.statusCode === 204 ? 'submitted' : 'checkout_open');
  assert.equal(f.initialized(), withdraw.statusCode === 204 ? 0 : 1);
});
