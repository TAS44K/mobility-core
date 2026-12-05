import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import { supportFixture } from './helpers/support-case-fixture.js';

const data = (r: { statusCode: number; body: string; json(): any }, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json().data;
};
async function closedCase(t: TestContext) {
  const f = await supportFixture(t),
    list = '/v1/ops/support-cases';
  const id = data(await f.call('POST', list, 'owner', f.newCase), 201).id,
    path = list + '/' + id;
  const listRows = async (who = 'owner') => data(await f.call('GET', list, who));
  const row = async (who = 'owner') => (await listRows(who)).find((r: any) => r.id === id);
  const events = async (who = 'owner') => data(await f.call('GET', path + '/events', who));
  const reason = 'Resolved the original pickup issue.';
  const owned = data(
    await f.call('POST', path + '/claim', 'owner', undefined, (await row()).editToken),
  );
  data(await f.call('POST', path + '/closure', 'owner', { reason }, owned.editToken));
  const closed = await row();
  const reopen = (editToken: string, why: string, who = 'owner', key = randomUUID()) =>
    f.call('POST', path + '/reopen', who, { reason: why }, editToken, key);
  return { ...f, id, path, row, events, closed, initialReason: reason, reopen, listRows };
}

test('OPS-SUPPORT-REOPEN-01 the original owner reopens the same case and preserves each distinct closure across later reopenings', async (t) => {
  const f = await closedCase(t);
  assert.equal((await f.listRows()).filter((r: any) => !r.closedAt).length, 0);
  assert.equal((await f.events())[0].reason, f.initialReason);
  const why = 'The rider supplied further pickup information.',
    key = randomUUID();
  const result = data(await f.reopen(f.closed.editToken, why, 'owner', key));
  assert.deepEqual(data(await f.reopen(f.closed.editToken, why, 'owner', key)), result);
  data(await f.reopen(f.closed.editToken, 'A different reason.', 'owner', key), 409);
  const open = await f.row('staff');
  assert.equal(open.id, f.id);
  assert.equal(open.ownerId, f.people.owner);
  assert.equal(open.ownerActive, true);
  assert.equal(open.closedAt, null);
  assert.equal(open.closureNote, null);
  assert.equal((await f.listRows()).filter((r: any) => !r.closedAt).length, 1);
  const first = await f.events('staff');
  assert.deepEqual(
    first.map((r: any) => r.action),
    ['reopened', 'closed', 'claimed', 'created'],
  );
  assert.equal(first[0].reason, why);
  assert.deepEqual(first[0].previousClosure, {
    closedAt: f.closed.closedAt,
    closureNote: f.initialReason,
    ownerId: f.closed.ownerId,
    ownerName: f.closed.ownerName,
  });
  assert.equal(first[0].actorId, f.people.owner);
  assert.equal(first[1].reason, f.initialReason);
  const secondReason = 'Second resolution after follow-up.';
  const second = data(
    await f.call('POST', f.path + '/closure', 'owner', { reason: secondReason }, result.editToken),
  );
  data(await f.reopen(second.editToken, 'The second closure needs further review.'));
  const sequence = await f.events();
  assert.deepEqual(
    sequence.filter((e: any) => e.action === 'closed').map((e: any) => e.reason),
    [secondReason, f.initialReason],
  );
  assert.deepEqual(
    sequence
      .filter((e: any) => e.action === 'reopened')
      .map((e: any) => e.previousClosure.closureNote),
    [secondReason, f.initialReason],
  );
  const audit = data(await f.call('GET', '/v1/ops/audit-events?area=support&targetId=' + f.id));
  assert.equal(audit.filter((e: any) => e.action === 'reopened').length, 2);
  assert.ok(audit.every((r: any) => r.reason === null));
  assert.equal((await f.owner.query('SELECT count(*)::int n FROM app.email_outbox')).rows[0].n, 0);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int n FROM app.rider_notifications')).rows[0].n,
    0,
  );
});

test('OPS-SUPPORT-REOPEN-02 only the active owner or a recovery supervisor may reopen and reopen never claims a case', async (t) => {
  const f = await closedCase(t),
    why = 'Review new information.';
  for (const staff of ['staff', 'lead', 'rider'])
    data(await f.reopen(f.closed.editToken, why, staff), 403);
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.owner,
  ]);
  data(await f.reopen(f.closed.editToken, why, 'staff'), 403);
  const result = data(await f.reopen(f.closed.editToken, why, 'lead'));
  const open = await f.row('staff');
  assert.equal(open.ownerId, f.people.owner);
  assert.equal(open.ownerActive, false);
  assert.equal((await f.events('staff'))[0].actorId, f.people.lead);
  data(await f.call('POST', f.path + '/claim', 'staff', undefined, result.editToken));
  assert.equal((await f.row('staff')).ownerId, f.people.staff);
  assert.equal((await f.events('staff'))[1].previousClosure.ownerId, f.people.owner);
});

test('OPS-SUPPORT-REOPEN-03 stale and concurrent submissions produce one reason; erasure removes reopening and closure text', async (t) => {
  const f = await closedCase(t);
  data(await f.call('POST', f.path + '/reopen', 'owner', { reason: ' ' }, f.closed.editToken), 400);
  data(await f.call('POST', f.path + '/reopen', 'owner', {}, f.closed.editToken), 400);
  data(await f.call('POST', f.path + '/reopen', 'owner', { reason: 'New facts.' }), 428);
  const stale = f.closed.editToken.replace(/:[0-9]+"$/, ':1"');
  data(await f.reopen(stale, 'New facts.'), 412);
  const choices = ['First follow-up facts.', 'Separate new report.'];
  const race = await Promise.all(choices.map((s) => f.reopen(f.closed.editToken, s)));
  assert.deepEqual(race.map((r) => r.statusCode).sort(), [200, 412]);
  const events = await f.events(),
    row = await f.row();
  assert.equal(events[0].reason, choices[race.findIndex((r) => r.statusCode === 200)]);
  assert.equal(events.length, 4);
  data(await f.reopen(row.editToken, 'Duplicate reopening.'), 409);
  await assert.rejects(
    f.owner.query(
      'UPDATE app.support_case_reopenings SET previous_resolution=$2 WHERE case_id=$1',
      [f.id, 'rewrite'],
    ),
  );
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.rider,
  ]);
  data(await f.call('GET', f.path + '/events'), 404);
  assert.equal(await f.row(), undefined);
  const archived = (
    await f.owner.query(
      'SELECT reopen_reason,previous_resolution FROM app.support_case_reopenings WHERE case_id=$1',
      [f.id],
    )
  ).rows;
  assert.deepEqual(archived, [{ reopen_reason: null, previous_resolution: null }]);
});

test('OPS-SUPPORT-REOPEN-04 a historical closure without a recorded owner or resolution stays explicitly unknown', async (t) => {
  const f = await supportFixture(t),
    list = '/v1/ops/support-cases',
    created = data(await f.call('POST', list, 'owner', f.newCase), 201);
  await f.owner.query(
    'UPDATE app.support_cases SET closed_at=clock_timestamp(),version=version+1 WHERE id=$1',
    [created.id],
  );
  const row = data(await f.call('GET', list))[0],
    p = list + '/' + created.id,
    why = { reason: 'A historical case requires follow-up.' };
  data(await f.call('POST', p + '/reopen', 'owner', why, row.editToken), 403);
  data(await f.call('POST', p + '/reopen', 'lead', why, row.editToken));
  const history = data(await f.call('GET', p + '/events'));
  assert.deepEqual(history[0].previousClosure, {
    closedAt: row.closedAt,
    closureNote: null,
    ownerId: null,
    ownerName: null,
  });
  assert.equal(data(await f.call('GET', list))[0].ownerId, null);
  assert.equal(
    history.some((e: any) => e.action === 'closed'),
    false,
  );
});
