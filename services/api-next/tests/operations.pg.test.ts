import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers/financial-fixture.js';
import { createTransportApp } from '../src/http/app.js';
import { TransportError } from '../src/transport/errors.js';

async function fixture(t: TestContext, schedulerEnabled = false) {
  const f = await setup(t);
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [f.adminId]);
  await f.owner.query(
    "UPDATE app.users SET display_name='Pilot Operator',email='ops@example.com' WHERE id=$1",
    [f.adminId],
  );
  const actor = { userId: f.adminId, sessionId: f.adminId };
  const additional = new Map<string, { userId: string; sessionId: string }>();
  const app = await createTransportApp({
    pool: f.runtime,
    schedulerEnabled,
    cursorSecret: Buffer.alloc(32, 29),
    authorizeSession: f.dependencies.authorizeSession,
    verifyAccess: async (header) =>
      header === 'Bearer ops'
        ? actor
        : header === 'Bearer rider'
          ? f.actor
          : (additional.get(header) ?? null),
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
    coordinateReservations: async () => {
      throw new TransportError(503, 'unavailable', 'Not wired in this read-only slice.');
    },
  });
  t.after(() => app.close());
  const get = (url: string) =>
    app.inject({
      method: 'GET',
      url,
      headers: { authorization: 'Bearer ops', 'x-trotxi-client': 'ops', 'x-trotxi-build': '9' },
    });
  return { ...f, get, app, additional };
}

test('OPS-AUDIT-PRIV-01 counts enabled superadmins independently of paging and audit activity', async (t) => {
  const f = await fixture(t);
  const url = '/v1/ops/audit/access-summary';
  const count = async () => {
    const response = await f.get(url);
    assert.equal(response.statusCode, 200, response.body);
    assert.deepEqual(Object.keys(response.json().data), ['activeSuperadmins']);
    return response.json().data.activeSuperadmins;
  };
  assert.equal(await count(), 0);
  await f.owner.query("INSERT INTO app.users(role) SELECT 'admin' FROM generate_series(1,202)");
  await f.owner.query("INSERT INTO app.users(role,ops_invite_pending) VALUES('admin',true)");
  await f.owner.query(
    "INSERT INTO app.ops_invitations(email,name,token_hash,inviter_id,expires_at) VALUES('pending@example.invalid','Pending invitation','fixture',$1,clock_timestamp()+interval '1 day')",
    [f.adminId],
  );
  const added = await f.owner.query(
    "INSERT INTO app.users(role,is_superadmin) VALUES('admin',true),('admin',true) RETURNING id",
  );
  assert.equal(await count(), 2);
  // The person is not present in an audit event or active session. The current grant is sufficient.
  await f.owner.query('UPDATE app.users SET is_superadmin=false WHERE id=$1', [added.rows[1].id]);
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    added.rows[1].id,
  ]);
  assert.equal(await count(), 1);
  assert.equal((await f.get(url + '?limit=1')).statusCode, 400);
  const forbidden = await f.app.inject({
    method: 'GET',
    url,
    headers: { authorization: 'Bearer rider', 'x-trotxi-client': 'ops', 'x-trotxi-build': '9' },
  });
  assert.equal(forbidden.statusCode, 403);
  await f.owner.query('UPDATE app.test_fin_sessions SET active=false WHERE user_id=$1', [
    f.adminId,
  ]);
  assert.notEqual((await f.get(url)).statusCode, 200);
});

test('OPS-READ-01 operator, rider, delivery, audit and report reads compile against the reviewed schema', async (t) => {
  const f = await fixture(t);
  await f.owner.query(
    `INSERT INTO app.admin_passkey_events(user_id,actor_user_id,action)
     VALUES ($1,$1,'verified')`,
    [f.adminId],
  );
  await f.owner.query(
    `INSERT INTO app.account_restrictions(user_id,actor_user_id,reason,review_at)
     VALUES ($1,$2,'Support review',clock_timestamp()+interval '7 days')`,
    [f.actor.userId, f.adminId],
  );

  const operators = await f.get('/v1/ops/operators');
  assert.equal(operators.statusCode, 200, operators.body);
  assert.equal(operators.json().data[0].displayName, 'Pilot Operator');

  const rider = await f.get(`/v1/ops/riders/${f.actor.userId}`);
  assert.equal(rider.statusCode, 200, rider.body);
  assert.equal(rider.json().data.restrictions.length, 1);
  assert.equal(rider.json().data.restrictions[0].active, true);

  const deliveries = await f.get('/v1/ops/deliveries?channel=email');
  assert.equal(deliveries.statusCode, 200, deliveries.body);
  assert.deepEqual(deliveries.json().data, []);

  const audit = await f.get('/v1/ops/audit-events?area=security');
  assert.equal(audit.statusCode, 200, audit.body);
  assert.equal(audit.json().data[0].action, 'verified');

  const report = await f.get('/v1/ops/reports/summary?fromDate=2026-01-01&toDate=2026-12-31');
  assert.equal(report.statusCode, 200, report.body);
  assert.equal(report.json().data.riders.restricted, 1);
  assert.deepEqual(report.json().data.payments.collected, { amountMinor: 0, currency: 'GHS' });
});

test('OPS-READ-08 push history identifies the original alert without exposing another inbox', async (t) => {
  const f = await fixture(t);
  const device = (
    await f.owner.query(
      `INSERT INTO app.push_devices(user_id,platform,token_digest,revoked_at)
       VALUES ($1,'android',repeat('a',64),clock_timestamp()) RETURNING id`,
      [f.actor.userId],
    )
  ).rows[0].id;
  await f.owner.query(
    `WITH notices AS (
       INSERT INTO app.rider_notifications(user_id,kind,source_id,target_type,target_id)
       VALUES ($1,'standby_offered',gen_random_uuid(),'standby',gen_random_uuid()),
              ($1,'trip_sharing_request',gen_random_uuid(),'reservation',gen_random_uuid()),
              ($2,'trip_sharing_declined',gen_random_uuid(),'shared_trip',gen_random_uuid())
       RETURNING id
     )
     INSERT INTO app.push_deliveries(user_id,device_id,rider_notification_id)
     SELECT $1,$3,id FROM notices`,
    [f.actor.userId, f.other.userId, device],
  );
  await f.owner.query(
    `WITH seat AS (
       INSERT INTO app.reservations(user_id,direction,service_date,status,source)
       VALUES ($1,'outbound',current_date,'pending','confirmation') RETURNING id
     )
     INSERT INTO app.push_deliveries(user_id,device_id,reservation_id,bus_near_reservation_id)
     SELECT $1,$2,CASE WHEN n=1 THEN id END,CASE WHEN n=2 THEN id END
     FROM seat,generate_series(1,2) n`,
    [f.actor.userId, device],
  );
  await f.owner.query(
    `WITH trip AS (
       INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at)
       SELECT id,pattern_version_id,departure_id,current_date,clock_timestamp()
       FROM app.service_schedules WHERE id=$1 RETURNING id
     ), event AS (
       INSERT INTO app.trip_events(trip_id,actor_user_id,operation,reason,before_state,after_state)
       SELECT id,$2,'assign','Fixture assignment','{}','{}' FROM trip RETURNING id
     )
     INSERT INTO app.push_deliveries(user_id,device_id,trip_event_id) SELECT $3,$4,id FROM event`,
    [f.input.legs[0]!.scheduleId, f.adminId, f.actor.userId, device],
  );
  const response = await f.get('/v1/ops/deliveries?channel=push');
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(
    response
      .json()
      .data.map((row: { kind: string }) => row.kind)
      .sort(),
    [
      'bus_near',
      'driver_schedule',
      'inbox_update',
      'reservation_prompt',
      'standby_offered',
      'trip_sharing_request',
    ],
  );
  assert.ok(!response.body.includes(f.other.userId));
  assert.doesNotMatch(response.body, /sourceId|targetId|deviceId|token/);
});

test('OPS-READ-02 filters are validated and cursors are bound to them', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.get('/v1/ops/deliveries?channel=sms')).statusCode, 400);
  assert.equal((await f.get('/v1/ops/audit-events?area=payments')).statusCode, 200);
  assert.equal((await f.get('/v1/ops/audit-events?actorId=not-a-uuid')).statusCode, 400);
  assert.equal((await f.get('/v1/ops/audit-events?fromDate=0000-01-01')).statusCode, 400);
  assert.equal(
    (await f.get('/v1/ops/audit-events?fromDate=2026-12-31&toDate=2026-01-01')).statusCode,
    400,
  );
  for (const dates of ['toDate=2026-99-99', 'fromDate=2026-02-30', 'toDate=0000-01-02']) {
    assert.equal((await f.get('/v1/ops/reports/summary?' + dates)).statusCode, 400);
  }
  await f.owner.query(
    "INSERT INTO app.admin_passkey_events(user_id,actor_user_id,action) VALUES ($1,$1,'verified'),($1,$1,'registered')",
    [f.adminId],
  );
  const first = await f.get('/v1/ops/audit-events?area=security&limit=1');
  assert.equal(first.statusCode, 200, first.body);
  const cursor = first.json().page.nextCursor as string;
  assert.ok(cursor);
  assert.equal(
    (
      await f.get(
        `/v1/ops/audit-events?area=security&action=verified&cursor=${encodeURIComponent(cursor)}`,
      )
    ).statusCode,
    400,
  );
  const byActor = await f.get(
    `/v1/ops/audit-events?area=security&actorId=${f.adminId}&targetId=${f.adminId}`,
  );
  assert.equal(byActor.statusCode, 200, byActor.body);
  assert.equal(byActor.json().data.length, 2);
  assert.deepEqual(
    (await f.get('/v1/ops/audit-events?area=security&fromDate=2020-01-01&toDate=2020-01-31')).json()
      .data,
    [],
  );
  assert.equal(
    (await f.get('/v1/ops/reports/summary?fromDate=2026-12-31&toDate=2026-01-01')).statusCode,
    400,
  );
  assert.equal((await f.get('/v1/ops/riders/not-a-uuid')).statusCode, 404);
});

test('OPS-READ-ERASURE: status read exposes only local cleanup facts, not retained identities', async (t) => {
  const f = await fixture(t);
  await f.owner.query(
    `INSERT INTO app.account_erasures(user_id,session_id,sessions_revoked,devices_revoked,identities_scrubbed)
     VALUES ($1,$2,2,1,1)`,
    [f.actor.userId, f.adminId],
  );
  await f.owner.query(
    "INSERT INTO app.erasure_tasks(user_id,kind,reference) VALUES ($1,'avatar_object','test-object')",
    [f.actor.userId],
  );
  const response = await f.get('/v1/ops/account-erasures?limit=1');
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(
    response.json().data.map((row: any) => row.userId),
    [f.actor.userId],
  );
  assert.equal(response.json().data[0].trackedCleanupState, 'pending');
  assert.equal(response.json().data[0].trackedPending, 1);
  assert.ok(!response.body.includes('ops@example.com'));
  assert.equal((await f.get('/v1/ops/account-erasures?search=email')).statusCode, 400);
});

test('OPS-READ-05 payment decisions and refund intents are visible without receipt payloads', async (t) => {
  const f = await fixture(t);
  const purchase = await f.buy();
  const event = (
    await f.owner.query(
      "INSERT INTO app.payment_events(environment,source,payload_hash,ciphertext) VALUES ('test','verify',repeat('a',64),decode(repeat('ab',29),'hex')) RETURNING id",
    )
  ).rows[0].id as string;
  const review = (
    await f.owner.query(
      "INSERT INTO app.payment_reviews(purchase_id,kind,reason,amount_pesewas,event_id) VALUES ($1,'manual_review','late_success',0,$2) RETURNING id",
      [purchase.id, event],
    )
  ).rows[0].id as string;
  const secretResponse = { privateProviderPayload: 'must-not-appear' };
  await f.owner.query(
    "INSERT INTO app.payment_review_commands(actor_user_id,review_id,key_hash,input_hash,decision,reason,response_body) VALUES ($1,$2,repeat('c',64),repeat('d',64),'resolved','Verified with provider',$3)",
    [f.adminId, review, secretResponse],
  );
  await f.owner.query(
    "UPDATE app.payment_attempts SET state='successful',provider_transaction_id='12345',paid_at=clock_timestamp() WHERE id=$1",
    [purchase.attempt.id],
  );
  const collection = (
    await f.owner.query(
      "INSERT INTO app.payment_collections(attempt_id,purchase_id,user_id,environment,provider_transaction_id,amount_pesewas,currency,paid_at,event_id) VALUES ($1,$2,$3,'test','12345',$4,'GHS',clock_timestamp(),$5) RETURNING id",
      [purchase.attempt.id, purchase.id, f.actor.userId, purchase.cashDuePesewas, event],
    )
  ).rows[0].id as string;
  await f.owner.query(
    "INSERT INTO app.refund_initiations(purchase_id,collection_id,actor_user_id,amount_pesewas,reason,key_hash,input_hash) VALUES ($1,$2,$3,100,'Duplicate test payment',repeat('e',64),repeat('f',64))",
    [purchase.id, collection, f.adminId],
  );
  const response = await f.get(
    `/v1/ops/audit-events?area=payments&actorId=${f.adminId}&action=resolvePaymentReview%3Aresolved&targetId=${review}`,
  );
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().data.length, 1);
  assert.equal(response.json().data[0].reason, 'Verified with provider');
  assert.equal(response.body.includes('must-not-appear'), false);
  const refunds = await f.get(
    `/v1/ops/audit-events?area=payments&action=initiateRefund&targetId=${purchase.id}`,
  );
  assert.equal(refunds.statusCode, 200, refunds.body);
  assert.equal(refunds.json().data[0].reason, 'Duplicate test payment');
  assert.deepEqual(
    (await f.get(`/v1/ops/audit-events?area=payments&targetId=${f.actor.userId}`)).json().data,
    [],
  );
});

test('OPS-READ-06 role changes retain the actor, target, reason and action in Audit', async (t) => {
  const f = await fixture(t);
  const command = (
    await f.owner.query(
      "INSERT INTO app.config_commands(actor_user_id,operation,target,key_hash,input_hash,response_body) VALUES ($1,'changeRole',$2,repeat('1',64),repeat('2',64),'{}') RETURNING id",
      [f.adminId, f.actor.userId],
    )
  ).rows[0].id as string;
  await f.owner.query(
    "INSERT INTO app.config_events(command_id,actor_user_id,action,target,reason,before_state,after_state) VALUES ($1,$2,'changeRole',$3,'Pilot account administration',$4,$5)",
    [command, f.adminId, f.actor.userId, { role: 'commuter' }, { role: 'admin' }],
  );
  const response = await f.get(
    `/v1/ops/audit-events?area=configuration&actorId=${f.adminId}&action=changeRole&targetId=${f.actor.userId}`,
  );
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(
    response
      .json()
      .data.map((row: { actorId: string; targetId: string; reason: string }) => [
        row.actorId,
        row.targetId,
        row.reason,
      ]),
    [[f.adminId, f.actor.userId, 'Pilot account administration']],
  );
});

test('OPS-READ-07 trip reassignment and configuration changes are traceable by operator', async (t) => {
  const f = await fixture(t);
  const trip = (
    await f.owner.query(
      `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,status)
       SELECT id,pattern_version_id,departure_id,current_date,clock_timestamp(),'scheduled'
       FROM app.service_schedules WHERE id=$1 RETURNING id`,
      [f.input.legs[0]!.scheduleId],
    )
  ).rows[0].id as string;
  await f.owner.query(
    `INSERT INTO app.trip_events(trip_id,actor_user_id,operation,reason,before_state,after_state)
     VALUES ($1,$2,'assign','Pilot reassignment',$3,$4)`,
    [trip, f.adminId, { driverId: null }, { driverId: f.actor.userId }],
  );
  const command = (
    await f.owner.query(
      `INSERT INTO app.config_commands(actor_user_id,operation,target,key_hash,input_hash,response_body)
       VALUES ($1,'setFlag','pilot_feature',repeat('3',64),repeat('4',64),'{}') RETURNING id`,
      [f.adminId],
    )
  ).rows[0].id as string;
  await f.owner.query(
    `INSERT INTO app.config_events(command_id,actor_user_id,action,target,before_state,after_state)
     VALUES ($1,$2,'setFlag','pilot_feature',$3,$4)`,
    [command, f.adminId, { enabled: false }, { enabled: true }],
  );
  for (const [area, action, targetId] of [
    ['trip', 'assign', trip],
    ['configuration', 'setFlag', 'pilot_feature'],
  ]) {
    const response = await f.get(
      `/v1/ops/audit-events?area=${area}&action=${action}&actorId=${f.adminId}&targetId=${targetId}`,
    );
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().data.length, 1);
    assert.equal(response.json().data[0].actorId, f.adminId);
  }
});

test('OPS-READ-03 operator counts exclude revoked credentials and sessions', async (t) => {
  const f = await fixture(t);
  for (const [index, revoked] of [false, false, true].entries()) {
    await f.owner.query(
      `INSERT INTO app.admin_passkeys
       (user_id,credential_id,public_key,device_type,backed_up,created_at,last_used_at,revoked_at)
       VALUES ($1,$2,decode(repeat('aa',32),'hex'),'singleDevice',false,
         clock_timestamp()-interval '2 days',
         clock_timestamp()-$3::interval,
         CASE WHEN $4 THEN clock_timestamp() ELSE NULL END)`,
      [f.adminId, `credential-test-${index}`, `${revoked ? 1 : 2} days`, revoked],
    );
  }
  await f.owner.query(
    `INSERT INTO app.auth_sessions(user_id,created_at,expires_at,revoked_at)
     VALUES ($1,clock_timestamp(),clock_timestamp()+interval '1 day',NULL),
            ($1,clock_timestamp(),clock_timestamp()+interval '1 day',clock_timestamp()),
            ($1,clock_timestamp()-interval '1 day',clock_timestamp()-interval '1 minute',NULL)`,
    [f.adminId],
  );
  const response = await f.get('/v1/ops/operators');
  assert.equal(response.statusCode, 200, response.body);
  const admin = response.json().data.find((row: { id: string }) => row.id === f.adminId);
  assert.equal(admin.passkeyCount, 2);
  assert.equal(admin.activeSessions, 1);
  assert.ok(admin.lastPasskeyUsedAt);
  assert.ok(Date.parse(admin.lastPasskeyUsedAt) < Date.now() - 24 * 3600_000);
});

test('OPS-READ-04 reports a processed refund in its processing window', async (t) => {
  const f = await fixture(t);
  const purchase = await f.buy();
  const event = (
    await f.owner.query(
      `INSERT INTO app.payment_events
       (environment,source,payload_hash,ciphertext,state,processed_at)
       VALUES ('test','webhook',repeat('a',64),decode(repeat('aa',29),'hex'),
         'processed',clock_timestamp()) RETURNING id`,
    )
  ).rows[0].id;
  await f.owner.query(
    `INSERT INTO app.payment_refunds
     (attempt_id,purchase_id,user_id,environment,provider_reference,amount_pesewas,
      state,event_id,created_at,updated_at)
     VALUES ($1,$2,$3,'test','report-refund',100,'processed',$4,
       '2026-01-31T12:00:00Z','2026-02-02T12:00:00Z')`,
    [purchase.attempt.id, purchase.id, f.actor.userId, event],
  );
  const amount = async (from: string, to: string) => {
    const response = await f.get(`/v1/ops/reports/summary?fromDate=${from}&toDate=${to}`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data.payments.refunded.amountMinor;
  };
  assert.equal(await amount('2026-01-01', '2026-01-31'), 0);
  assert.equal(await amount('2026-02-01', '2026-02-28'), 100);
});

test('OPS-HEALTH: reports durable job facts and queue aggregates without payloads or activation', async (t) => {
  const f = await fixture(t, true);
  const start = await f.owner.query(
    `INSERT INTO app.maintenance_run_starts(actor_user_id,operation,origin,started_at)
    VALUES ($1,'scheduler:push:1','worker',clock_timestamp()-interval '20 minutes') RETURNING id`,
    [f.adminId],
  );
  await f.owner.query(
    `INSERT INTO app.maintenance_run_outcomes(run_id,state,status_code,considered_count,failed_count,completed_at)
    VALUES ($1,'failed',503,1,1,clock_timestamp()-interval '19 minutes')`,
    [start.rows[0].id],
  );
  await f.owner.query(
    `INSERT INTO app.email_outbox(user_id,kind,source_id,dedupe_key,payload_ciphertext,created_at,expires_at)
    VALUES ($1,'subscription_active',$1,'health-fixture','opaque-test-evidence',clock_timestamp()-interval '10 minutes',clock_timestamp()+interval '6 days')`,
    [f.actor.userId],
  );
  await f.owner.query(
    `INSERT INTO app.payment_events(environment,source,payload_hash,ciphertext,received_at)
    VALUES ('test','webhook',$1,$2,clock_timestamp()-interval '5 minutes')`,
    ['c'.repeat(64), Buffer.alloc(30, 4)],
  );
  const response = await f.get('/v1/ops/system-health');
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.headers['cache-control'], 'no-store');
  const health = response.json().data;
  assert.equal(health.schedulerEnabled, true);
  assert.equal(health.groups.length, 11);
  assert.ok(health.groups.some((group: { name: string }) => group.name === 'report-schedules'));
  const push = health.groups.find((g: any) => g.name === 'push');
  assert.equal(push.state, 'failed');
  assert.ok(push.lastFailedAt);
  assert.ok(push.nextWindowAt > health.generatedAt);
  assert.equal(health.queues.find((q: any) => q.name === 'email').pending, 1);
  assert.equal(health.queues.find((q: any) => q.name === 'payment_events').pending, 1);
  assert.ok(
    health.queues.find((q: any) => q.name === 'email').oldestPendingAt < health.generatedAt,
  );
  assert.doesNotMatch(response.body, /payload|ciphertext|providerId|userId|opaque-test|email@/);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.maintenance_run_starts')).rows[0].n,
    1,
  );
});

test('OPS-HEALTH: disabled is explicit; authentication, role, revocation and query validation remain enforced', async (t) => {
  const f = await fixture(t);
  const response = await f.get('/v1/ops/system-health');
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().data.schedulerEnabled, false);
  assert.ok(
    response
      .json()
      .data.groups.every((g: any) => g.state === 'disabled' && g.nextWindowAt === null),
  );
  assert.equal((await f.get('/v1/ops/system-health?enable=true')).statusCode, 400);
  const request = (authorization?: string) =>
    f.app.inject({
      method: 'GET',
      url: '/v1/ops/system-health',
      headers: {
        ...(authorization ? { authorization } : {}),
        'x-trotxi-client': 'ops',
        'x-trotxi-build': '9',
      },
    });
  assert.equal((await request()).statusCode, 401);
  assert.equal((await request('Bearer rider')).statusCode, 403);
  await f.owner.query('UPDATE app.test_fin_sessions SET active=false WHERE user_id=$1', [
    f.adminId,
  ]);
  assert.equal((await f.get('/v1/ops/system-health')).statusCode, 401);
});

test('operator messages serialize direct threads, bind reads to participants, paginate and replay sends once', async (t) => {
  const f = await fixture(t);
  const add = async (name: string) => {
    const { rows } = await f.owner.query(
      "INSERT INTO app.users(role,display_name) VALUES ('admin',$1) RETURNING id",
      [name],
    );
    const id = rows[0].id;
    await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [id]);
    f.additional.set('Bearer ' + name, { userId: id, sessionId: id });
    return id;
  };
  const peer = await add('peer');
  await add('outsider');
  const request = (
    method: 'GET' | 'POST',
    url: string,
    who: string,
    key?: string,
    payload?: Record<string, unknown>,
  ) =>
    f.app.inject({
      method,
      url,
      headers: {
        authorization: 'Bearer ' + who,
        'x-trotxi-client': 'ops',
        'x-trotxi-build': '9',
        ...(key ? { 'idempotency-key': key } : {}),
      },
      ...(payload ? { payload } : {}),
    });
  const root = '/v1/ops/conversations';
  const first = await request('POST', root, 'ops', 'start', {
    recipients: [peer],
    text: 'First message',
  });
  assert.equal(first.statusCode, 201, first.body);
  const { conversationId, messageId } = first.json().data,
    thread = root + '/' + conversationId;
  const replay = await request('POST', root, 'ops', 'start', {
    recipients: [peer],
    text: 'First message',
  });
  assert.deepEqual(replay.json(), first.json());
  assert.equal((await request('GET', thread + '/messages', 'outsider')).statusCode, 404);
  assert.equal(
    (await request('POST', thread + '/messages', 'outsider', 'x', { text: 'Blocked' })).statusCode,
    404,
  );
  assert.equal((await request('GET', root, 'outsider')).json().data.length, 0);
  const resumed = await request('POST', root, 'peer', 'continue', {
    recipients: [f.adminId],
    text: 'Reply',
  });
  assert.equal(resumed.statusCode, 201, resumed.body);
  assert.equal(resumed.json().data.conversationId, conversationId);
  const msg = { text: 'Another message' };
  const copies = await Promise.all([
    request('POST', thread + '/messages', 'ops', 'again', msg),
    request('POST', thread + '/messages', 'ops', 'again', msg),
  ]);
  assert.deepEqual(copies[0].json(), copies[1].json());
  assert.equal((await request('GET', root, 'peer')).json().data[0].unread, 2);
  await request('POST', thread + '/read', 'peer', 'read-first', { throughMessageId: messageId });
  assert.equal((await request('GET', root, 'peer')).json().data[0].unread, 1);
  const audit = await f.get('/v1/ops/audit-events?area=communications');
  assert.equal(audit.statusCode, 200, audit.body);
  assert.ok(audit.json().data.some((r: { action: string }) => r.action === 'sendOpsMessage'));
  assert.equal(audit.body.includes(msg.text), false);
  const latest = await request('GET', thread + '/messages?limit=1', 'peer');
  assert.equal(latest.json().data[0].text, 'Another message');
  const older = await request(
    'GET',
    thread + '/messages?limit=1&cursor=' + encodeURIComponent(latest.json().page.nextCursor),
    'peer',
  );
  assert.equal(older.json().data[0].text, 'Reply');
  assert.equal((await request('GET', root, 'rider')).statusCode, 403);
  assert.equal(
    (
      await request('POST', root, 'ops', 'invalid-user', {
        recipients: [f.actor.userId],
        text: 'test',
      })
    ).statusCode,
    404,
  );
});
async function timedSchedule(f: Awaited<ReturnType<typeof fixture>>, minutes: number) {
  const response = await f.app.inject({
    method: 'POST',
    url: '/v1/ops/service-schedules',
    headers: {
      authorization: 'Bearer ops',
      'x-trotxi-client': 'ops',
      'x-trotxi-build': '9',
      'idempotency-key': 'test-reviewed-service-schedule',
    },
    payload: {
      departure: { kind: 'new' },
      patternVersionId: f.input.legs[0]!.patternVersionId,
      serviceWindow: 'morning',
      localDeparture: '07:00',
      plannedDurationMinutes: minutes,
      timeZone: 'Africa/Accra',
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      effectiveFrom: '2025-01-01',
      effectiveTo: null,
    },
  });
  assert.equal(response.statusCode, 201, response.body);
  assert.equal(response.json().data.plannedDurationMinutes, minutes);
  return response.json().data.id as string;
}

test('terminal-arrival reporting snapshots targets and keeps evidence and tolerance boundaries separate', async (t) => {
  const f = await fixture(t);
  const leg = f.input.legs[0]!;
  const {
    rows: [driver],
  } = await f.owner.query("INSERT INTO app.drivers(name) VALUES ('Test captain') RETURNING id");
  const {
    rows: [vehicle],
  } = await f.owner.query(
    "INSERT INTO app.vehicles(plate,capacity) VALUES ('TEST-TIMING',16) RETURNING id",
  );
  const scheduled = await timedSchedule(f, 30);
  const times = ['07:35:00', '07:35:01', '07:20:00', '07:40:00', '07:18:00'];
  for (const [i, time] of times.entries()) {
    const {
      rows: [trip],
    } = await f.owner.query(
      `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,assigned_driver_id,vehicle_id,run_number)
      SELECT id,pattern_version_id,departure_id,'2026-04-14','2026-04-14T07:00Z',$2,$3,$4 FROM app.service_schedules WHERE id=$1 RETURNING id`,
      [i === 4 ? leg.scheduleId : scheduled, driver.id, vehicle.id, i + 1],
    );
    const started = await f.owner.query(
      "UPDATE app.trips SET status='active',started_at='2026-04-14T07:02Z' WHERE id=$1 RETURNING planned_terminal_arrival_at,departure_seat_capacity",
      [trip.id],
    );
    assert.equal(
      started.rows[0].planned_terminal_arrival_at?.toISOString() ?? null,
      i === 4 ? null : '2026-04-14T07:30:00.000Z',
    );
    assert.equal(started.rows[0].departure_seat_capacity, 16);
    await f.owner.query(
      'UPDATE app.trips SET current_stop_occurrence_id=$2,planned_terminal_arrival_at=NULL,departure_seat_capacity=1 WHERE id=$1',
      [trip.id, leg.dropoffOccurrenceId],
    );
    if (i !== 2)
      await f.owner.query(
        `INSERT INTO app.trip_events(trip_id,actor_user_id,operation,before_state,after_state,created_at)
      VALUES($1,$2,$3,'{}',jsonb_build_object('currentStopOccurrenceId',$4::text),$5::timestamptz)`,
        [
          trip.id,
          f.adminId,
          i === 3 ? 'correct_arrival' : 'arrive',
          leg.dropoffOccurrenceId,
          '2026-04-14T' + time + 'Z',
        ],
      );
    await f.owner.query(
      "UPDATE app.trips SET status='completed',completed_at='2026-04-14T08:00Z' WHERE id=$1",
      [trip.id],
    );
  }
  await f.owner.query('UPDATE app.vehicles SET capacity=40 WHERE id=$1', [vehicle.id]);
  const details = await f.get('/v1/ops/reports/summary?fromDate=2026-04-14&toDate=2026-04-14');
  assert.equal(details.statusCode, 200, details.body);
  const r = details.json().data.trips;
  assert.deepEqual(
    [r.completed, r.measuredArrivals, r.onTimeArrivals, r.arrivalToleranceMinutes],
    [5, 2, 1, 5],
  );
  assert.deepEqual([r.measuredDepartures, r.availableSeats], [5, 80]);
  const daily = await f.get('/v1/ops/network/service-day?date=2026-04-14');
  assert.equal(daily.statusCode, 200, daily.body);
  const data = daily.json().data;
  const fixtures = await f.owner.query(
    'SELECT DISTINCT stop_id FROM app.route_pattern_stops WHERE pattern_version_id=$1 ORDER BY stop_id',
    [leg.patternVersionId],
  );
  assert.equal(data.toleranceMinutes, 5);
  assert.equal(data.routes.length, 1);
  assert.deepEqual(
    data.routes[0].stopIds,
    fixtures.rows.map((s) => s.stop_id),
  );
  assert.deepEqual(
    [data.routes[0].completed, data.routes[0].measuredArrivals, data.routes[0].onTimeArrivals],
    [5, 2, 1],
  );
  const empty = await f.get('/v1/ops/network/service-day?date=2001-04-14');
  assert.deepEqual(empty.json().data.routes, []);
  assert.equal((await f.get('/v1/ops/network/service-day?date=2026-02-31')).statusCode, 400);
  const rider = await f.app.inject({
    method: 'GET',
    url: '/v1/ops/network/service-day',
    headers: { authorization: 'Bearer rider', 'x-trotxi-client': 'ops', 'x-trotxi-build': '9' },
  });
  assert.equal(rider.statusCode, 403);
});

test('relief checks require evidence for the full service, exclude collisions and enforce operator access', async (t) => {
  const f = await fixture(t);
  const {
    rows: [v],
  } = await f.owner.query(
    "INSERT INTO app.vehicles(plate,capacity) VALUES ('TEST-RELIEF',18) RETURNING id",
  );
  const {
    rows: [u],
  } = await f.owner.query("INSERT INTO app.users(role) VALUES ('driver') RETURNING id");
  const {
    rows: [d],
  } = await f.owner.query(
    "INSERT INTO app.drivers(user_id,name,license_number,available_from,available_until) VALUES ($1,'Test relief','TEST','2027-04-14T05:00Z','2027-04-14T09:00Z') RETURNING id",
    [u.id],
  );
  await f.owner.query(
    "INSERT INTO app.driver_credentials(driver_id,driver_code,pin_hash,must_change_pin) VALUES($1,'DR-AAAA',repeat('a',64),false)",
    [d.id],
  );
  await f.owner.query("INSERT INTO app.drivers(name) VALUES ('Unconfirmed test')");
  const scheduled = await timedSchedule(f, 45);
  const {
    rows: [trip],
  } = await f.owner.query(
    `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,vehicle_id)
    SELECT id,pattern_version_id,departure_id,'2027-04-14','2027-04-14T07:00Z',$2 FROM app.service_schedules WHERE id=$1 RETURNING id`,
    [scheduled, v.id],
  );
  const url = '/v1/ops/trips/' + trip.id + '/relief-candidates';
  const load = async () => {
    const r = await f.get(url);
    assert.equal(r.statusCode, 200, r.body);
    return r
      .json()
      .data.candidates.find((candidate: { driverId: string }) => candidate.driverId === d.id);
  };
  let candidate = await load();
  assert.deepEqual([candidate.status, candidate.passed, candidate.percent], ['matched', 6, 100]);
  await f.owner.query("UPDATE app.drivers SET available_until='2027-04-14T07:10Z' WHERE id=$1", [
    d.id,
  ]);
  candidate = await load();
  assert.equal(candidate.status, 'unavailable');
  assert.equal(candidate.percent, 83);
  await f.owner.query(
    'UPDATE app.drivers SET available_from=NULL,available_until=NULL WHERE id=$1',
    [d.id],
  );
  candidate = await load();
  assert.equal(candidate.status, 'needs_confirmation');
  await f.owner.query(
    `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,assigned_driver_id,vehicle_id,run_number)
    SELECT id,pattern_version_id,departure_id,'2027-04-14','2027-04-14T07:30Z',$2,$3,2 FROM app.service_schedules WHERE id=$1`,
    [scheduled, d.id, v.id],
  );
  candidate = await load();
  assert.equal(candidate.status, 'unavailable');
  assert.deepEqual(
    candidate.checks
      .filter((v: { state: string }) => v.state === 'failed')
      .map((v: { key: string }) => v.key),
    ['driverSchedule', 'vehicleSchedule'],
  );
  const unauth = await f.app.inject({
    method: 'GET',
    url,
    headers: { authorization: 'Bearer rider', 'x-trotxi-client': 'ops', 'x-trotxi-build': '9' },
  });
  assert.equal(unauth.statusCode, 403);
});

test('OPS-PARTNER-01 route contact resolves the recorded company independently of fleet ownership', async (t) => {
  const f = await fixture(t);
  const route = '/v1/ops/routes/' + f.input.routeId + '/partner';
  const initial = await f.get(route);
  assert.equal(initial.statusCode, 200, initial.body);
  assert.deepEqual(initial.json().data, { routeId: f.input.routeId, operator: null });
  const {
    rows: [first, second],
  } = await f.owner.query(
    "INSERT INTO app.fleet_operators(name,fleet_desk) VALUES ('Review Fleet',null),('Review Fleet','North desk') RETURNING id",
  );
  await f.owner.query('UPDATE app.routes SET fleet_operator_id=$1 WHERE id=$2', [
    second.id,
    f.input.routeId,
  ]);
  await f.owner.query(
    "INSERT INTO app.vehicles(plate,capacity,owner_operator_id) VALUES ('QA-PARTNER',12,$1)",
    [first.id],
  );
  const { operator } = (await f.get(route)).json().data;
  assert.deepEqual(operator, {
    id: second.id,
    name: 'Review Fleet',
    fleetDesk: 'North desk',
    phone: null,
    email: null,
  });
  const profile = '/v1/ops/fleet-companies/';
  assert.equal((await f.get(profile + second.id)).json().data.recordedVehicles, 0);
  assert.equal((await f.get(profile + first.id)).json().data.recordedVehicles, 1);
  await f.owner.query(
    "UPDATE app.fleet_operators SET contact_email='desk@example.invalid' WHERE id=$1",
    [second.id],
  );
  assert.equal(
    (await f.get(profile + second.id)).json().data.operator.email,
    'desk@example.invalid',
  );
  assert.equal((await f.get(route)).json().data.operator.email, 'desk@example.invalid');
  assert.equal((await f.get(profile + f.adminId)).statusCode, 404);
  const denied = await f.app.inject({
    method: 'GET',
    url: route,
    headers: {
      authorization: 'Bearer rider',
      'x-trotxi-client': 'ops',
      'x-trotxi-build': '9',
    },
  });
  assert.equal(denied.statusCode, 403, denied.body);
});

test('OPS-PARTNER-02 company directory, owned vehicles and versioned saves retain independent relations', async (t) => {
  const f = await fixture(t);
  const [north, south] = (
    await f.owner.query(
      "INSERT INTO app.fleet_operators(name,region) VALUES ('Fixture operator','North'),('Fixture operator','South') RETURNING id",
    )
  ).rows;
  const [a, b] = (
    await f.owner.query(
      "INSERT INTO app.vehicles(plate,capacity,owner_operator_id) VALUES ('FIX A',16,$1),('FIX B',18,$1),('FIX C',14,$2) RETURNING id",
      [north.id, south.id],
    )
  ).rows;
  await f.owner.query('UPDATE app.vehicles SET archived_at=clock_timestamp() WHERE id=$1', [b.id]);
  await f.owner.query('UPDATE app.routes SET fleet_operator_id=$1 WHERE id=$2', [
    south.id,
    f.input.routeId,
  ]);
  const directory = '/v1/ops/fleet-companies';
  const profile = directory + '/' + north.id;
  const list = await f.get(directory + '?q=north');
  assert.equal(list.statusCode, 200, list.body);
  assert.deepEqual(
    list.json().data.map((c: { id: string }) => c.id),
    [north.id],
  );
  const vehicles = await f.get(profile + '/vehicles');
  assert.equal(vehicles.statusCode, 200, vehicles.body);
  assert.deepEqual(vehicles.json().data, [{ id: a.id, plate: 'FIX A', label: null, capacity: 16 }]);
  const get = await f.get(profile);
  assert.equal(get.statusCode, 200, get.body);
  const old = get.json().data;
  assert.equal(old.operatingPool, null);
  assert.equal(old.recordedVehicles, 1);
  const payload = {
    depot: 'Fixture depot',
    operatingPool: 'North pool',
    recordResponsibility: 'Fleet desk',
    fleetDesk: 'Fleet coordination',
  };
  const patch = (
    key: string,
    token?: string,
    body: Record<string, unknown> = payload,
    bearer = 'ops',
  ) =>
    f.app.inject({
      method: 'PATCH',
      url: profile,
      payload: body,
      headers: {
        authorization: 'Bearer ' + bearer,
        'x-trotxi-client': 'ops',
        'x-trotxi-build': '9',
        'idempotency-key': key,
        ...(token ? { 'if-match': token } : {}),
      },
    });
  assert.equal((await patch('missing')).statusCode, 428);
  assert.equal((await patch('denied', old.editToken, payload, 'rider')).statusCode, 403);
  const saved = await patch('edit', old.editToken);
  assert.equal(saved.statusCode, 200, saved.body);
  const fresh = saved.json().data;
  assert.equal(fresh.depot, payload.depot);
  assert.equal(fresh.operator.fleetDesk, payload.fleetDesk);
  assert.notEqual(fresh.editToken, old.editToken);
  assert.equal((await patch('edit', old.editToken)).statusCode, 200);
  assert.equal((await patch('stale', old.editToken, { depot: 'Stale depot' })).statusCode, 412);
  assert.equal((await patch('edit', fresh.editToken, { depot: 'Different' })).statusCode, 409);
  assert.equal((await f.get(profile)).json().data.depot, payload.depot);
  assert.equal(
    (await f.get('/v1/ops/routes/' + f.input.routeId + '/partner')).json().data.operator.id,
    south.id,
  );
  assert.deepEqual((await f.get(profile + '/vehicles')).json().data, vehicles.json().data);
  const audit = await f.get('/v1/ops/audit-events?area=fleet&targetId=' + north.id);
  assert.equal(audit.statusCode, 200, audit.body);
  assert.deepEqual(
    audit.json().data.map((e: { action: string }) => e.action),
    ['updateOpsFleetCompany'],
  );
  const pageOne = (await f.get(directory + '?limit=1')).json();
  assert.ok(pageOne.page.nextCursor);
  const next = (await f.get(directory + '?limit=1&cursor=' + pageOne.page.nextCursor)).json();
  assert.notEqual(next.data[0].id, pageOne.data[0].id);
  assert.equal(
    (await f.get(directory + '?q=north&cursor=' + pageOne.page.nextCursor)).statusCode,
    400,
  );
  const event = (
    await f.owner.query('SELECT changed_fields FROM app.fleet_company_events WHERE company_id=$1', [
      north.id,
    ])
  ).rows;
  assert.equal(event.length, 1);
  assert.deepEqual(event[0].changed_fields.sort(), [
    'depot',
    'fleetDesk',
    'operatingPool',
    'recordResponsibility',
  ]);
});

test('OPS-ACCESS-EXPORT-01 exports only posted collections and processed refunds in their own reporting periods', async (t) => {
  const f = await fixture(t);
  const purchase = await f.buy();
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const event = (
    await f.owner.query(
      "INSERT INTO app.payment_events(environment,source,payload_hash,ciphertext) VALUES('test','verify',repeat('b',64),decode(repeat('cc',29),'hex')) RETURNING id",
    )
  ).rows[0].id;
  const ids = [purchase.attempt.id, purchase.id, f.actor.userId, event];
  await f.owner.query(
    "UPDATE app.payment_attempts SET state='successful',provider_transaction_id='87654',paid_at='2026-01-02T05:00:00Z' WHERE id=$1",
    [purchase.attempt.id],
  );
  await f.owner.query(
    `INSERT INTO app.payment_collections(attempt_id,purchase_id,user_id,environment,provider_transaction_id,amount_pesewas,currency,paid_at,event_id)
    VALUES($1,$2,$3,'test','87654',$5,'GHS','2026-01-02T05:00:00Z',$4)`,
    [...ids, purchase.cashDuePesewas],
  );
  await f.owner.query(
    `INSERT INTO app.payment_refunds(attempt_id,purchase_id,user_id,environment,provider_reference,amount_pesewas,state,event_id,created_at,updated_at)
    VALUES($1,$2,$3,'test','export-review-refund',125,'processed',$4,'2026-01-02T07:00:00Z','2026-01-03T06:00:00Z'),
    ($1,$2,$3,'test','export-pending-refund',25,'pending',$4,'2026-01-02T07:00:00Z','2026-01-03T08:00:00Z')`,
    ids,
  );
  const base = '/v1/ops/payments/summary-export';
  for (const [a, b, amounts] of [
    ['02', '02', `${purchase.cashDuePesewas},0,${purchase.cashDuePesewas}`],
    ['03', '03', '0,125,-125'],
    ['02', '03', `${purchase.cashDuePesewas},125,${purchase.cashDuePesewas - 125}`],
    ['04', '04', '0,0,0'],
  ]) {
    const from = '2026-01-' + a,
      to = '2026-01-' + b;
    const result = await f.get(base + '?fromDate=' + from + '&toDate=' + to);
    assert.equal(result.statusCode, 200, result.body);
    assert.equal(result.json().data.csv.split('\r\n')[1], `${from},${to},GHS,${amounts}`);
    assert.doesNotMatch(result.body, /87654|export-review-refund|@/);
  }
  assert.equal((await f.get(base + '?fromDate=2026-01-04&toDate=2026-01-01')).statusCode, 400);
  const unavailable = await f.owner.connect();
  try {
    await unavailable.query('BEGIN');
    await unavailable.query('LOCK TABLE app.payment_collections IN ACCESS EXCLUSIVE MODE');
    const blocked = await f.get(base + '?fromDate=2026-01-02&toDate=2026-01-03');
    assert.equal(blocked.statusCode, 503, blocked.body);
    assert.equal(blocked.json().data, undefined);
  } finally {
    await unavailable.query('ROLLBACK');
    unavailable.release();
  }
  const restored = await f.get(base + '?fromDate=2026-01-02&toDate=2026-01-03');
  assert.equal(restored.statusCode, 200, restored.body);
  assert.ok(restored.json().data.csv.includes('GHS,' + purchase.cashDuePesewas + ',125,'));
});
