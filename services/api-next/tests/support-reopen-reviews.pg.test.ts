import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { supportFixture } from './helpers/support-case-fixture.js';

const list = '/v1/ops/support-cases';
function data(res: { statusCode: number; body: string; json(): any }, expected = 200) {
  assert.equal(res.statusCode, expected, res.body);
  return res.json().data;
}
async function reviewFixture(t: TestContext) {
  const f = await supportFixture(t);
  const first = data(await f.call('POST', list, 'owner', f.newCase), 201);
  const path = list + '/' + first.id;
  const owner = data(await f.call('POST', path + '/claim', 'owner', undefined, first.editToken));
  const closure = 'Original resolution retained in the case archive.';
  data(await f.call('POST', path + '/closure', 'owner', { reason: closure }, owner.editToken));
  const row = async (who = 'owner') =>
    data(await f.call('GET', list, who)).find((r: any) => r.id === first.id);
  const history = async (who = 'owner') => data(await f.call('GET', path + '/events', who));
  // Only the fixture clock is moved. The real closure writer has already linked
  // the original case version, actor and reason to the normal history event.
  const age = (interval: string) =>
    f.owner.query(
      'UPDATE app.support_cases SET closed_at=clock_timestamp()-$2::interval WHERE id=$1',
      [first.id, interval],
    );
  const proposal = {
    reason: 'A new rider report affects this case.',
    details: 'The pickup location has been clarified.',
    reviewReason: 'Please review the earlier closure.',
    supervisorId: f.people.lead,
  };
  const post = (
    suffix: string,
    who: string,
    body: Record<string, unknown>,
    token: string,
    key = randomUUID(),
  ) => f.call('POST', path + '/' + suffix, who, body, token, key);
  return { ...f, id: first.id, path, row, history, age, closure, proposal, post };
}

test('OPS-SUPPORT-REOPEN-REVIEW-01 exact seven days remains direct, both direct forms recheck elapsed time at submission', async (t) => {
  const f = await reviewFixture(t);
  const probes = await f.owner
    .query(`WITH anchor AS (SELECT timestamptz '2026-03-07 12:00:00Z' AS t)
    SELECT app.support_reopen_requires_review(t,t+interval '168 hours'-interval '1 microsecond') AS before,
    app.support_reopen_requires_review(t,t+interval '168 hours') AS exact,
    app.support_reopen_requires_review(t,t+interval '168 hours'+interval '1 microsecond') AS after,
    app.support_reopen_requires_review(NULL,t) AS missing FROM anchor`);
  assert.deepEqual(probes.rows, [{ before: false, exact: false, after: true, missing: null }]);
  t.diagnostic(
    JSON.stringify({ unit: 'microseconds relative to seven days', reviewRequired: probes.rows[0] }),
  );
  await f.age('6 days 23 hours 55 minutes');
  const closed = await f.row();
  assert.equal(closed.reopenRequiresReview, false);
  assert.equal(closed.reopenedAt, null);
  assert.equal(closed.reopenReview, null);
  const early = await f.post('reopen-reviews', 'owner', f.proposal, closed.editToken);
  data(early, 409);
  assert.equal(early.json().error.code, 'reopen_review_unnecessary');
  await f.age('7 days 1 minute');
  assert.equal((await f.row()).editToken, closed.editToken);
  assert.equal((await f.row()).reopenRequiresReview, true);
  for (const form of [
    { reason: f.proposal.reason },
    { reason: f.proposal.reason, details: f.proposal.details },
  ]) {
    const blocked = await f.post('reopen', 'owner', form, closed.editToken);
    data(blocked, 409);
    assert.equal(blocked.json().error.code, 'reopen_review_required');
  }
  assert.equal((await f.history()).length, 3);
  await f.age('6 days 23 hours 59 minutes');
  const result = data(
    await f.post(
      'reopen',
      'owner',
      { reason: f.proposal.reason, details: f.proposal.details },
      closed.editToken,
    ),
  );
  const open = await f.row();
  assert.equal(open.editToken, result.editToken);
  assert.equal(open.reopenRequiresReview, null);
  const event = (await f.history())[0];
  assert.equal(open.reopenedAt, event.occurredAt);
  assert.equal(event.reopenDetails, f.proposal.details);
  assert.equal(event.reopenReviewId, null);
  assert.equal(open.ownerId, closed.ownerId);
});

test('OPS-SUPPORT-REOPEN-REVIEW-02 named request, genuine prior closure, approval with replay, and same-case return', async (t) => {
  const f = await reviewFixture(t);
  await f.age('8 days');
  const before = await f.row(),
    ask = 'reopen-reviews',
    decide = 'reopen-review-decisions';
  data(await f.post(ask, 'staff', f.proposal, before.editToken), 403);
  data(await f.post(ask, 'second', f.proposal, before.editToken), 403);
  data(await f.post(ask, 'rider', f.proposal, before.editToken), 403);
  for (const supervisorId of [f.people.owner, f.people.staff, randomUUID()])
    data(await f.post(ask, 'owner', { ...f.proposal, supervisorId }, before.editToken), 409);
  data(await f.post(ask, 'owner', { ...f.proposal, reviewReason: ' ' }, before.editToken), 400);
  const key = randomUUID();
  const acceptedRequest = data(await f.post(ask, 'owner', f.proposal, before.editToken, key));
  assert.deepEqual(
    data(await f.post(ask, 'owner', f.proposal, before.editToken, key)),
    acceptedRequest,
  );
  data(
    await f.post(
      ask,
      'owner',
      { ...f.proposal, details: 'Different information' },
      before.editToken,
      key,
    ),
    409,
  );
  const pending = await f.row('lead');
  assert.equal(pending.closedAt, before.closedAt);
  assert.equal(pending.ownerId, before.ownerId);
  assert.equal(pending.closureNote, f.closure);
  assert.equal(pending.reopenReview.status, 'pending');
  assert.equal(pending.reopenReview.supervisorId, f.people.lead);
  assert.equal(pending.reopenReview.requesterId, f.people.owner);
  assert.equal(pending.reopenReview.recipientActive, true);
  assert.equal(pending.reopenReview.decidedAt, null);
  const prior = await f.history('lead');
  assert.deepEqual(
    prior.map((r: any) => r.action),
    ['reopen_review_requested', 'closed', 'claimed', 'created'],
  );
  assert.equal(prior[0].supervisorId, f.people.lead);
  assert.equal(prior[0].reason, f.proposal.reason);
  assert.equal(prior[0].reopenDetails, f.proposal.details);
  assert.equal(prior[0].reopenReviewReason, f.proposal.reviewReason);
  assert.equal(prior[1].reason, f.closure);
  data(
    await f.post(ask, 'owner', { ...f.proposal, supervisorId: f.people.second }, pending.editToken),
    409,
  );
  const vote = { reviewId: pending.reopenReview.id, decision: 'approve' };
  for (const who of ['owner', 'staff', 'rider', 'second'])
    data(await f.post(decide, who, vote, pending.editToken), 403);
  data(await f.post(decide, 'lead', { ...vote, reviewId: randomUUID() }, pending.editToken), 409);
  data(await f.post(decide, 'lead', vote, before.editToken), 412);
  const decisionKey = randomUUID();
  const approved = data(await f.post(decide, 'lead', vote, pending.editToken, decisionKey));
  assert.deepEqual(
    data(await f.post(decide, 'lead', vote, pending.editToken, decisionKey)),
    approved,
  );
  const open = await f.row();
  const events = await f.history();
  assert.equal(open.reopenReview.status, 'approved');
  assert.equal(open.reopenedAt, events[0].occurredAt);
  assert.equal(open.closedAt, null);
  assert.equal(open.ownerId, f.people.owner);
  assert.equal(events[0].reopenReviewId, vote.reviewId);
  assert.equal(events[0].reason, f.proposal.reason);
  assert.equal(events[0].reopenDetails, f.proposal.details);
  assert.equal(events[0].actorId, f.people.lead);
  assert.equal(events[0].previousClosure.closedAt, before.closedAt);
  assert.equal(events[0].previousClosure.closureNote, f.closure);
  assert.equal(events[2].reason, f.closure);
  assert.equal(events[0].previousClosure.ownerId, before.ownerId);
  t.diagnostic(
    JSON.stringify({
      eventsAfterRequest: prior.length,
      eventsAfterApproval: events.length,
      retainedClosure: events[2].reason === f.closure,
      retainedOwner: open.ownerId === before.ownerId,
    }),
  );
  data(await f.post('closure', 'owner', { reason: 'Second resolution.' }, open.editToken));
  const reclosed = await f.row();
  assert.equal(reclosed.reopenReview, null);
  assert.equal(reclosed.reopenedAt, null);
  data(await f.post(decide, 'lead', vote, reclosed.editToken), 409);
  data(
    await f.post(
      'reopen',
      'owner',
      { reason: 'Another concern with the later closure.' },
      reclosed.editToken,
    ),
  );
  const secondOpening = await f.row();
  assert.equal(secondOpening.reopenReview, null);
  assert.equal((await f.history())[0].previousClosure.closureNote, 'Second resolution.');
  const audit = data(await f.call('GET', '/v1/ops/audit-events?area=support&targetId=' + f.id));
  assert.ok(audit.every((r: any) => r.reason === null));
  assert.equal((await f.owner.query('SELECT count(*)::int n FROM app.email_outbox')).rows[0].n, 0);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int n FROM app.rider_notifications')).rows[0].n,
    0,
  );
});

test('OPS-SUPPORT-REOPEN-REVIEW-03 decline retains the case, revoked recipient can be replaced, racing decisions and erasure preserve audit integrity', async (t) => {
  const f = await reviewFixture(t);
  const ask = 'reopen-reviews',
    decide = 'reopen-review-decisions';
  await f.age('8 days');
  const original = await f.row();
  data(await f.post(ask, 'owner', f.proposal, original.editToken));
  let current = await f.row();
  const decline = {
    decision: 'decline',
    reviewId: current.reopenReview.id,
    reason: 'The initial decision still stands.',
  };
  data(await f.post(decide, 'lead', { ...decline, reason: ' ' }, current.editToken), 400);
  data(await f.post(decide, 'lead', decline, current.editToken));
  current = await f.row();
  assert.equal(current.reopenReview.status, 'declined');
  assert.equal(current.reopenReview.decisionReason, decline.reason);
  assert.equal(current.closedAt, original.closedAt);
  assert.equal(current.ownerId, original.ownerId);
  assert.equal((await f.history())[0].reason, decline.reason);
  await assert.rejects(
    f.owner.query("UPDATE app.support_reopen_reviews SET review_reason='rewritten' WHERE id=$1", [
      decline.reviewId,
    ]),
  );
  data(await f.post(ask, 'owner', f.proposal, current.editToken));
  current = await f.row();
  const oldId = current.reopenReview.id;
  await f.owner.query('UPDATE app.users SET is_superadmin=false WHERE id=$1', [f.people.lead]);
  assert.equal((await f.row()).reopenReview.recipientActive, false);
  data(
    await f.post(decide, 'lead', { reviewId: oldId, decision: 'approve' }, current.editToken),
    403,
  );
  data(
    await f.post(ask, 'owner', { ...f.proposal, supervisorId: f.people.second }, current.editToken),
  );
  current = await f.row();
  assert.notEqual(current.reopenReview.id, oldId);
  assert.equal((await f.history()).find((r: any) => r.reopenReviewId === oldId).superseded, true);
  data(
    await f.post(decide, 'second', { reviewId: oldId, decision: 'approve' }, current.editToken),
    409,
  );
  const id = current.reopenReview.id;
  const lateDecision = await Promise.all([
    f.post(decide, 'second', { reviewId: id, decision: 'approve' }, current.editToken),
    f.post(
      decide,
      'second',
      { reviewId: id, decision: 'decline', reason: 'Keep the previous resolution.' },
      current.editToken,
    ),
  ]);
  assert.deepEqual(lateDecision.map((r) => r.statusCode).sort(), [200, 412]);
  const events = await f.history();
  assert.equal(events.filter((r: any) => r.reopenReviewId === id).length, 2);
  t.diagnostic(
    JSON.stringify({
      simultaneousDecisionStatuses: lateDecision.map((r) => r.statusCode),
      eventsForLatestReview: events.filter((r: any) => r.reopenReviewId === id).length,
    }),
  );
  assert.equal(events.filter((r: any) => r.action === 'closed')[0].reason, f.closure);
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.rider,
  ]);
  assert.equal(await f.row(), undefined);
  data(await f.call('GET', f.path + '/events'), 404);
  const remains = await f.owner.query(
    `SELECT count(*)::int n,count(reopen_reason)::int reasons,count(details)::int details,
    count(review_reason)::int review,count(decision_reason)::int decisions FROM app.support_reopen_reviews WHERE case_id=$1`,
    [f.id],
  );
  assert.deepEqual(remains.rows, [{ n: 3, reasons: 0, details: 0, review: 0, decisions: 0 }]);
  await assert.rejects(f.owner.query('DELETE FROM app.support_reopen_reviews WHERE id=$1', [id]));
});

test('OPS-SUPPORT-REOPEN-REVIEW-04 a recovery supervisor cannot bypass the seven-day rule or approve their own request; older unrecorded closure stays unknown', async (t) => {
  const f = await supportFixture(t);
  const first = data(await f.call('POST', list, 'owner', f.newCase), 201),
    path = list + '/' + first.id;
  await f.owner.query(
    "UPDATE app.support_cases SET closed_at=clock_timestamp()-interval '9 days',version=version+1 WHERE id=$1",
    [first.id],
  );
  const row = async () => data(await f.call('GET', list)).find((r: any) => r.id === first.id);
  const stored = await row(),
    proposal = {
      reason: 'More information received.',
      reviewReason: 'Older closure needs review.',
    };
  const blocked = await f.call(
    'POST',
    path + '/reopen',
    'lead',
    { reason: proposal.reason },
    stored.editToken,
  );
  data(blocked, 409);
  assert.equal(blocked.json().error.code, 'reopen_review_required');
  data(
    await f.call(
      'POST',
      path + '/reopen-reviews',
      'lead',
      { ...proposal, supervisorId: f.people.lead },
      stored.editToken,
    ),
    409,
  );
  data(
    await f.call(
      'POST',
      path + '/reopen-reviews',
      'lead',
      { ...proposal, supervisorId: f.people.second },
      stored.editToken,
    ),
  );
  const pending = await row(),
    vote = { reviewId: pending.reopenReview.id, decision: 'approve' };
  data(
    await f.call('POST', path + '/reopen-review-decisions', 'lead', vote, pending.editToken),
    403,
  );
  data(await f.call('POST', path + '/reopen-review-decisions', 'second', vote, pending.editToken));
  const events = data(await f.call('GET', path + '/events'));
  assert.deepEqual(
    events.map((r: any) => r.action),
    ['reopened', 'reopen_review_requested', 'created'],
  );
  assert.deepEqual(events[0].previousClosure, {
    closedAt: stored.closedAt,
    closureNote: null,
    ownerId: null,
    ownerName: null,
  });
  assert.equal((await row()).ownerId, null);
  t.diagnostic(
    JSON.stringify({
      importedOriginalOwner: events[0].previousClosure.ownerId,
      importedOriginalResolution: events[0].previousClosure.closureNote,
      syntheticClosureEvents: events.filter((r: any) => r.action === 'closed').length,
    }),
  );
});
