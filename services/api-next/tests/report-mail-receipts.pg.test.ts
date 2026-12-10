import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { createTransportApp } from '../src/http/app.js';
import { TransactionalEmail } from '../src/notifications/email.js';
import { ReportMailReceipts } from '../src/notifications/report-mail-receipts.js';
import { EmailSendError, type EmailMessage } from '../src/notifications/resend.js';
import { enqueueDueReportRuns } from '../src/transport/report-schedules.js';
import { supportFixture } from './helpers/support-case-fixture.js';

const runs = '/v1/ops/reports/runs',
  schedules = '/v1/ops/reports/schedules',
  hook = '/webhooks/resend';
type Capture = { message: EmailMessage; provider: string; at: string };
async function fixture(t: TestContext, enabled = true) {
  const key = randomBytes(32),
    secret = randomBytes(32);
  let mail: TransactionalEmail;
  const f = await supportFixture(t, undefined, {
    queueReport: (...args) => mail.queueReport(...args),
  });
  const captures = new Map<string, Capture>(),
    outcomes = new Map<string, string>();
  mail = new TransactionalEmail({
    pool: f.runtime,
    encryptionKey: key,
    staging: true,
    reportReceipts: enabled,
    sender: {
      async send(message) {
        const provider = randomUUID();
        captures.set(message.to, { message, provider, at: new Date().toISOString() });
        const state = outcomes.get(message.to);
        if (state === 'ambiguous') throw Error('Isolated timeout');
        if (state === 'rejected') throw new EmailSendError(false);
        return provider;
      },
    },
  });
  const receiver = await createTransportApp({
    pool: f.runtime,
    cursorSecret: randomBytes(32),
    ...(enabled
      ? {
          reportReceipts: new ReportMailReceipts(
            f.runtime,
            'whsec_' + secret.toString('base64'),
            key,
          ),
        }
      : {}),
    authorizeSession: f.dependencies.authorizeSession,
    verifyAccess: async () => null,
    coordinateReservations: async () => {
      throw Error('Unexpected write');
    },
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
  });
  t.after(() => receiver.close());
  const address = (name: string) => name + '@delivery-review.invalid';
  for (const name of ['staff', 'lead']) {
    await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [
      f.people[name],
      address(name),
    ]);
    await f.owner.query(
      "INSERT INTO app.email_credentials(user_id,email,password_hash,verified_at) VALUES ($1,$2,'fixture-verifier',clock_timestamp())",
      [f.people[name], address(name)],
    );
  }
  const saved = await f.call('POST', schedules, 'owner', {
    name: 'Verified service summary',
    report: 'network_performance',
    format: 'csv',
    frequency: 'weekly',
    localTime: '06:00',
    timezone: 'Africa/Accra',
    recipientIds: [f.people.staff, f.people.lead],
  });
  assert.equal(saved.statusCode, 201, saved.body);
  await f.owner.query("UPDATE app.ops_report_schedules SET next_run_at='2025-02-01' WHERE id=$1", [
    saved.json().data.id,
  ]);
  await enqueueDueReportRuns(f.runtime, 1, mail);
  const run = (await f.call('GET', runs)).json().data[0].id;
  const detail = async () => {
    const r = await f.call('GET', runs + '/' + run);
    assert.equal(r.statusCode, 200, r.body);
    return r.json().data;
  };
  function event(name: string) {
    const c = captures.get(address(name))!;
    return {
      type: 'email.delivered',
      created_at: c.at,
      data: {
        created_at: c.at,
        email_id: c.provider,
        from: c.message.from,
        to: [c.message.to],
        tags: Object.fromEntries((c.message.tags ?? []).map((t) => [t.name, t.value])),
      },
    };
  }
  async function post(
    payload: unknown,
    id = 'msg_' + randomUUID(),
    options: { clock?: number; key?: Buffer; mutateBody?: boolean } = {},
  ) {
    const body = JSON.stringify(payload),
      ts = String(options.clock ?? Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', options.key ?? secret)
      .update(id + '.' + ts + '.' + body)
      .digest('base64');
    return receiver.inject({
      method: 'POST',
      url: hook,
      headers: {
        'content-type': 'application/json',
        'svix-id': id,
        'svix-timestamp': ts,
        'svix-signature': 'v2,unknown v1,' + sig,
      },
      payload: body + (options.mutateBody ? ' ' : ''),
    });
  }
  const receiptCount = async () =>
    (await f.owner.query('SELECT count(*)::int AS n FROM app.report_mail_receipts')).rows[0].n;
  return { ...f, mail, captures, outcomes, address, post, event, detail, run, receiptCount };
}

test('OPS-REPORT-RECEIPT-01 signed recipient mail-server acceptance and exact retry identity', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.detail()).mailServerConfirmedCount, null);
  f.outcomes.set(f.address('lead'), 'ambiguous');
  await f.mail.drain(10);
  assert.equal((await f.detail()).mailServerConfirmedCount, 0);
  assert.equal((await f.detail()).deliveredCount, null);
  const accepted = f.event('staff'),
    uncertain = f.event('lead');
  const id = 'msg_' + randomUUID();
  // The ambiguous attempt cannot consume an ID already bound to a different outgoing email.
  const wrongId = { ...uncertain, data: { ...uncertain.data, email_id: accepted.data.email_id } };
  assert.equal((await f.post(wrongId)).statusCode, 200);
  assert.equal(await f.receiptCount(), 0);
  for (const r of await Promise.all([
    f.post(accepted, id),
    f.post(accepted, id),
    f.post(accepted, id),
  ]))
    assert.equal(r.statusCode, 200, r.body);
  assert.equal(await f.receiptCount(), 1);
  const partial = await f.detail();
  assert.equal(partial.mailServerConfirmedCount, 1);
  assert.equal(partial.deliveredCount, null);
  const by = (d: typeof partial, k: string) =>
    d.recipients.find((p: { id: string }) => p.id === f.people[k]);
  assert.equal(by(partial, 'staff').attempts[0].mailServerAcceptedAt, accepted.created_at);
  assert.equal(by(partial, 'lead').mailServerAcceptedAt, null);
  assert.equal(by(partial, 'lead').deliveryStatus, 'retrying');
  assert.equal((await f.post(uncertain, id)).statusCode, 200);
  assert.equal(await f.receiptCount(), 1);
  assert.equal((await f.post(uncertain)).statusCode, 200);
  assert.equal(await f.receiptCount(), 2);
  const completed = await f.detail();
  assert.equal(completed.deliveredCount, 2);
  assert.equal(completed.mailServerConfirmedCount, 2);
  assert.equal(by(completed, 'lead').deliveryStatus, 'accepted');
  assert.equal(by(completed, 'lead').attempts[0].providerAcceptanceId, uncertain.data.email_id);
  assert.equal(by(completed, 'lead').attempts.length, 1);
  const list = (await f.call('GET', runs)).json().data;
  assert.equal(list[0].mailServerConfirmedCount, 2);
  const schedule = (await f.call('GET', schedules)).json().data[0];
  assert.equal(
    (await f.call('GET', schedules + '/' + schedule.id + '/runs')).json().data[0].deliveredCount,
    2,
  );
  assert.equal((await f.mail.drain(10)).considered, 0);
  assert.equal((await f.call('GET', runs + '/' + f.run, 'second')).statusCode, 404);
});

test('OPS-REPORT-RECEIPT-02 verify bytes, clock, exact address, sender, provider and signed tag binding before recording', async (t) => {
  const f = await fixture(t);
  await f.mail.drain(10);
  const valid = f.event('lead');
  for (const opts of [
    { key: randomBytes(32) },
    { mutateBody: true },
    { clock: Math.floor(Date.now() / 1000) - 600 },
    { clock: Math.floor(Date.now() / 1000) + 600 },
  ]) {
    const received = await f.post(valid, undefined, opts);
    assert.equal(
      received.statusCode,
      401,
      JSON.stringify({ keys: Object.keys(opts), status: received.statusCode, body: received.body }),
    );
  }
  const attempts = [
    { ...valid, type: 'email.opened' },
    { ...valid, created_at: '2001-01-01T00:00:00.000Z' },
    { ...valid, data: { ...valid.data, from: 'Elsewhere <reports@example.invalid>' } },
    { ...valid, data: { ...valid.data, to: [f.address('staff')] } },
    { ...valid, data: { ...valid.data, to: [...valid.data.to, f.address('staff')] } },
    { ...valid, data: { ...valid.data, email_id: randomUUID() } },
    { ...valid, data: { ...valid.data, tags: {} } },
    { ...valid, data: { ...valid.data, tags: f.event('staff').data.tags } },
    {
      ...valid,
      data: { ...valid.data, tags: { ...valid.data.tags, trotxi_binding: '0'.repeat(64) } },
    },
  ];
  for (const event of attempts) assert.equal((await f.post(event)).statusCode, 200);
  assert.equal(await f.receiptCount(), 0);
  assert.equal((await f.detail()).mailServerConfirmedCount, 0);
  await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [
    f.people.lead,
    'changed@delivery-review.invalid',
  ]);
  assert.equal((await f.post(valid)).statusCode, 200);
  assert.equal((await f.detail()).mailServerConfirmedCount, 1);
  await f.post({ ...valid, type: 'email.delivery_delayed' });
  await f.post(valid);
  assert.equal(await f.receiptCount(), 1);
  assert.equal(
    (await f.detail()).recipients.find((p: { id: string }) => p.id === f.people.lead)
      .mailServerAcceptedAt,
    valid.created_at,
  );
});

test('OPS-REPORT-RECEIPT-03 confirmed older attempt suppresses queued retry and prevents manual redelivery', async (t) => {
  const f = await fixture(t);
  f.outcomes.set(f.address('staff'), 'rejected');
  await f.mail.drain(10);
  const prior = f.event('staff'),
    d = await f.detail(),
    p = d.recipients.find((r: { id: string }) => r.id === f.people.staff);
  const retry = await f.call('POST', runs + '/' + f.run + '/retry', 'owner', {
    recipientId: p.id,
    previousAttemptId: p.attempts[0].id,
  });
  assert.equal(retry.statusCode, 200, retry.body);
  assert.equal((await f.post(prior)).statusCode, 200);
  assert.equal((await f.mail.drain(10)).considered, 0);
  const now = (await f.detail()).recipients.find((r: { id: string }) => r.id === f.people.staff);
  assert.equal(now.retryAvailable, false);
  assert.equal(now.mailServerAcceptedAt, prior.created_at);
  assert.equal(now.attempts[0].reason, 'prior_report_confirmation');
  assert.equal(now.attempts[0].transportAttempts, 0);
  assert.equal(now.attempts[1].status, 'failed');
  assert.equal(now.attempts[1].mailServerAcceptedAt, prior.created_at);
  assert.equal(
    (
      await f.call('POST', runs + '/' + f.run + '/retry', 'owner', {
        recipientId: p.id,
        previousAttemptId: p.attempts[0].id,
      })
    ).statusCode,
    409,
  );
});

test('OPS-REPORT-RECEIPT-04 previous uninstrumented runs stay unavailable with no webhook registration', async (t) => {
  const f = await fixture(t, false);
  await f.mail.drain(10);
  assert.equal((await f.post(f.event('staff'))).statusCode, 404);
  assert.equal(await f.receiptCount(), 0);
  assert.equal((await f.detail()).mailServerConfirmedCount, null);
});
