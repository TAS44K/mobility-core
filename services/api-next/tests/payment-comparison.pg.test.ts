import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { financePlanFixture } from './helpers/finance-plan-fixture.js';

test('OPS-FIN-COMPARE-01/02/03 charge, refund, missing evidence and decisions use the same owned reference', async (t) => {
  const f = await financePlanFixture(t),
    fixtures = await f.seedComparisons();
  const endpoint = '/v1/ops/payments/comparisons';
  const get = async (path: string) => {
    const r = await f.app.inject({ method: 'GET', url: path, headers: f.headers });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().data;
  };
  const open = await get(endpoint);
  const exact = open.find((r: any) => r.id === fixtures.exact.attempt.id),
    diff = open.find((r: any) => r.id === fixtures.different.attempt.id),
    missing = open.find((r: any) => r.id === fixtures.pending.attempt.id),
    requested = open.find((r: any) => r.kind === 'refund');
  assert.equal(exact.differenceMinor, 0);
  assert.equal(exact.providerReference, '70201');
  assert.equal(diff.differenceMinor, 2000);
  assert.equal(diff.providerReference, '70202');
  assert.equal(diff.recordedAmount.amountMinor, fixtures.different.cashDuePesewas);
  assert.equal(diff.providerAmount.amountMinor, fixtures.different.cashDuePesewas - 2000);
  assert.equal(missing.providerAmount, null);
  assert.equal(missing.differenceMinor, null);
  assert.equal(requested.recordedAmount.amountMinor, 1500);
  assert.equal(requested.providerAmount, null);
  assert.deepEqual(await get(endpoint + '?status=matched'), []);
  const ledger = async () => await get('/v1/ops/purchases');
  function status(rows: any[], id: string) {
    return rows.find((r) => r.id === id).ledgerStatus;
  }
  const before = await ledger();
  assert.equal(status(before, fixtures.exact.id), 'settled');
  assert.equal(status(before, fixtures.pending.id), 'pending');
  assert.equal(status(before, fixtures.different.id), null);
  assert.equal(status(before, fixtures.returned.id), 'settled');
  assert.equal(status(before, f.active.id), null);
  const decide = (row: any, decision: string, key: string, reason = 'Checked the signed receipt') =>
    f.app.inject({
      method: 'POST',
      url: endpoint + '/' + row.id + '/decisions',
      headers: { ...f.headers, 'idempotency-key': key, 'if-match': row.editToken },
      payload: { kind: row.kind, decision, reason },
    });
  assert.equal((await decide(missing, 'matched', randomUUID())).statusCode, 409);
  assert.equal((await decide(diff, 'matched', randomUUID())).statusCode, 409);
  const firstPage = await f.app.inject({
    method: 'GET',
    url: endpoint + '?status=open&sort=oldest&limit=1',
    headers: f.headers,
  });
  const firstCursor = firstPage.json().page.nextCursor;
  assert.ok(firstCursor);
  const secondPage = await get(endpoint + '?status=open&sort=oldest&limit=1&cursor=' + firstCursor);
  assert.notEqual(firstPage.json().data[0].id, secondPage[0].id);
  const wrongFilter = await f.app.inject({
    method: 'GET',
    url: endpoint + '?status=matched&sort=oldest&cursor=' + firstCursor,
    headers: f.headers,
  });
  assert.equal(wrongFilter.statusCode, 400);
  const ordinary = await f.ordinaryStaffHeaders();
  const denied = await f.app.inject({
    method: 'POST',
    url: endpoint + '/' + exact.id + '/decisions',
    headers: { ...ordinary, 'idempotency-key': randomUUID(), 'if-match': exact.editToken },
    payload: { kind: exact.kind, decision: 'matched', reason: 'Checked both receipts' },
  });
  assert.equal(denied.statusCode, 403);
  const totals = await fixtures.balance(),
    key = randomUUID(),
    first = await decide(exact, 'matched', key);
  assert.equal(first.statusCode, 200, first.body);
  assert.deepEqual((await decide(exact, 'matched', key)).json(), first.json());
  assert.equal((await decide(exact, 'flagged', key)).statusCode, 409);
  const concurrent = await Promise.all([
    decide(diff, 'flagged', randomUUID()),
    decide(diff, 'flagged', randomUUID()),
  ]);
  assert.deepEqual(concurrent.map((x) => x.statusCode).sort(), [200, 412]);
  assert.equal((await fixtures.comparisonDecisions()).length, 2);
  assert.deepEqual(await fixtures.balance(), totals);
  assert.equal((await get(endpoint + '?status=matched'))[0].id, exact.id);
  assert.equal((await get(endpoint + '?status=flagged'))[0].id, diff.id);
  assert.deepEqual(await get(endpoint + '?status=flagged&riderId=' + exact.riderId), []);
  await fixtures.processed();
  const fresh = await get(endpoint + '/' + requested.id + '?kind=refund');
  assert.equal(fresh.differenceMinor, 0);
  assert.equal(fresh.providerReference, 'paystack-refund-id:40501');
  assert.equal((await decide(requested, 'flagged', randomUUID())).statusCode, 412);
  await fixtures.external();
  const unrelated = (await get(endpoint)).find(
    (r: any) => r.providerReference === 'paystack-refund-id:40502',
  );
  assert.equal(unrelated.recordedAmount, null);
  assert.equal(unrelated.differenceMinor, null);
  assert.equal(status(await ledger(), fixtures.returned.id), 'refunded');
  assert.equal((await decide(fresh, 'matched', randomUUID())).statusCode, 200);
  const restricted = await f.app.inject({ method: 'GET', url: endpoint });
  assert.notEqual(restricted.statusCode, 200);
  await fixtures.charge(fixtures.exact, '70209', -100);
  const changed = await get(endpoint + '/' + exact.id + '?kind=charge');
  assert.equal(changed.status, 'open');
  assert.equal(changed.paymentStatus, 'conflicting_receipts');
  assert.equal(changed.differenceMinor, null);
});
