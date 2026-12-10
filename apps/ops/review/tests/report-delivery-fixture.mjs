import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { AuthService } from '../../../../services/api-next/src/auth/service.ts';
import { webAuthnRelyingParty } from '../../../../services/api-next/src/auth/passkeys.ts';
import { newRefresh, hashToken } from '../../../../services/api-next/src/auth/credentials.ts';
import { createTransportApp } from '../../../../services/api-next/src/http/app.ts';
import { TransactionalEmail } from '../../../../services/api-next/src/notifications/email.ts';
import { ResendSender } from '../../../../services/api-next/src/notifications/resend.ts';
import { enqueueDueReportRuns } from '../../../../services/api-next/src/transport/report-schedules.ts';
import { setup } from '../../../../services/api-next/tests/helpers/financial-fixture.ts';

export const reports = '/v1/ops/reports';
export const history = reports + '/runs';
export const schedules = reports + '/schedules';
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const names = {
  accepted: 'Ama Mensah',
  first: 'Ben Owusu',
  second: 'Cora Appiah',
  blocked: 'Dela Aidoo',
  uncertain: 'Esi Antwi',
  unavailable: 'Fari Nyarko',
};

export async function deliveryFixture(t, { serverReceipts = false } = {}) {
  const f = await setup(t),
    captures = [],
    people = {};
  const receiptMessages = new Map();
  const encryptionKey = randomBytes(32);
  const signingKey = randomBytes(32);
  const auth = new AuthService({
    pool: f.runtime,
    access: {
      secret: randomBytes(32),
      issuer: 'trotxi-isolated-report-review',
      audience: 'ops-report-ui',
      ttlSeconds: 900,
    },
    pinSecret: randomBytes(32).toString('hex'),
    cursorSecret: randomBytes(32),
    refreshTtlDays: 1,
    shiftTtlHours: 1,
    passkeys: webAuthnRelyingParty('http://127.0.0.1'),
  });
  await f.owner.query("UPDATE app.users SET display_name='Review schedule owner' WHERE id=$1", [
    f.adminId,
  ]);
  const session = (
    await f.owner.query(
      "INSERT INTO app.auth_sessions(user_id,expires_at,admin_verified_at,admin_passkey_authenticated_at) VALUES($1,clock_timestamp()+interval '1 hour',clock_timestamp(),clock_timestamp()) RETURNING id",
      [f.adminId],
    )
  ).rows[0].id;
  const token = await auth.tokens.sign(
    { userId: f.adminId, sessionId: session },
    'admin',
    new Date(),
    new Date(Date.now() + 900000),
  );
  const refresh = newRefresh();
  await f.owner.query(
    "INSERT INTO app.refresh_credentials(token_hash,session_id,expires_at) VALUES ($1,$2,clock_timestamp()+interval '1 hour')",
    [hashToken(refresh), session],
  );
  const mode = { first: serverReceipts ? 'accept' : 'reject', second: 'reject' };
  const sender = new ResendSender('re_private_fixture', async (address, init) => {
    assert.equal(address, 'https://api.resend.com/emails');
    const msg = JSON.parse(init.body);
    assert.equal(msg.to.length, 1);
    const who = Object.keys(names).find((k) => msg.to[0] === k + '@report-review.invalid');
    assert.ok(
      who && !['blocked', 'unavailable'].includes(who),
      'Ineligible recipient reached the capture boundary',
    );
    const key = new Headers(init.headers).get('idempotency-key');
    const artifact = msg.attachments?.[0];
    assert.ok(key && artifact && msg.attachments.length === 1);
    const outcome = who === 'uncertain' ? 'ambiguous' : (mode[who] ?? 'accept');
    captures.push({
      who,
      recipientId: people[who],
      requestKey: key,
      filename: artifact.filename,
      sha256: digest(Buffer.from(artifact.content, 'base64')),
      outcome,
    });
    if (outcome === 'ambiguous') throw Error('isolated transport timeout');
    if (outcome === 'reject') return new Response(null, { status: 422 });
    const providerId = serverReceipts ? randomUUID() : 'capture-' + key.split('/').at(-1);
    if (serverReceipts) receiptMessages.set(key, { providerId, msg, who });
    return new Response(JSON.stringify({ id: providerId }), { status: 202 });
  });
  const mail = new TransactionalEmail({
    pool: f.runtime,
    encryptionKey,
    staging: true,
    sender,
    reportReceipts: serverReceipts,
  });
  const reportReceipts = serverReceipts
    ? new (
        await import('../../../../services/api-next/src/notifications/report-mail-receipts.ts')
      ).ReportMailReceipts(f.runtime, 'whsec_' + signingKey.toString('base64'), encryptionKey)
    : undefined;
  const app = await createTransportApp({
    pool: f.runtime,
    cursorSecret: randomBytes(32),
    auth,
    reportMail: mail,
    reportReceipts,
    authorizeSession: auth.authorizeActor,
    verifyAccess: auth.tokens.verify,
    coordinateReservations: async () => {
      throw Error('unexpected reservation');
    },
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
  });
  t.after(() => app.close());
  const signedHeaders = {
    'x-trotxi-client': 'ops',
    'x-trotxi-build': '1',
    authorization: 'Bearer ' + token,
  };
  const call = (method, url, payload) =>
    app.inject({
      method,
      url,
      headers: {
        ...signedHeaders,
        ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}),
      },
      ...(payload ? { payload } : {}),
    });
  const read = async (url) => {
    const r = await call('GET', url);
    assert.equal(r.statusCode, 200, r.body);
    return r.json().data;
  };
  for (const [key, name] of Object.entries(names).filter(
    ([key]) => !serverReceipts || ['accepted', 'first'].includes(key),
  )) {
    const addr = key + '@report-review.invalid';
    people[key] = (
      await f.owner.query(
        "INSERT INTO app.users(role,display_name,email) VALUES('admin',$1,$2) RETURNING id",
        [name, addr],
      )
    ).rows[0].id;
    if (key !== 'unavailable')
      await f.owner.query(
        "INSERT INTO app.email_credentials(user_id,email,password_hash,verified_at) VALUES($1,$2,'fixture-verifier',clock_timestamp())",
        [people[key], addr],
      );
  }
  const saved = await call('POST', schedules, {
    name: 'Accra service performance',
    report: 'network_performance',
    format: 'csv',
    frequency: 'monthly',
    localTime: '06:00',
    timezone: 'Africa/Accra',
    recipientIds: Object.values(people),
  });
  assert.equal(saved.statusCode, 201, saved.body);
  const schedule = saved.json().data;
  await f.owner.query(
    "UPDATE app.ops_report_schedules SET next_run_at='2025-02-01T06:00:00Z' WHERE id=$1",
    [schedule.id],
  );
  assert.equal((await enqueueDueReportRuns(f.runtime, 1, mail)).considered, 1);
  const runs = await read(history);
  assert.equal(runs.length, 1);
  const run = runs[0].id;
  const detail = () => read(history + '/' + run),
    file = () => read(history + '/' + run + '/file');
  const pre = await detail();
  if (serverReceipts) {
    assert.equal(pre.recipientCount, 2);
    assert.equal((await mail.drain(10)).accepted, 2);
    const receiptEvent = async (
      outboxId,
      {
        recipient,
        providerId,
        invalidSignature = false,
        eventId = randomUUID(),
        date = new Date().toISOString(),
      } = {},
    ) => {
      const item = [...receiptMessages.entries()].find(([key]) =>
        key.endsWith('/' + outboxId),
      )?.[1];
      assert.ok(item, 'The signed event must correspond to an actual captured HTTP handoff');
      const { msg } = item;
      const payload = JSON.stringify({
        type: 'email.delivered',
        created_at: date,
        data: {
          created_at: date,
          email_id: providerId ?? item.providerId,
          from: msg.from,
          to: recipient ? [recipient] : msg.to,
          subject: msg.subject,
          tags: Object.fromEntries(msg.tags.map((tag) => [tag.name, tag.value])),
        },
      });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const mac = createHmac('sha256', invalidSignature ? randomBytes(32) : signingKey)
        .update(eventId + '.' + timestamp + '.' + payload)
        .digest('base64');
      const result = await app.inject({
        method: 'POST',
        url: '/webhooks/resend',
        payload,
        headers: {
          'content-type': 'application/json',
          'svix-id': eventId,
          'svix-timestamp': timestamp,
          'svix-signature': 'v1,' + mac,
        },
      });
      return { status: result.statusCode, body: result.body, eventId, date };
    };
    return {
      app,
      auth,
      owner: f.owner,
      ownerId: f.adminId,
      read,
      refresh,
      schedule,
      run,
      people,
      detail,
      originalFile: await file(),
      captures,
      receiptEvent,
    };
  }
  assert.equal(pre.recipientCount, 6);
  assert.equal(pre.deliverySummary.queuedCount, 5);
  assert.equal(captures.length, 0);
  const setRole = (who, role) =>
    f.owner.query('UPDATE app.users SET role=$2 WHERE id=$1', [people[who], role]);
  await setRole('blocked', 'commuter');
  const drained = await mail.drain(10);
  assert.deepEqual(
    [drained.accepted, drained.failed, drained.cancelled, drained.retried],
    [1, 2, 1, 1],
  );
  const initial = await detail();
  // Freeze the captured timeout's existing internal retry until a later service window.
  const ambiguous = initial.recipients.find((p) => p.id === people.uncertain);
  await f.owner.query(
    "UPDATE app.email_outbox SET next_attempt_at=clock_timestamp()+interval '1 day' WHERE id=$1",
    [ambiguous.attempts[0].id],
  );
  assert.deepEqual(initial.deliverySummary, {
    recordedRecipientCount: 5,
    unavailableRecipientCount: 1,
    queuedCount: 0,
    retryingCount: 1,
    acceptedCount: 1,
    failedCount: 2,
    cancelledCount: 1,
    unknownCount: 0,
  });
  assert.equal(initial.deliveredCount, null);
  const originalFile = await file();
  assert.ok(
    captures.every(
      (c) =>
        c.sha256 === originalFile.sha256 && c.filename === 'network-performance-' + run + '.csv',
    ),
  );
  return {
    app,
    auth,
    owner: f.owner,
    ownerId: f.adminId,
    read,
    mail,
    mode,
    refresh,
    schedule,
    run,
    people,
    detail,
    originalFile,
    initial,
    pre,
    drained,
    captures,
    setRole,
  };
}
