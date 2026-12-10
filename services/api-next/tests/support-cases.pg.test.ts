import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { supportFixture } from './helpers/support-case-fixture.js';

test('OPS-SUPPORT-ESC-01 addressed review retains the owner, reason and history, including retries', async (t) => {
  const f = await supportFixture(t),
    list = '/v1/ops/support-cases';
  const data = (r: { statusCode: number; body: string; json(): any }, status = 200) => {
    assert.equal(r.statusCode, status, r.body);
    return r.json().data;
  };
  assert.deepEqual(data(await f.call('GET', list)), []);
  assert.equal((await f.call('GET', list, 'rider')).statusCode, 403);
  const contacts = data(await f.call('GET', '/v1/ops/support-supervisors'));
  assert.deepEqual(contacts.map((s: any) => s.id).sort(), [f.people.lead, f.people.second].sort());
  const key = randomUUID(),
    created = data(await f.call('POST', list, 'owner', f.newCase, undefined, key), 201),
    path = list + '/' + created.id;
  assert.deepEqual(
    data(await f.call('POST', list, 'owner', f.newCase, undefined, key), 201),
    created,
  );
  assert.equal((await f.call('POST', list, 'owner', f.newCase)).statusCode, 409);
  const item = async (who = 'owner') =>
    data(await f.call('GET', list, who)).find((s: any) => s.id === created.id);
  assert.equal((await item()).ownerId, null);
  const claimed = data(
    await f.call('POST', path + '/claim', 'owner', undefined, created.editToken),
  );
  const escalation = {
    supervisorId: f.people.lead,
    priority: 'high',
    reason: 'The rider has requested supervisor coordination.',
  };
  assert.equal(
    (await f.call('POST', path + '/escalations', 'staff', escalation, claimed.editToken))
      .statusCode,
    403,
  );
  assert.equal(
    (
      await f.call(
        'POST',
        path + '/escalations',
        'owner',
        { ...escalation, supervisorId: f.people.staff },
        claimed.editToken,
      )
    ).statusCode,
    409,
  );
  assert.equal(
    (await f.call('POST', path + '/escalations', 'owner', escalation, created.editToken))
      .statusCode,
    412,
  );
  const token = randomUUID(),
    sent = data(
      await f.call('POST', path + '/escalations', 'owner', escalation, claimed.editToken, token),
    );
  assert.deepEqual(
    data(
      await f.call('POST', path + '/escalations', 'owner', escalation, claimed.editToken, token),
    ),
    sent,
  );
  const row = await item('lead');
  assert.equal(row.ownerId, f.people.owner);
  assert.equal(row.escalation.supervisorId, f.people.lead);
  const ack = { escalationId: row.escalation.id };
  assert.equal(
    (await f.call('POST', path + '/reviews', 'second', ack, sent.editToken)).statusCode,
    403,
  );
  assert.equal(
    (await f.call('POST', path + '/closure', 'owner', { reason: 'Completed' }, sent.editToken))
      .statusCode,
    409,
  );
  const reviewed = data(await f.call('POST', path + '/reviews', 'lead', ack, sent.editToken));
  assert.equal((await item()).escalation, null);
  assert.equal((await item()).ownerId, f.people.owner);
  const events = data(await f.call('GET', path + '/events'));
  assert.deepEqual(
    events.map((e: any) => e.action),
    ['reviewed', 'escalated', 'claimed', 'created'],
  );
  assert.equal(events[1].reason, escalation.reason);
  assert.equal(events[1].supervisorId, f.people.lead);
  assert.equal(events[0].actorId, f.people.lead);
  assert.equal(events[1].actorId, f.people.owner);
  const first = await f.call('GET', path + '/events?limit=2'),
    cursor = first.json().page.nextCursor;
  assert.deepEqual(
    data(await f.call('GET', path + '/events?limit=2&cursor=' + encodeURIComponent(cursor))).map(
      (e: any) => e.action,
    ),
    ['claimed', 'created'],
  );
  const dup = data(
    await f.call('POST', list, 'owner', { ...f.newCase, relatedCaseId: created.id }),
    201,
  );
  assert.notEqual(dup.id, created.id);
  data(
    await f.call(
      'POST',
      path + '/closure',
      'owner',
      { reason: 'Pickup issue resolved.' },
      reviewed.editToken,
    ),
  );
  const audit = data(
    await f.call('GET', '/v1/ops/audit-events?area=support&targetId=' + created.id),
  );
  assert.equal(audit.length, 5);
  assert.ok(audit.every((e: any) => e.reason == null));
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.email_outbox')).rows[0].n,
    0,
  );
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.rider_notifications')).rows[0].n,
    0,
  );
  assert.ok(
    !(
      await f.owner.query(
        "SELECT response_body::text AS body FROM app.transport_commands WHERE operation LIKE '%Support%'",
      )
    ).rows.some((r) => r.body.includes(escalation.reason)),
  );
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.rider,
  ]);
  assert.equal(await item(), undefined);
  assert.equal((await f.call('GET', path + '/events')).statusCode, 404);
  const stripped = (
    await f.owner.query('SELECT reason FROM app.support_case_escalations WHERE id=$1', [
      ack.escalationId,
    ])
  ).rows[0];
  assert.equal(stripped.reason, null);
});
test('OPS-SUPPORT-ESC-02 concurrent reviews produce one addressed pending item and a deactivated reviewer can be replaced', async (t) => {
  const f = await supportFixture(t),
    list = '/v1/ops/support-cases',
    created = (await f.call('POST', list, 'owner', f.newCase)).json().data;
  const path = list + '/' + created.id;
  const claim = (
    await f.call('POST', path + '/claim', 'owner', undefined, created.editToken)
  ).json().data;
  const send = (id: string, match: string) =>
    f.call(
      'POST',
      path + '/escalations',
      'owner',
      { supervisorId: id, priority: 'high', reason: 'Review the case.' },
      match,
    );
  const result = await Promise.all([
    send(f.people.lead!, claim.editToken),
    send(f.people.second!, claim.editToken),
  ]);
  assert.deepEqual(result.map((r) => r.statusCode).sort(), [200, 412]);
  const current = (await f.call('GET', list)).json().data[0],
    previous = current.escalation.supervisorId,
    next = previous === f.people.lead ? f.people.second : f.people.lead;
  await f.owner.query('UPDATE app.users SET is_superadmin=false WHERE id=$1', [previous]);
  const rerouted = await send(next!, current.editToken);
  assert.equal(rerouted.statusCode, 200, rerouted.body);
  const record = (await f.call('GET', list)).json().data[0];
  assert.equal(record.escalation.supervisorId, next);
  assert.equal(record.ownerId, f.people.owner);
  const events = (await f.call('GET', path + '/events'))
    .json()
    .data.filter((e: any) => e.action === 'escalated');
  assert.deepEqual(
    events.map((e: any) => e.superseded),
    [false, true],
  );
});
