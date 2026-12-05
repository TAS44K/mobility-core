import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { test } from 'node:test';
import { TransactionalEmail } from '../src/notifications/email.js';
import { EmailSendError, ResendSender, type EmailMessage } from '../src/notifications/resend.js';
import { enqueueDueReportRuns } from '../src/transport/report-schedules.js';
import { supportFixture } from './helpers/support-case-fixture.js';

const runs = '/v1/ops/reports/runs';
const schedules = '/v1/ops/reports/schedules';
const addr = (key: string) => `${key}@report-review.invalid`;

async function setup(
  t: TestContext,
  send: (message: EmailMessage, key: string) => Promise<string>,
  verifyThird = false,
) {
  let mail: TransactionalEmail;
  const f = await supportFixture(t, undefined, {
    queueReport: (...args) => mail.queueReport(...args),
  });
  mail = new TransactionalEmail({
    pool: f.runtime,
    encryptionKey: Buffer.alloc(32, 61),
    staging: true,
    sender: { send },
  });
  for (const name of ['staff', 'lead', 'second']) {
    await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [f.people[name], addr(name)]);
    // Actual credential witness for staff and lead. The third directory-only address remains unverified.
    if (name !== 'second' || verifyThird)
      await f.owner.query(
        "INSERT INTO app.email_credentials(user_id,email,password_hash,verified_at) VALUES($1,$2,'fixture password verifier',clock_timestamp())",
        [f.people[name], addr(name)],
      );
  }
  const saved = await f.call('POST', schedules, 'owner', {
    name: 'Network activity',
    report: 'network_performance',
    format: 'csv',
    frequency: 'monthly',
    localTime: '06:00',
    timezone: 'Africa/Accra',
    recipientIds: [f.people.staff!, f.people.lead!, f.people.second!],
  });
  assert.equal(saved.statusCode, 201, saved.body);
  const schedule = saved.json().data.id;
  await f.owner.query(
    "UPDATE app.ops_report_schedules SET next_run_at='2026-01-01T06:00:00Z' WHERE id=$1",
    [schedule],
  );
  assert.equal((await enqueueDueReportRuns(f.runtime, 1, mail)).considered, 1);
  const history = await f.call('GET', runs);
  assert.equal(history.statusCode, 200, history.body);
  const run = history.json().data[0].id as string;
  const detail = async () => {
    const r = await f.call('GET', `${runs}/${run}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json().data;
  };
  const recipient = async (name: string) =>
    (await detail()).recipients.find((row: { id: string }) => row.id === f.people[name]);
  const retry = (who: string, previousAttemptId: string, owner = 'owner', key = randomUUID()) =>
    f.call(
      'POST',
      `${runs}/${run}/retry`,
      owner,
      { recipientId: f.people[who], previousAttemptId },
      undefined,
      key,
    );
  return { ...f, mail, run, detail, recipient, retry, schedule };
}

test('OPS-REPORT-DELIVERY-01/02 acceptance and definitive rejection belong to one recipient and retry retains the exact file', async (t) => {
  const captures: { message: EmailMessage; key: string }[] = [];
  let reject = true;
  const f = await setup(t, async (message, key) => {
    captures.push({ message, key });
    if (message.to === addr('staff') && reject) throw new EmailSendError(false);
    return 'capture-' + key.split('/').at(-1);
  });
  assert.equal(captures.length, 0);
  const ownerFile = (await f.call('GET', `${runs}/${f.run}/file`)).json().data;
  assert.equal((await f.recipient('second')).deliveryStatus, 'unavailable');
  assert.equal((await f.recipient('staff')).deliveryStatus, 'queued');
  const drained = await f.mail.drain(10);
  assert.equal(drained.accepted, 1);
  assert.equal(drained.failed, 1);
  assert.deepEqual(
    new Set(captures.map((c) => c.message.to)),
    new Set([addr('lead'), addr('staff')]),
  );
  for (const c of captures) {
    assert.deepEqual(c.message.attachments, [
      {
        filename: `network-performance-${f.run}.csv`,
        content: Buffer.from(ownerFile.csv).toString('base64'),
      },
    ]);
  }
  const good = await f.recipient('lead'),
    bad = await f.recipient('staff');
  assert.equal(good.deliveryStatus, 'accepted');
  assert.equal(good.attempts[0].providerAcceptanceId, 'capture-' + good.attempts[0].id);
  assert.equal(bad.attempts[0].providerAcceptanceId, null);
  assert.equal(good.retryAvailable, false);
  assert.equal(bad.retryAvailable, true);
  assert.equal(bad.attempts[0].reason, 'provider_rejected');
  assert.equal(bad.attempts[0].transportAttempts, 1);
  assert.ok(bad.attempts[0].firstAttemptAt);
  assert.equal((await f.detail()).deliveredCount, null);
  const previous = bad.attempts[0].id;
  const protectedRetry = await f.retry('lead', good.attempts[0].id);
  assert.equal(protectedRetry.statusCode, 409, protectedRetry.body);
  assert.equal((await f.retry('staff', good.attempts[0].id)).statusCode, 409);
  assert.equal((await f.retry('staff', previous, 'second')).statusCode, 404);
  assert.equal((await f.retry('staff', previous, 'rider')).statusCode, 403);
  reject = false;
  const keys = [randomUUID(), randomUUID()];
  const raced = await Promise.all(keys.map((k) => f.retry('staff', previous, 'owner', k)));
  assert.deepEqual(
    raced.map((r) => r.statusCode).sort(),
    [200, 409],
    raced.map((r) => r.body).join('\n'),
  );
  assert.equal(captures.length, 2);
  const acceptedRace = raced.findIndex((r) => r.statusCode === 200);
  const replay = await f.retry('staff', previous, 'owner', keys[acceptedRace]!);
  assert.deepEqual(replay.json(), raced[acceptedRace]!.json());
  assert.equal((await f.mail.drain(10)).accepted, 1);
  assert.deepEqual(
    (await f.recipient('staff')).attempts.map((a: { status: string }) => a.status),
    ['accepted', 'failed'],
  );
  assert.equal((await f.recipient('lead')).attempts.length, 1);
  assert.equal((await f.recipient('staff')).retryAvailable, false);
  assert.equal(captures.length, 3);
  assert.equal(captures[2]!.message.to, addr('staff'));
  assert.deepEqual(captures[2]!.message.attachments, captures[0]!.message.attachments);
  assert.equal((await f.mail.drain(10)).considered, 0);
  assert.equal((await f.call('GET', `${runs}/${f.run}/file`)).json().data.sha256, ownerFile.sha256);
  assert.equal(
    (
      await f.owner.query(
        'SELECT count(*)::int AS n FROM app.ops_report_runs WHERE schedule_id=$1',
        [f.schedule],
      )
    ).rows[0].n,
    1,
  );
});

test('OPS-REPORT-DELIVERY-03 uncertain sends retain the provider key and changed authorization prevents sending', async (t) => {
  const capturedKeys: string[] = [];
  let networkAvailable = false;
  const f = await setup(t, async (message, key) => {
    assert.equal(message.to, addr('staff'));
    capturedKeys.push(key);
    if (!networkAvailable) throw new Error('capture: acceptance unknown');
    return 'capture-confirmed';
  });
  await f.owner.query("UPDATE app.users SET role='commuter',is_superadmin=false WHERE id=$1", [
    f.people.lead,
  ]);
  const first = await f.mail.drain(10);
  assert.equal(first.cancelled, 1);
  assert.equal(first.retried, 1);
  assert.equal((await f.recipient('lead')).attempts[0].reason, 'report_access_changed');
  const pending = await f.recipient('staff');
  assert.equal(pending.deliveryStatus, 'retrying');
  assert.equal(pending.retryAvailable, false);
  assert.equal((await f.retry('staff', pending.attempts[0].id)).statusCode, 409);
  await f.owner.query('UPDATE app.email_outbox SET next_attempt_at=clock_timestamp() WHERE id=$1', [
    pending.attempts[0].id,
  ]);
  networkAvailable = true;
  assert.equal((await f.mail.drain(10)).accepted, 1);
  assert.equal(capturedKeys.length, 2);
  assert.equal(capturedKeys[0], capturedKeys[1]);
  assert.equal((await f.recipient('staff')).attempts[0].transportAttempts, 2);
  assert.equal((await f.detail()).deliveredCount, null);
});

test('OPS-REPORT-DELIVERY-04 a changed mailbox or an expired ambiguity window cannot create another handoff', async (t) => {
  const f = await setup(t, async () => {
    throw new Error('Unexpected captured handoff');
  });
  const unconfirmed = (await f.recipient('staff')).attempts[0].id;
  await f.owner.query(
    "UPDATE app.email_outbox SET first_attempt_at=clock_timestamp()-interval '24 hours' WHERE id=$1",
    [unconfirmed],
  );
  await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [
    f.people.lead,
    addr('changed'),
  ]);
  const result = await f.mail.drain(10);
  assert.equal(result.unknown, 1);
  assert.equal(result.cancelled, 1);
  assert.equal(result.retried, 0);
  const staff = await f.recipient('staff');
  assert.equal(staff.deliveryStatus, 'unknown');
  assert.equal(staff.attempts[0].reason, 'retry_window_elapsed');
  assert.equal((await f.retry('staff', unconfirmed)).statusCode, 409);
  assert.equal((await f.recipient('lead')).attempts[0].reason, 'report_access_changed');
});

// The transport boundary is injected. No live endpoint is contacted.
test('OPS-REPORT-DELIVERY-WIRE preserves the attachment and key and treats HTTP timeouts as ambiguous', async () => {
  const path = '84a5e957-9039-404d-9725-2b2fbd319dfc';
  const key = 'trotxi-email/' + path;
  const message = {
    from: 'Review <review@example.invalid>',
    to: 'recipient@example.invalid',
    subject: 'Network activity',
    text: 'Attached',
    attachments: [
      { filename: 'run.csv', content: Buffer.from('date,trips\r\n').toString('base64') },
    ],
  };
  let response = new Response(JSON.stringify({ id: 'capture-followup' }), { status: 202 });
  const sender = new ResendSender('re_captureonly', async (_url, init) => {
    const headers = new Headers(init!.headers);
    assert.equal(headers.get('Idempotency-Key'), key);
    assert.deepEqual(JSON.parse(String(init!.body)), { ...message, to: [message.to] });
    return response;
  });
  assert.equal(await sender.send(message, key), 'capture-followup');
  response = new Response(null, { status: 408 });
  await assert.rejects(
    () => sender.send(message, key),
    (e: unknown) => e instanceof EmailSendError && e.retryable,
  );
  response = new Response(null, { status: 422 });
  await assert.rejects(
    () => sender.send(message, key),
    (e: unknown) => e instanceof EmailSendError && !e.retryable,
  );
});

test('OPS-REPORT-DELIVERY-BATCH rechecks the whole selected failed set and queues it once', async (t) => {
  let reject = true;
  const calls: string[] = [];
  const f = await setup(
    t,
    async (message, key) => {
      calls.push(message.to);
      if (reject && message.to !== addr('lead')) throw new EmailSendError(false);
      return 'capture-' + key.split('/').at(-1);
    },
    true,
  );
  await f.mail.drain(10);
  const before = await f.detail();
  const candidates = (
    before.recipients as Array<{
      id: string;
      retryAvailable: boolean;
      attempts: Array<{ id: string }>;
    }>
  )
    .filter((r) => r.retryAvailable)
    .map((r) => ({ recipientId: r.id, previousAttemptId: r.attempts[0]!.id }));
  assert.equal(candidates.length, 2);
  assert.deepEqual(before.deliverySummary, {
    recordedRecipientCount: 3,
    queuedCount: 0,
    retryingCount: 0,
    failedCount: 2,
    acceptedCount: 1,
    cancelledCount: 0,
    unknownCount: 0,
    unavailableRecipientCount: 0,
  });
  const path = `${runs}/${f.run}/retry-deliveries`;
  const batch = (recipients: typeof candidates, who = 'owner', key = randomUUID()) =>
    f.call('POST', path, who, { recipients }, undefined, key);
  assert.equal((await batch(candidates, 'second')).statusCode, 404);
  assert.equal((await batch(candidates.slice(0, 1))).statusCode, 409);
  assert.equal((await batch([candidates[0]!, candidates[0]!])).statusCode, 400);
  await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [
    f.people.second,
    addr('revoked'),
  ]);
  assert.equal((await batch(candidates)).statusCode, 409);
  assert.equal((await f.recipient('staff')).attempts.length, 1);
  await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [
    f.people.second,
    addr('second'),
  ]);
  const wrongIdentity = [candidates[0]!, { ...candidates[1]!, previousAttemptId: randomUUID() }];
  assert.equal((await batch(wrongIdentity)).statusCode, 409);
  const another = await f.owner.query(
    `INSERT INTO app.ops_report_runs(schedule_id,due_at,status)
    VALUES($1,'2025-11-01','no_eligible_recipients') RETURNING id`,
    [f.schedule],
  );
  const foreign = await f.call('POST', `${runs}/${another.rows[0].id}/retry-deliveries`, 'owner', {
    recipients: candidates,
  });
  assert.equal(foreign.statusCode, 409);
  reject = false;
  const keys = [randomUUID(), randomUUID()];
  const raced = await Promise.all(keys.map((k) => batch(candidates, 'owner', k)));
  assert.deepEqual(
    raced.map((r) => r.statusCode).sort(),
    [200, 409],
    raced.map((r) => r.body).join('\n'),
  );
  const winner = raced.findIndex((r) => r.statusCode === 200);
  const receipt = raced[winner]!.json().data;
  assert.equal(receipt.id, f.run);
  assert.equal(receipt.deliverySummary.queuedCount, 2);
  assert.equal(calls.length, 3);
  const replay = await batch([...candidates].reverse(), 'owner', keys[winner]!);
  assert.deepEqual(replay.json().data, receipt);
  assert.equal((await f.mail.drain(10)).accepted, 2);
  assert.equal((await f.detail()).deliverySummary.acceptedCount, 3);
  const afterHandoff = await batch(candidates, 'owner', keys[winner]!);
  assert.equal(afterHandoff.statusCode, 200, afterHandoff.body);
  assert.equal(afterHandoff.json().data.deliverySummary.acceptedCount, 3);
  assert.deepEqual(
    (
      await f.owner.query(
        "SELECT response_body FROM app.transport_commands WHERE operation='retryOpsReportDeliveries' AND target=$1",
        [f.run],
      )
    ).rows[0].response_body,
    { data: { id: f.run } },
  );
  assert.equal((await f.detail()).deliveredCount, null);
  assert.equal(calls.filter((to) => to === addr('lead')).length, 1);
  assert.equal(calls.filter((to) => to === addr('staff')).length, 2);
  assert.equal(calls.filter((to) => to === addr('second')).length, 2);
  assert.equal((await batch(candidates)).statusCode, 409);
  assert.equal((await f.mail.drain(10)).considered, 0);
});
