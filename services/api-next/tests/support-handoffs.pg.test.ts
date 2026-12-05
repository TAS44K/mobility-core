import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { supportFixture } from './helpers/support-case-fixture.js';

async function ownedCase(t: TestContext) {
  const f = await supportFixture(t);
  const list = '/v1/ops/support-cases';
  const data = (r: { statusCode: number; body: string; json(): any }, status = 200) => {
    assert.equal(r.statusCode, status, r.body);
    return r.json().data;
  };
  const created = data(await f.call('POST', list, 'owner', f.newCase), 201);
  const path = list + '/' + created.id;
  const claim = data(await f.call('POST', path + '/claim', 'owner', undefined, created.editToken));
  const row = async (who = 'owner') =>
    data(await f.call('GET', list, who)).find((i: any) => i.id === created.id);
  const send = (match: string, recipient = 'staff', key = randomUUID(), who = 'owner') =>
    f.call(
      'POST',
      path + '/handoffs',
      who,
      { recipientId: f.people[recipient], reason: 'Continue the pickup investigation.' },
      match,
      key,
    );
  const decide = (
    match: string,
    handoffId: string,
    decision: 'accept' | 'decline',
    who = 'staff',
    key = randomUUID(),
  ) =>
    f.call(
      'POST',
      path + '/handoff-decisions',
      who,
      { handoffId, decision, ...(decision === 'decline' ? { reason: 'My shift has ended.' } : {}) },
      match,
      key,
    );
  const history = async () => data(await f.call('GET', path + '/events'));
  return {
    ...f,
    list,
    path,
    initial: claim.editToken,
    row,
    send,
    decide,
    data,
    history,
    id: created.id,
  };
}

test('OPS-SUPPORT-HANDOFF-01 active staff request an addressed handoff and the owner remains accountable until acceptance', async (t) => {
  const f = await ownedCase(t);
  const roster = '/v1/ops/support-handoff-recipients';
  f.data(await f.call('GET', roster, 'rider'), 403);
  await f.owner.query(
    'UPDATE app.users SET ops_invite_pending=true,is_superadmin=false WHERE id=$1',
    [f.people.second],
  );
  assert.deepEqual(
    f
      .data(await f.call('GET', roster))
      .map((r: any) => r.id)
      .sort(),
    [f.people.lead, f.people.staff].sort(),
  );
  assert.equal((await f.row()).handoff, null);
  f.data(await f.send(f.initial, 'owner'), 409);
  f.data(await f.send(f.initial, 'rider'), 409);
  f.data(await f.send(f.initial, 'second'), 409);
  f.data(await f.send(f.initial, 'lead', randomUUID(), 'staff'), 403);
  const key = randomUUID();
  const request = f.data(await f.send(f.initial, 'staff', key));
  assert.deepEqual(f.data(await f.send(f.initial, 'staff', key)), request);
  const pending = await f.row('staff');
  assert.equal(pending.ownerId, f.people.owner);
  assert.equal(pending.handoff.status, 'pending');
  assert.equal(pending.handoff.requesterId, f.people.owner);
  assert.equal(pending.handoff.recipientId, f.people.staff);
  assert.equal(pending.handoff.decisionReason, null);
  assert.equal(pending.handoff.decidedAt, null);
  f.data(await f.send(request.editToken, 'lead'), 409);
  f.data(
    await f.call('POST', f.path + '/closure', 'owner', { reason: 'Resolved' }, request.editToken),
    409,
  );
  f.data(await f.decide(request.editToken, pending.handoff.id, 'accept', 'lead'), 403);
  f.data(await f.decide(request.editToken, pending.handoff.id, 'accept', 'owner'), 403);
  f.data(await f.decide(request.editToken, randomUUID(), 'accept'), 409);
  f.data(await f.decide(f.initial, pending.handoff.id, 'accept'), 412);
  const decisionKey = randomUUID();
  const accepted = f.data(
    await f.decide(request.editToken, pending.handoff.id, 'accept', 'staff', decisionKey),
  );
  assert.deepEqual(
    f.data(await f.decide(request.editToken, pending.handoff.id, 'accept', 'staff', decisionKey)),
    accepted,
  );
  f.data(await f.decide(accepted.editToken, pending.handoff.id, 'decline'), 409);
  for (const role of ['owner', 'staff']) {
    const receipt = await f.row(role);
    assert.equal(receipt.ownerId, f.people.staff);
    assert.equal(receipt.handoff.status, 'accepted');
    assert.ok(receipt.handoff.decidedAt);
  }
  const events = await f.history();
  assert.deepEqual(
    events.map((e: any) => e.action),
    ['handoff_accepted', 'handoff_requested', 'claimed', 'created'],
  );
  assert.equal(events[0].actorId, f.people.staff);
  assert.equal(events[0].reason, null);
  assert.equal(events[1].recipientId, f.people.staff);
  assert.equal(events[1].handoffId, pending.handoff.id);
  const audit = f.data(await f.call('GET', '/v1/ops/audit-events?area=support&targetId=' + f.id));
  assert.equal(audit.length, 4);
  assert.ok(audit.every((e: any) => e.reason === null));
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.email_outbox')).rows[0].n,
    0,
  );
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.rider_notifications')).rows[0].n,
    0,
  );
});

test('OPS-SUPPORT-HANDOFF-02 a decline retains the current owner, and notes are erased with the rider', async (t) => {
  const f = await ownedCase(t);
  f.data(await f.send(f.initial));
  const p = await f.row();
  const decisionPath = f.path + '/handoff-decisions';
  f.data(
    await f.call(
      'POST',
      decisionPath,
      'staff',
      { decision: 'decline', handoffId: p.handoff.id },
      p.editToken,
    ),
    400,
  );
  f.data(
    await f.call(
      'POST',
      decisionPath,
      'staff',
      { decision: 'decline', reason: '  ', handoffId: p.handoff.id },
      p.editToken,
    ),
    400,
  );
  f.data(await f.decide(p.editToken, p.handoff.id, 'decline'));
  const declined = await f.row('staff');
  assert.equal(declined.ownerId, f.people.owner);
  assert.equal(declined.handoff.status, 'declined');
  assert.equal(declined.handoff.decisionReason, 'My shift has ended.');
  const history = await f.history();
  assert.deepEqual(
    history.slice(0, 2).map((e: any) => e.reason),
    ['My shift has ended.', 'Continue the pickup investigation.'],
  );
  f.data(await f.send(declined.editToken, 'lead'));
  const next = await f.row('lead');
  assert.notEqual(next.handoff.id, p.handoff.id);
  assert.equal(next.ownerId, f.people.owner);
  f.data(await f.decide(next.editToken, p.handoff.id, 'accept'), 409);
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.rider,
  ]);
  assert.equal(await f.row(), undefined);
  f.data(await f.call('GET', f.path + '/events'), 404);
  const stored = await f.owner.query(
    'SELECT reason,decision_reason,decided_at,superseded_at FROM app.support_case_handoffs WHERE case_id=$1',
    [f.id],
  );
  assert.equal(stored.rowCount, 2);
  assert.ok(
    stored.rows.every(
      (r) => r.reason === null && r.decision_reason === null && (r.decided_at || r.superseded_at),
    ),
  );
});

test('OPS-SUPPORT-HANDOFF-03 concurrent requests and competing decisions have exactly one winner; unavailable recipients can be replaced', async (t) => {
  const f = await ownedCase(t);
  const raced = await Promise.all([f.send(f.initial, 'staff'), f.send(f.initial, 'lead')]);
  assert.deepEqual(raced.map((r) => r.statusCode).sort(), [200, 412]);
  const first = await f.row();
  await f.owner.query(
    'UPDATE app.users SET ops_invite_pending=true,is_superadmin=false WHERE id=$1',
    [first.handoff.recipientId],
  );
  assert.equal((await f.row()).handoff.recipientActive, false);
  f.data(await f.send(first.editToken, 'second'));
  const current = await f.row();
  assert.notEqual(current.handoff.id, first.handoff.id);
  const decisions = await Promise.all([
    f.decide(current.editToken, current.handoff.id, 'accept', 'second'),
    f.decide(current.editToken, current.handoff.id, 'decline', 'second'),
  ]);
  assert.deepEqual(decisions.map((r) => r.statusCode).sort(), [200, 412]);
  const after = await f.row();
  const won = decisions[0]!.statusCode === 200;
  assert.equal(after.ownerId, won ? f.people.second : f.people.owner);
  assert.equal(after.handoff.status, won ? 'accepted' : 'declined');
  const history = await f.history();
  assert.equal(history.length, 5);
  assert.ok(history[2].superseded);
});

test('OPS-SUPPORT-HANDOFF-04 reclaiming an inactive owner retires their pending request and preserves its history', async (t) => {
  const f = await ownedCase(t);
  f.data(await f.send(f.initial));
  const pending = await f.row();
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.owner,
  ]);
  for (const decision of ['accept', 'decline'] as const) {
    const result = await f.decide(pending.editToken, pending.handoff.id, decision);
    assert.equal(result.statusCode, 409, result.body);
    assert.equal(result.json().error.code, 'handoff_owner_unavailable');
  }
  const beforeClaim = await f.row('staff');
  assert.equal(beforeClaim.handoff.status, 'pending');
  assert.equal(beforeClaim.ownerId, f.people.owner);
  assert.equal(beforeClaim.editToken, pending.editToken);
  assert.equal(f.data(await f.call('GET', f.path + '/events', 'lead')).length, 3);
  const claimed = f.data(
    await f.call('POST', f.path + '/claim', 'lead', undefined, pending.editToken),
  );
  const current = await f.row('staff');
  assert.equal(current.ownerId, f.people.lead);
  assert.equal(current.handoff, null);
  f.data(await f.decide(claimed.editToken, pending.handoff.id, 'accept'), 409);
  const events = f.data(await f.call('GET', f.path + '/events', 'lead'));
  assert.equal(events[1].action, 'handoff_requested');
  assert.equal(events[1].superseded, true);
});
