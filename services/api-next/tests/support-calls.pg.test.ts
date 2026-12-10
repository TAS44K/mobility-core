import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { phoneIdentity } from '../src/auth/phone-otp.js';
import { supportFixture } from './helpers/support-case-fixture.js';

// Generated for the isolated database only. Tests never open a dial URI or instantiate a call provider.
const syntheticPhone = (line: number) =>
  ['+233', '20', '00000', String(line).padStart(2, '0')].join('');
const read = (r: { statusCode: number; body: string; json(): any }, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json().data;
};
async function callsFixture(t: TestContext) {
  const key = randomBytes(32),
    f = await supportFixture(t, key),
    list = '/v1/ops/support-cases';
  async function start(personId: string, relatedCaseId: string | null = null) {
    const row = read(
      await f.call('POST', list, 'owner', { ...f.newCase, personId, relatedCaseId }),
      201,
    );
    const path = list + '/' + row.id;
    const claim = read(await f.call('POST', path + '/claim', 'owner', undefined, row.editToken));
    const contacts = async () => read(await f.call('GET', path + '/call-contacts')).contacts;
    const history = async () => read(await f.call('GET', path + '/calls'));
    return { id: row.id, path, editToken: claim.editToken, contacts, history };
  }
  const bind = async (phone: string) => {
    await f.owner.query('UPDATE app.users SET phone=$2 WHERE id=$1', [f.people.rider, phone]);
    await f.owner.query(
      `INSERT INTO app.commuter_phone_verifications(user_id,phone_hash,last_four,method,verified_at) VALUES ($1,$2,$3,'phone_sign_in',clock_timestamp())
      ON CONFLICT(user_id) DO UPDATE SET phone_hash=EXCLUDED.phone_hash,last_four=EXCLUDED.last_four,revoked_at=NULL`,
      [f.people.rider, phoneIdentity(phone, key).phoneHash, phone.slice(-4)],
    );
  };
  const driverId = (
    await f.owner.query(
      "INSERT INTO app.users(role,display_name) VALUES('driver','Fixture captain') RETURNING id",
    )
  ).rows[0].id;
  await f.owner.query('INSERT INTO app.drivers(user_id,name,phone) VALUES($1,$2,$3)', [
    driverId,
    'Fixture captain',
    syntheticPhone(3),
  ]);
  return { ...f, driverId, start, bind, key };
}
const report = (contact: any, outcome = 'ended') => ({
  participantKind: contact.kind,
  personId: contact.personId,
  contactToken: contact.contactToken,
  outcome,
  occurredAt: null as string | null,
  durationSeconds: null as number | null,
});

test('OPS-SUPPORT-CALL-01 selects an explicitly linked participant and matches the verified full rider phone', async (t) => {
  const f = await callsFixture(t),
    c = await f.start(f.people.rider!);
  const get = async () => (await c.contacts())[0];
  const initial = await c.contacts();
  assert.deepEqual(
    initial.map((p: any) => p.kind),
    ['rider', 'driver', 'liaison'],
  );
  assert.equal(initial[0].personId, f.people.rider);
  assert.equal(initial[0].unavailableReason, 'phone_unavailable');
  assert.ok(
    initial.slice(1).every((p: any) => p.personId === null && p.unavailableReason === 'not_linked'),
  );
  read(await f.call('GET', c.path + '/call-contacts', 'rider'), 403);
  await f.bind(syntheticPhone(1));
  const valid = await get();
  assert.equal(valid.phone, syntheticPhone(1));
  assert.equal(valid.source, 'verified_rider_phone');
  assert.equal(valid.contactToken.length, 64);
  assert.deepEqual(await c.history(), []);
  const sameSuffix = syntheticPhone(1).replace('+23320', '+23350');
  await f.owner.query('UPDATE app.users SET phone=$2 WHERE id=$1', [f.people.rider, sameSuffix]);
  assert.equal((await get()).phone, null);
  read(await f.call('POST', c.path + '/calls', 'owner', report(valid), c.editToken), 409);
  await f.bind(syntheticPhone(1));
  await f.owner.query(
    'INSERT INTO app.phone_verification_reviews(user_id,phone_hash) VALUES($1,$2)',
    [f.people.rider, phoneIdentity(sameSuffix, f.key).phoneHash],
  );
  assert.equal((await get()).contactToken, null);
  await f.owner.query(
    'UPDATE app.phone_verification_reviews SET closed_at=clock_timestamp() WHERE user_id=$1',
    [f.people.rider],
  );
  await f.owner.query(
    'UPDATE app.commuter_phone_verifications SET revoked_at=clock_timestamp(),phone_hash=NULL,last_four=NULL WHERE user_id=$1',
    [f.people.rider],
  );
  assert.equal((await get()).source, null);
  assert.deepEqual(await c.history(), []);
  const driver = await f.start(f.driverId),
    dc = await driver.contacts();
  assert.equal(dc[0].unavailableReason, 'not_linked');
  assert.equal(dc[1].personId, f.driverId);
  assert.equal(dc[1].phone, syntheticPhone(3));
  assert.equal(dc[1].source, 'driver_directory');
  assert.equal(dc[2].phone, null);
  await f.owner.query('UPDATE app.drivers SET archived_at=clock_timestamp() WHERE user_id=$1', [
    f.driverId,
  ]);
  read(await f.call('POST', driver.path + '/calls', 'owner', report(dc[1]), driver.editToken), 409);
  assert.equal((await driver.contacts())[1].phone, null);
});

test('OPS-SUPPORT-CALL-02 staff-reported outcomes and history distinguish a measured zero from unreported timing', async (t) => {
  const f = await callsFixture(t);
  await f.bind(syntheticPhone(4));
  const c = await f.start(f.people.rider!),
    linked = (await c.contacts())[0];
  const input = report(linked);
  read(await f.call('POST', c.path + '/calls', 'staff', input, c.editToken), 403);
  const future = { ...input, occurredAt: new Date(Date.now() + 86400000).toISOString() };
  read(await f.call('POST', c.path + '/calls', 'owner', future, c.editToken), 400);
  const key = randomUUID();
  const sent = read(await f.call('POST', c.path + '/calls', 'owner', input, c.editToken, key));
  assert.deepEqual(
    read(await f.call('POST', c.path + '/calls', 'owner', input, c.editToken, key)),
    sent,
  );
  const before = await c.history();
  assert.equal(before.length, 1);
  assert.equal(before[0].source, 'staff_report');
  assert.equal(before[0].occurredAt, null);
  assert.equal(before[0].durationSeconds, null);
  assert.equal(before[0].recordedById, f.people.owner);
  assert.ok(Date.parse(before[0].recordedAt));
  const when = new Date(Date.now() - 3600000).toISOString();
  const next = { ...input, occurredAt: when, durationSeconds: 0 };
  read(await f.call('POST', c.path + '/calls', 'owner', next, c.editToken), 412);
  const calls = c.path + '/calls';
  const concurrent = await Promise.all([
    f.call('POST', calls, 'owner', next, sent.editToken),
    f.call('POST', calls, 'owner', next, sent.editToken),
  ]);
  assert.deepEqual(concurrent.map((a) => a.statusCode).sort(), [200, 412]);
  let token = read(concurrent.find((a) => a.statusCode === 200)!).editToken;
  const { durationSeconds: ignored, ...withoutDuration } = input;
  read(await f.call('POST', calls, 'owner', withoutDuration, token), 400);

  for (const outcome of ['failed', 'cancelled', 'no_answer']) {
    const detail = { ...input, outcome };
    read(await f.call('POST', calls, 'owner', { ...detail, durationSeconds: 0 }, token), 400);
    const receiptKey = randomUUID();
    const saved = read(
      await f.call('POST', calls, 'owner', { ...withoutDuration, outcome }, token, receiptKey),
    );
    assert.deepEqual(read(await f.call('POST', calls, 'owner', detail, token, receiptKey)), saved);
    token = saved.editToken;
  }
  const rows = await c.history();
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map((r: any) => r.outcome),
    ['no_answer', 'cancelled', 'failed', 'ended', 'ended'],
  );
  assert.equal(rows[3].durationSeconds, 0);
  assert.equal(rows[3].occurredAt, when);
  assert.ok(!JSON.stringify(rows).includes(linked.phone));
  assert.deepEqual(
    rows.slice(0, 3).map((r: any) => r.durationSeconds),
    [null, null, null],
  );
  const first = (await f.call('GET', calls + '?limit=2')).json(),
    nextPage = read(
      await f.call('GET', calls + '?limit=2&cursor=' + encodeURIComponent(first.page.nextCursor)),
    );
  assert.equal(nextPage[0].id, rows[2].id);
  const ledger = read(await f.call('GET', c.path + '/events'));
  assert.equal(ledger.filter((e: any) => e.action === 'call_recorded').length, 5);
  const audit = read(await f.call('GET', '/v1/ops/audit-events?area=support&targetId=' + c.id));
  assert.equal(audit.filter((e: any) => e.action === 'call_recorded').length, 5);
  const closed = read(
    await f.call(
      'POST',
      c.path + '/closure',
      'owner',
      { reason: 'Reviewed the reported outcomes.' },
      token,
    ),
  );
  read(await f.call('POST', calls, 'owner', input, closed.editToken), 409);
  assert.equal((await c.history()).length, 5);
  assert.equal((await f.owner.query('SELECT count(*)::int n FROM app.email_outbox')).rows[0].n, 0);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int n FROM app.rider_notifications')).rows[0].n,
    0,
  );
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.rider,
  ]);
  read(await f.call('GET', calls), 404);
  read(await f.call('GET', c.path + '/call-contacts'), 404);
});

test('OPS-SUPPORT-CALL-03 a report must reference the chosen case and current contact, including after a number change', async (t) => {
  const f = await callsFixture(t),
    a = await f.start(f.driverId),
    b = await f.start(f.driverId, a.id);
  const first = (await a.contacts())[1],
    other = (await b.contacts())[1];
  assert.notEqual(first.contactToken, other.contactToken);
  read(await f.call('POST', b.path + '/calls', 'owner', report(first), b.editToken), 409);
  const item = read(
    await f.call(
      'POST',
      a.path + '/calls',
      'owner',
      { ...report(first), durationSeconds: 42 },
      a.editToken,
    ),
  );
  assert.equal((await a.history())[0].durationSeconds, 42);
  assert.deepEqual(await b.history(), []);
  await f.owner.query('UPDATE app.drivers SET phone=$2 WHERE user_id=$1', [
    f.driverId,
    syntheticPhone(6),
  ]);
  read(await f.call('POST', a.path + '/calls', 'owner', report(first), item.editToken), 409);
  const changed = (await a.contacts())[1];
  assert.notEqual(changed.contactToken, first.contactToken);
  read(
    await f.call('POST', a.path + '/calls', 'owner', report(changed, 'no_answer'), item.editToken),
  );
  assert.equal((await a.history()).length, 2);
});
