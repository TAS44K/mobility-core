import { seedRouteGrant } from './helpers/route-grants.js';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, hkdfSync, randomUUID } from 'node:crypto';
import pg from 'pg';
import { setup } from './helpers/financial-fixture.js';
import contract from '../src/http/contract.json' with { type: 'json' };
import { readConfiguration } from '../src/runtime/config.js';
import { assertRuntimeRole, composeBackend } from '../src/runtime/compose.js';
import { runJob } from '../src/runtime/maintenance.js';
import { jobFailed } from '../src/runtime/job-outcome.js';
import { TransportService } from '../src/transport/service.js';
import type { Backend } from '../src/runtime/compose.js';
import { maintenanceOperations, financeOperations } from '../src/auth/ops-permissions.js';

const key = (n: number) => Buffer.alloc(32, n).toString('base64');

test('SEC-OPS current permissions protect every maintenance and finance handler, including replay', async (t) => {
  const { f, backend, call } = await assembled(t);
  const day = new Date().toISOString().slice(0, 10);
  const workerId = (await f.owner.query("INSERT INTO app.users(role) VALUES('admin') RETURNING id"))
    .rows[0].id;
  const workerSession = (
    await f.owner.query(
      `INSERT INTO app.auth_sessions(user_id,expires_at,admin_verified_at,issued_for)
    VALUES($1,clock_timestamp()+interval '1 hour',clock_timestamp(),'maintenance') RETURNING *`,
      [workerId],
    )
  ).rows[0];
  const workerToken = await backend.auth.tokens.sign(
    { userId: workerId, sessionId: workerSession.id },
    'admin',
    workerSession.created_at,
    workerSession.expires_at,
  );
  // Reserve a second superadmin so revocation can obey the last-superadmin invariant.
  await f.owner.query("INSERT INTO app.users(role,is_superadmin) VALUES('admin',true)");
  const cases = Object.entries(contract.paths).flatMap(([path, methods]) =>
    Object.entries(methods)
      .filter(
        ([, op]) =>
          maintenanceOperations.has(op.operationId) || financeOperations.has(op.operationId),
      )
      .map(([method, op]) => ({ path, method, name: op.operationId })),
  );
  assert.equal(cases.length, maintenanceOperations.size + financeOperations.size);
  const bodies: Record<string, object> = {
    initiateRefund: { amount: { amountMinor: 1, currency: 'GHS' }, reason: 'Review fixture' },
    resolvePaymentReview: { decision: 'resolved', reason: 'Review fixture' },
    recordPaymentComparison: { kind: 'charge', decision: 'matched', reason: 'Review fixture' },
    createFare: {
      amount: { amountMinor: 1, currency: 'GHS' },
      effectiveFrom: new Date(Date.now() + 86400000).toISOString(),
      note: 'Review fixture',
    },
    updatePlanPricing: { reason: 'Review fixture', takeRateBp: 1000 },
    runTripGeneration: { serviceDate: day, limit: 1 },
    runAskDispatch: { travelDate: day, direction: 'outbound', limit: 1 },
    runReservationDefaults: { travelDate: day, direction: 'outbound', limit: 1 },
    runNoShows: { travelDate: day, direction: 'outbound', limit: 1 },
  };
  for (const item of cases) {
    const payload = bodies[item.name] ?? { limit: 1 };
    const url = item.path.replace('{id}', randomUUID()).replace('{plan}', 'monthly');
    const adminToken = await tokenFor(backend, f.adminId);
    const send = (token?: string, client = 'ops') =>
      backend.app.inject({
        method: item.method.toUpperCase() as 'POST' | 'PATCH',
        url,
        payload,
        headers: {
          authorization: `Bearer ${token ?? adminToken}`,
          'x-trotxi-client': client,
          'x-trotxi-build': '9',
          'idempotency-key': randomUUID(),
          'if-match': '"fixture:1"',
        },
      });
    const denied = await send();
    assert.equal(denied.statusCode, 403, `${item.name}: ${denied.body}`);
    assert.equal(denied.json().error.code, 'superadmin_required', item.name);
    const worker = await send(workerToken, maintenanceOperations.has(item.name) ? 'worker' : 'ops');
    if (maintenanceOperations.has(item.name))
      assert.equal(worker.statusCode, 200, `${item.name}: ${worker.body}`);
    else {
      assert.equal(worker.statusCode, 403, `${item.name}: ${worker.body}`);
      assert.equal(worker.json().error.code, 'worker_scope_required');
    }
  }
  assert.equal((await call('GET', '/v1/ops/trips')).statusCode, 200);
  const disguisedWorker = await call('GET', '/v1/ops/trips', { token: workerToken, client: 'ops' });
  assert.equal(disguisedWorker.statusCode, 403);
  assert.equal(disguisedWorker.json().error.code, 'worker_scope_required');
  const actor = await backend.auth.tokens.verify(`Bearer ${await tokenFor(backend, f.adminId)}`);
  assert.ok(actor);
  await assert.rejects(
    backend.app.transport.command(
      actor,
      'runGpsRetention',
      'collection',
      { limit: 1 },
      randomUUID(),
    ),
    { code: 'superadmin_required' },
  );
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const key = randomUUID();
  const first = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 1 },
    key,
  });
  assert.equal(first.statusCode, 200, first.body);
  const replay = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 1 },
    key,
  });
  assert.equal(replay.statusCode, 200, replay.body);
  const fareKey = randomUUID();
  const farePayload = {
    amount: { amountMinor: 100, currency: 'GHS' },
    effectiveFrom: new Date(Date.now() + 86400000).toISOString(),
    note: 'Security test fare',
  };
  const fareUrl = `/v1/ops/routes/${f.input.routeId}/fares`;
  const fare = await call('POST', fareUrl, { payload: farePayload, key: fareKey });
  assert.equal(fare.statusCode, 201, fare.body);
  const fareReplay = await call('POST', fareUrl, { payload: farePayload, key: fareKey });
  assert.equal(fareReplay.statusCode, 201, fareReplay.body);
  await f.owner.query('UPDATE app.users SET is_superadmin=false WHERE id=$1', [f.adminId]);
  const lostFinance = await call('POST', fareUrl, { payload: farePayload, key: fareKey });
  assert.equal(lostFinance.statusCode, 403);
  assert.equal(lostFinance.json().error.code, 'superadmin_required');
  const revoked = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 1 },
    key,
  });
  assert.equal(revoked.statusCode, 403);
  assert.equal(revoked.json().error.code, 'superadmin_required');
  await f.owner.query('UPDATE app.auth_sessions SET revoked_at=clock_timestamp() WHERE id=$1', [
    workerSession.id,
  ]);
  const expired = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 1 },
    token: workerToken,
    client: 'worker',
  });
  assert.equal(expired.statusCode, 401);
});
// Provider-shaped, assembled at runtime rather than committed as a literal, and
// held so the webhook below signs with the same secret the backend was given.
const PAYSTACK_KEY = ['sk', 'test', randomUUID().replaceAll('-', '').slice(0, 18)].join('_');
type Fixture = Awaited<ReturnType<typeof setup>>;

test('ASM-23 retention drains multiple bounded transactions and reports overdue backlog when budget stops it', async (t) => {
  const { f, backend } = await assembled(t);
  const trip = (
    await f.owner.query(
      `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,status)
    SELECT id,pattern_version_id,departure_id,current_date,clock_timestamp(),'scheduled'
    FROM app.service_schedules WHERE id=$1 RETURNING id`,
      [f.input.legs[0]!.scheduleId],
    )
  ).rows[0].id;
  const seed = () =>
    f.owner.query(
      `INSERT INTO app.trip_positions(trip_id,client_fix_id,captured_at,effective_captured_at,received_at,location,payload_digest)
    SELECT $1,gen_random_uuid(),statement_timestamp()-interval '40 days',statement_timestamp()-interval '40 days',statement_timestamp()-interval '40 days',
      ST_SetSRID(ST_MakePoint(-0.2,5.6),4326),repeat('a',64) FROM generate_series(1,5)`,
      [trip],
    );
  await seed();
  const limited = await runJob(backend, { job: 'gps-retention', limit: 2, maxBatches: 1 });
  assert.equal(limited.retention?.deletableFixes, 3);
  assert.equal(limited.retention?.budgetExhausted, true);
  assert.equal(jobFailed(limited), true, 'overdue deletion must reach the scheduler');
  const drained = await runJob(backend, { job: 'gps-retention', limit: 2, maxBatches: 10 });
  assert.equal(drained.retention?.deletableFixes, 0);
  assert.equal(drained.retention?.batches, 3);
  assert.equal(jobFailed(drained), false);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int n FROM app.trip_positions')).rows[0].n,
    0,
  );
});
function configurationFor(f: Fixture, over: Record<string, string> = {}) {
  return readConfiguration({
    RUNTIME_DATABASE_URL: f.runtimeUrl,
    POOL_SIZE: '6',
    PORT: '10000',
    SERVICE_NAME: 'trotxi-api-next',
    SERVICE_VERSION: '0.1.0',
    GIT_COMMIT: 'assembly-test',
    ACCESS_ISSUER: 'https://api.trotxi.test',
    ACCESS_AUDIENCE: 'trotxi-clients',
    ACCESS_TTL_SECONDS: '900',
    REFRESH_TTL_DAYS: '30',
    SHIFT_TTL_HOURS: '12',
    ACCESS_SECRET: key(1),
    CURSOR_SECRET: key(2),
    PIN_SECRET: key(3),
    CREDENTIAL_REPLAY_KEY: key(4),
    PROVIDER_ENCRYPTION_KEY: key(5),
    BOARDING_PROOF_KEY: key(6),
    DEVICE_KEY: key(7),
    PAYSTACK_EVIDENCE_KEY: key(8),
    OPS_ORIGIN: 'https://ops.trotxi.test',
    GOOGLE_CLIENT_ID: 'example.apps.googleusercontent.com',
    AUTH_PROVIDERS: 'google,apple',
    APPLE_CLIENT_ID: 'com.trotxi.trotxiCommuter',
    APPLE_TEAM_ID: 'TEAMID1234',
    APPLE_KEY_ID: 'KEYID12345',
    APPLE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\nMHc=\n-----END PRIVATE KEY-----',
    PAYSTACK_SECRET_KEY: PAYSTACK_KEY,
    R2_ACCOUNT_ID: 'ff00ff00ff00ff00ff00ff00ff00ff00',
    R2_ACCESS_KEY_ID: 'AKIAEXAMPLE',
    R2_SECRET_ACCESS_KEY: 'secret-access-key',
    R2_BUCKET_NAME: 'trotxi-avatars',
    AVATAR_URL_TTL_SECONDS: '300',
    AVATAR_MAX_BYTES: '2097152',
    MAP_TILES_URL: 'https://tiles.trotxi.test/ghana.pmtiles',
    MAP_STYLE_URL: 'https://tiles.trotxi.test/style.light.json',
    MAP_STYLE_DARK_URL: 'https://tiles.trotxi.test/style.dark.json',
    MAP_ATTRIBUTION: 'Trotxi basemap',
    DOCS_URL: 'https://docs.trotxi.test',
    MINIMUM_BUILD_OPS: '1',
    MINIMUM_BUILD_DRIVER_IOS: '1',
    MINIMUM_BUILD_DRIVER_ANDROID: '1',
    MINIMUM_BUILD_COMMUTER_IOS: '1',
    MINIMUM_BUILD_COMMUTER_ANDROID: '1',
    REQUESTS_PER_MINUTE: '5000',
    REQUESTS_PER_IP_PER_MINUTE: '5000',
    AUTH_REQUESTS_PER_MINUTE: '5000',
    TRUST_PROXY: 'none',
    MAINTENANCE_USER_ID: f.adminId,
    ...over,
  });
}
/** The same session the worker opens: a real row, judged by the real rules. */
async function tokenFor(backend: Backend, userId: string) {
  const session = (
    await backend.pool.query(
      // Elevated at birth, exactly as the worker's now is.
      `INSERT INTO app.auth_sessions(user_id,expires_at,admin_verified_at)
      VALUES ($1, clock_timestamp() + interval '1 hour', clock_timestamp())
      RETURNING id,created_at,expires_at`,
      [userId],
    )
  ).rows[0];
  return backend.auth.tokens.sign(
    { userId, sessionId: session.id },
    'admin',
    session.created_at,
    session.expires_at,
  );
}
async function assembled(t: TestContext, over: Record<string, string> = {}) {
  const f = await setup(t);
  const backend = await composeBackend(configurationFor(f, over));
  t.after(() => backend.close());
  const ops = await tokenFor(backend, f.adminId);
  const call = (
    method: 'GET' | 'POST',
    url: string,
    options: {
      payload?: unknown;
      client?: string;
      platform?: string;
      token?: string;
      key?: string;
      match?: string;
    } = {},
  ) =>
    backend.app.inject({
      method,
      url,
      headers: {
        authorization: `Bearer ${options.token ?? ops}`,
        'x-trotxi-client': options.client ?? 'ops',
        'x-trotxi-build': '9',
        ...(options.platform ? { 'x-trotxi-platform': options.platform } : {}),
        ...(method === 'POST' ? { 'idempotency-key': options.key ?? randomUUID() } : {}),
        ...(options.match ? { 'if-match': options.match } : {}),
      },
      ...(options.payload === undefined ? {} : { payload: options.payload as never }),
    });
  return { f, backend, ops, call };
}

test('ASM-EMAIL configured email worker is composed; missing key refuses explicitly', async (t) => {
  const enabled = await assembled(t, { RESEND_API_KEY: 're_fixture_only' });
  assert.ok(enabled.backend.email);
  const result = await runJob(enabled.backend, { job: 'emails', limit: 1 });
  assert.deepEqual(result.body, {
    considered: 0,
    accepted: 0,
    cancelled: 0,
    failed: 0,
    retried: 0,
    unknown: 0,
  });
  assert.equal(jobFailed(result), false);
  const disabled = await assembled(t);
  assert.equal(disabled.backend.email, undefined);
  await assert.rejects(
    runJob(disabled.backend, { job: 'emails' }),
    /An email or SMS provider is required/,
  );
});

test('ASM-09 the backend refuses a database it could rewrite its own history on', async (t) => {
  const f = await setup(t);
  // The owner installs the schema, so it can create objects and update event
  // tables. A deployment pointed there would work and be quietly unauditable.
  await assert.rejects(
    () => assertRuntimeRole(f.owner),
    /can create objects in the app schema/,
    'the migration owner must not be accepted as a runtime connection',
  );
  // Not the runtime role's privileges: the schema simply is not there.
  const empty = new pg.Pool({ connectionString: process.env.HARNESS_ADMIN_DATABASE_URL, max: 1 });
  t.after(() => empty.end());
  await assert.rejects(() => assertRuntimeRole(empty), /schema is not installed/);
  // And the composed backend runs the same check before it builds anything.
  const owner = configurationFor({ ...f, runtimeUrl: f.ownerUrl } as typeof f);
  await assert.rejects(() => composeBackend(owner), /can create objects in the app schema/);
  await assertRuntimeRole(f.runtime);
});

test('ASM-10 the assembled backend routes every reviewed operation', async (t) => {
  const { backend } = await assembled(t, {
    RESEND_API_KEY: 're_fixture_only',
    RESEND_WEBHOOK_SECRET: 'whsec_' + key(9),
  });
  const expected: string[] = [];
  for (const [path, methods] of Object.entries(contract.paths))
    for (const [method, operation] of Object.entries(methods)) {
      expected.push((operation as { operationId: string }).operationId);
      assert.equal(
        backend.app.hasRoute({
          method: method.toUpperCase() as 'GET',
          url: path.replaceAll(/\{([^}]+)\}/g, ':$1'),
        }),
        true,
        `${method.toUpperCase()} ${path} is not routed by the assembled backend`,
      );
    }
  // Every group's dependency is required, so none of them may be absent. A
  // route that is skipped for a missing service would fail the loop above.
  assert.equal(expected.length, 261);
  assert.equal(new Set(expected).size, expected.length);
  for (const operation of [
    'getOpsRiderDetail',
    'listOpsOperators',
    'listOpsDeliveries',
    'listOpsAccountErasures',
    'listOpsAuditEvents',
    'getOpsReportSummary',
    'getOpsRouteServiceDay',
    'getOpsRoutePartner',
    'getOpsPartnerWindow',
    'listOpsPartnerVehicles',
    'setOpsFleetAccess',
    'getMyFleetSummary',
    'listMyFleetVehicles',
    'listMyFleetRoutes',
    'getOpsFleetCompany',
    'getRouteDraftCheckpoint',
    'saveRouteDraftCheckpoint',
    'receiveResendWebhook',
  ])
    assert.ok(expected.includes(operation), `${operation} is absent from the assembled contract`);
});

test('ASM-11 the unauthenticated surface answers, and readiness tells the truth', async (t) => {
  const { f, backend } = await assembled(t, {
    MOBILE_FEATURE_ROLLOUTS: JSON.stringify([
      { app: 'commuter', platform: 'ios', key: 'rider_feature', minimumBuild: 15 },
      { app: 'driver', platform: 'android', key: 'driver_feature', minimumBuild: 20 },
    ]),
  });
  const bare = (url: string) => backend.app.inject({ method: 'GET', url });
  assert.deepEqual((await bare('/healthz')).json(), { status: 'ok' });
  assert.deepEqual((await bare('/readyz')).json(), { status: 'ok' });
  const build = (await bare('/version')).json();
  assert.equal(build.service, 'trotxi-api-next');
  assert.equal(build.commit, 'assembly-test');
  const bootstrapResponse = await bare('/bootstrap');
  assert.equal(bootstrapResponse.headers['cache-control'], 'no-store');
  const bootstrap = bootstrapResponse.json();
  assert.equal(bootstrap.mapTiles.url, 'https://tiles.trotxi.test/ghana.pmtiles');
  assert.deepEqual(
    bootstrap.applications.map(({ app, platform, featureRollouts }: any) => [
      app,
      platform,
      featureRollouts,
    ]),
    [
      ['commuter', 'ios', [{ key: 'rider_feature', minimumBuild: 15 }]],
      ['commuter', 'android', undefined],
      ['driver', 'ios', undefined],
      ['driver', 'android', [{ key: 'driver_feature', minimumBuild: 20 }]],
    ],
  );
  // Readiness reads a row, so a database this service can no longer read has
  // to change the answer. Liveness is about this process and must not start
  // lying about it, or a rolling deploy replaces a healthy instance with one
  // that cannot serve.
  await f.owner.query(`REVOKE SELECT ON app.users FROM "${f.role}"`);
  const failed = await bare('/readyz');
  assert.equal(failed.statusCode, 503);
  assert.deepEqual(failed.json(), { status: 'unavailable' });
  assert.equal((await bare('/healthz')).statusCode, 200);
  await f.owner.query(`GRANT SELECT ON app.users TO "${f.role}"`);
  assert.equal((await bare('/readyz')).statusCode, 200);
});

test('ASM-12 the worker acts as a real operator and always gives the session back', async (t) => {
  const { f, backend } = await assembled(t);
  const sessions = async () =>
    (
      await f.owner.query(
        'SELECT id,revoked_at FROM app.auth_sessions WHERE user_id=$1 ORDER BY created_at',
        [f.adminId],
      )
    ).rows;
  const before = await sessions();
  const ok = await runJob(backend, { job: 'gps-retention', limit: 10 });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  // A job that is refused is reported as a refusal. A worker that exited zero
  // here is how a sweep silently stops running.
  const refused = await runJob(backend, {
    job: 'ask-dispatch',
    travelDate: '2020-01-01',
    direction: 'outbound',
  });
  assert.equal(refused.status, 400, JSON.stringify(refused.body));
  const after = await sessions();
  assert.equal(after.length, before.length + 2, 'each run opens exactly one session');
  for (const session of after.slice(before.length))
    assert.notEqual(session.revoked_at, null, 'the worker session outlived its run');
  // The operations account is checked before a session is minted at all.
  await f.owner.query("UPDATE app.users SET role='commuter' WHERE id=$1", [f.adminId]);
  await assert.rejects(
    () => runJob(backend, { job: 'gps-retention' }),
    /not an operator/,
    'a worker must not run as a user who is not an operator',
  );
  assert.equal((await sessions()).length, after.length);
  await f.owner.query("UPDATE app.users SET role='admin' WHERE id=$1", [f.adminId]);
});

test('ASM-13 the worker client is the maintenance surface and nothing else', async (t) => {
  const { f, call } = await assembled(t);
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const run = (client: string, platform?: string) =>
    call('POST', '/v1/ops/maintenance/gps-retention', { payload: { limit: 5 }, client, platform });
  assert.equal((await run('worker')).statusCode, 403);
  assert.equal((await run('ops')).statusCode, 200);
  // It carries no app build, so a platform on it is a caller that has not
  // understood what it is.
  assert.equal((await run('worker', 'ios')).statusCode, 400);
  assert.equal((await run('commuter', 'ios')).statusCode, 400);
  // And it is not a general operations credential.
  for (const url of ['/v1/ops/routes', '/v1/ops/trips', '/v1/ops/drivers']) {
    const response = await call('GET', url, { client: 'worker' });
    assert.equal(response.statusCode, 400, `${url} accepted the worker client`);
    assert.equal(response.json().error.code, 'client_metadata_required');
  }
});

test('ASM-24 manual and worker maintenance have distinct append-only starts and outcomes', async (t) => {
  const { f, backend, call } = await assembled(t);
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const manual = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 5 },
  });
  assert.equal(manual.statusCode, 200, manual.body);
  const worker = await runJob(backend, { job: 'driver-secrets', limit: 5 });
  assert.equal(worker.status, 200);
  const rows = (
    await f.owner.query(
      `SELECT s.operation,s.origin,s.actor_user_id,s.started_at,o.state,o.status_code,
         o.completed_at FROM app.maintenance_run_starts s
         LEFT JOIN app.maintenance_run_outcomes o ON o.run_id=s.id
         ORDER BY s.started_at`,
    )
  ).rows;
  assert.equal(rows.length, 2, JSON.stringify(rows));
  assert.deepEqual(
    rows.map((row) => [row.operation, row.origin, row.state, row.status_code]),
    [
      ['runGpsRetention', 'api', 'no_work', 200],
      ['driver-secrets', 'worker', 'no_work', 200],
    ],
  );
  assert.ok(rows.every((row) => row.actor_user_id === f.adminId && row.completed_at));
  const listed = await call('GET', '/v1/ops/audit-events?area=maintenance');
  assert.equal(listed.statusCode, 200, listed.body);
  assert.deepEqual(
    listed
      .json()
      .data.map((row: { action: string }) => row.action)
      .sort(),
    ['api:runGpsRetention', 'worker:driver-secrets'],
  );
  const riderSession = (
    await backend.pool.query(
      `INSERT INTO app.auth_sessions(user_id,expires_at)
       VALUES ($1,clock_timestamp()+interval '1 hour')
       RETURNING id,created_at,expires_at`,
      [f.actor.userId],
    )
  ).rows[0];
  const riderToken = await backend.auth.tokens.sign(
    { userId: f.actor.userId, sessionId: riderSession.id },
    'commuter',
    riderSession.created_at,
    riderSession.expires_at,
  );
  const refused = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 5 },
    token: riderToken,
  });
  assert.equal(refused.statusCode, 403, refused.body);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int n FROM app.maintenance_run_starts')).rows[0].n,
    2,
    'a non-operator cannot create permanent maintenance evidence',
  );
  const bad = await call('POST', '/v1/ops/maintenance/trip-generation?unexpected=1', {
    payload: { serviceDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10), limit: 5 },
  });
  assert.equal(bad.statusCode, 400, bad.body);
  const failed = await f.owner.query(
    `SELECT o.state,o.status_code FROM app.maintenance_run_starts s
     JOIN app.maintenance_run_outcomes o ON o.run_id=s.id
     WHERE s.origin='api' AND o.state='failed'`,
  );
  assert.deepEqual(failed.rows, [{ state: 'failed', status_code: 400 }]);
  await assert.rejects(
    f.owner.query("UPDATE app.auth_sessions SET issued_for='maintenance' WHERE user_id=$1", [
      f.adminId,
    ]),
    /session_origin_immutable/,
  );
  await assert.rejects(
    f.owner.query('UPDATE app.maintenance_run_starts SET operation=$1', ['rewritten']),
    /append.only|immutable/i,
  );
  await assert.rejects(
    f.owner.query('DELETE FROM app.maintenance_run_outcomes'),
    /append.only|immutable/i,
  );
  await assert.rejects(runJob(backend, { job: 'driver-secrets', limit: 0 }), /maintenance batch/);
  const failedWorker = await f.owner.query(
    `SELECT o.status_code FROM app.maintenance_run_starts s
     JOIN app.maintenance_run_outcomes o ON o.run_id=s.id
     WHERE s.origin='worker' AND o.state='failed'`,
  );
  assert.deepEqual(failedWorker.rows, [{ status_code: 500 }]);
});

test('ASM-25 a failed outcome write cannot report an audited success', async (t) => {
  const { f, backend, call } = await assembled(t);
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const original = backend.maintenanceAudit.finish.bind(backend.maintenanceAudit);
  backend.maintenanceAudit.finish = async () => {
    throw new Error('audit_outcome_unavailable');
  };
  const response = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 5 },
  });
  backend.maintenanceAudit.finish = original;
  assert.equal(response.statusCode, 500, response.body);
  const evidence = await f.owner.query(
    `SELECT s.id,o.run_id FROM app.maintenance_run_starts s
     LEFT JOIN app.maintenance_run_outcomes o ON o.run_id=s.id`,
  );
  assert.equal(evidence.rowCount, 1);
  assert.equal(evidence.rows[0].run_id, null, 'interrupted outcomes remain visible as starts');
});

test('ASM-14 expired credential ciphertext is physically removed, and only that', async (t) => {
  const { f, backend } = await assembled(t);
  const driverUser = (
    await f.owner.query("INSERT INTO app.users(role) VALUES ('driver') RETURNING id")
  ).rows[0].id;
  const driver = (
    await f.owner.query("INSERT INTO app.drivers(user_id,name) VALUES ($1,'Driver') RETURNING id", [
      driverUser,
    ])
  ).rows[0].id;
  const command = async (id: string, minutesAgo: number) => {
    await f.owner.query(
      `INSERT INTO app.driver_commands(id,actor_user_id,driver_id,operation,target,key_hash,input_hash,
        response_status,response_headers,secret_ciphertext,pin_version,created_at,replay_expires_at)
      VALUES ($1,$2,$3,'issueDriverCredential',$4,$5,repeat('b',64),200,'{}'::jsonb,
        'sealed-pin',1, clock_timestamp() - make_interval(mins => $6),
        clock_timestamp() - make_interval(mins => $6) + interval '1 minute')`,
      [id, f.adminId, driver, driver, createHash('sha256').update(id).digest('hex'), minutesAgo],
    );
    return id;
  };
  const expired = await command(randomUUID(), 30);
  const fresh = await command(randomUUID(), -30);
  const result = await runJob(backend, { job: 'driver-secrets', limit: 50 });
  assert.deepEqual(result.body, { cleared: 1 });
  const rows = await f.owner.query(
    'SELECT id,secret_ciphertext FROM app.driver_commands WHERE id=ANY($1)',
    [[expired, fresh]],
  );
  assert.equal(rows.rows.find((r) => r.id === expired)!.secret_ciphertext, null);
  assert.equal(rows.rows.find((r) => r.id === fresh)!.secret_ciphertext, 'sealed-pin');
  // The receipt itself stays: only the recoverable secret goes.
  assert.equal(rows.rowCount, 2);
  assert.deepEqual((await runJob(backend, { job: 'driver-secrets' })).body, { cleared: 0 });
});

test('ASM-15 outstanding erasure work is retried and never reported as finished', async (t) => {
  const { f, backend } = await assembled(t);
  const user = (await f.owner.query("INSERT INTO app.users(role) VALUES ('commuter') RETURNING id"))
    .rows[0].id;
  // Google issues nothing this can withdraw, and an object key this store did
  // not mint addresses nothing. Both must stay outstanding.
  await f.owner.query(
    `INSERT INTO app.erasure_tasks(user_id,kind,reference)
    VALUES ($1,'provider_revocation',$2),($1,'avatar_object','legacy/not-ours.jpg')`,
    [user, `google:${randomUUID()}:subject-1`],
  );
  await f.owner.query(
    `INSERT INTO app.phone_otp_challenges(id,phone_hash,source_hash,state,created_at,expires_at)
     VALUES (gen_random_uuid(),repeat('a',64),repeat('b',64),'failed',
       statement_timestamp()-interval '25 hours',statement_timestamp()-interval '25 hours'+interval '5 minutes')`,
  );
  const first = await runJob(backend, { job: 'erasures', limit: 10 });
  assert.deepEqual(first.body, {
    considered: 2,
    completed: 0,
    failed: 2,
    phoneChallengesPurged: 1,
    emailAccessPurged: { expired: 0, pending: 0 },
  });
  const rows = (
    await f.owner.query(
      'SELECT kind,state,attempts,completed_at,last_failure FROM app.erasure_tasks WHERE user_id=$1 ORDER BY kind',
      [user],
    )
  ).rows;
  assert.deepEqual(
    rows.map((r) => [r.kind, r.state, r.attempts, r.completed_at]),
    [
      ['avatar_object', 'unavailable', 1, null],
      ['provider_revocation', 'unavailable', 1, null],
    ],
  );
  assert.equal(rows[0]!.last_failure, 'Error');
  // A second sweep tries again rather than giving up on them.
  assert.deepEqual((await runJob(backend, { job: 'erasures' })).body, {
    considered: 2,
    completed: 0,
    failed: 2,
    phoneChallengesPurged: 0,
    emailAccessPurged: { expired: 0, pending: 0 },
  });
  assert.equal(
    (
      await f.owner.query('SELECT max(attempts) AS n FROM app.erasure_tasks WHERE user_id=$1', [
        user,
      ])
    ).rows[0].n,
    2,
  );
});

test('ASM-16 a funded run blocks a future revision until ops explicitly clears it', async (t) => {
  const { f, backend, call } = await assembled(t);
  const id = async (sql: string, args: unknown[] = []) =>
    (await f.owner.query(`${sql} RETURNING id`, args)).rows[0].id as string;
  // A real funded seat on a real run, so the publication below is blocked by
  // something a rider has actually paid for.
  const purchase = await f.buy();
  assert.equal(await f.service.fulfill(f.settle(purchase)), 'fulfilled');
  const period = await f.period(purchase.id);
  const outbound = f.input.legs.find((l) => l.direction === 'outbound')!;
  // A selection is checked as a whole at commit: both legs land together or
  // the pair is not a commute.
  const client = await f.owner.connect();
  let selection: string;
  try {
    await client.query('BEGIN');
    selection = (
      await client.query('INSERT INTO app.commute_selections(route_id) VALUES ($1) RETURNING id', [
        f.input.routeId,
      ])
    ).rows[0].id;
    for (const leg of f.input.legs)
      await client.query(
        `INSERT INTO app.commute_selection_legs(selection_id,direction,schedule_id,pattern_version_id,pickup_occurrence_id,dropoff_occurrence_id)
        VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          selection,
          leg.direction,
          leg.scheduleId,
          leg.patternVersionId,
          leg.pickupOccurrenceId,
          leg.dropoffOccurrenceId,
        ],
      );
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  const assignment = await id(
    `INSERT INTO app.commute_assignments(user_id,membership_id,period_id,selection_id,purchase_id,effective_from)
    VALUES ($1,$2,$3,$4,$5,'2026-01-01')`,
    [f.actor.userId, period.membership_id, period.id, selection, purchase.id],
  );
  const vehicle = await id("INSERT INTO app.vehicles(plate,capacity) VALUES ('ASM 16',18)");
  const trip = (
    await f.owner.query(
      `INSERT INTO app.trips(schedule_id,departure_id,pattern_version_id,service_date,scheduled_at,vehicle_id)
      SELECT id,departure_id,pattern_version_id,'2026-01-15'::date,'2026-01-15'::date+local_departure,$2
      FROM app.service_schedules WHERE id=$1 RETURNING *`,
      [outbound.scheduleId, vehicle],
    )
  ).rows[0];
  const reservation = await id(
    `INSERT INTO app.reservations(user_id,period_id,assignment_id,selection_id,direction,service_date,
      trip_id,schedule_id,pattern_version_id,pickup_occurrence_id,dropoff_occurrence_id,status,source)
    VALUES ($1,$2,$3,$4,'outbound','2026-01-15',$5,$6,$7,$8,$9,'reserved','confirmation')`,
    [
      f.actor.userId,
      period.id,
      assignment,
      selection,
      trip.id,
      outbound.scheduleId,
      outbound.patternVersionId,
      outbound.pickupOccurrenceId,
      outbound.dropoffOccurrenceId,
    ],
  );
  await seedRouteGrant(f.owner, f.adminId, 'publish_routes');
  // A complete next revision of the same corridor, waiting to go live.
  const pattern = (
    await f.owner.query('SELECT pattern_id FROM app.route_pattern_versions WHERE id=$1', [
      outbound.patternVersionId,
    ])
  ).rows[0].pattern_id;
  const draft = await id(
    'INSERT INTO app.route_pattern_versions(pattern_id,revision) VALUES ($1,2)',
    [pattern],
  );
  const stop = await id(
    "INSERT INTO app.stops(name,latitude,longitude) VALUES ('ASM 16 stop',5.6,-0.2)",
  );
  const occurrences: string[] = [];
  for (let ordinal = 0; ordinal < 2; ordinal++)
    occurrences.push(
      await id(
        `INSERT INTO app.route_pattern_stops(pattern_version_id,stop_id,ordinal,name,latitude,longitude)
        VALUES ($1,$2,$3,'ASM 16 stop',5.6,-0.2)`,
        [draft, stop, ordinal],
      ),
    );
  const geometry = await id(
    `INSERT INTO app.route_geometries(pattern_version_id,source,line)
    VALUES ($1,'configured',ST_GeomFromText('LINESTRING(-0.2 5.6,-0.21 5.6,-0.2 5.6)',4326))`,
    [draft],
  );
  for (const [i, occurrence] of occurrences.entries())
    await f.owner.query('INSERT INTO app.geometry_stop_distances VALUES ($1,$2,$3,$4)', [
      geometry,
      draft,
      occurrence,
      i * 1000,
    ]);
  await f.owner.query('UPDATE app.route_pattern_versions SET geometry_id=$2 WHERE id=$1', [
    draft,
    geometry,
  ]);
  const token = async () =>
    `"version:${draft}:${(await f.owner.query('SELECT version FROM app.route_pattern_versions WHERE id=$1', [draft])).rows[0].version}"`;
  const publish = async () =>
    call('POST', `/v1/ops/route-patterns/${pattern}/versions/${draft}/publish`, {
      payload: { reason: 'Corridor revision', effectiveFrom: '2026-01-10T00:00:00Z' },
      match: await token(),
    });
  // Closing the old revision would strand a run that is already sold, so the
  // publication is refused rather than moving anyone silently.
  const blocked = await publish();
  assert.equal(blocked.statusCode, 409, blocked.body);
  assert.equal(blocked.json().error.code, 'reassignment_required');
  assert.equal(
    (
      await f.owner.query('SELECT state,effective_to FROM app.route_pattern_versions WHERE id=$1', [
        outbound.patternVersionId,
      ])
    ).rows[0].state,
    'published',
    'a refused publication must leave the live revision alone',
  );
  // The assembled backend has the reservation coordinator, so ops can make
  // that decision attributably: cancelling the run releases the funded seat.
  const cancelled = await call('POST', `/v1/ops/trips/${trip.id}/cancel`, {
    payload: { reason: 'Corridor revision' },
    match: `"trip:${trip.id}:${trip.version}"`,
  });
  assert.equal(cancelled.statusCode, 200, cancelled.body);
  assert.equal(
    (await f.owner.query('SELECT status FROM app.reservations WHERE id=$1', [reservation])).rows[0]
      .status,
    'operator_cancelled',
  );
  // Cancellation reaches the former rider, but later non-cancellation changes
  // must not suggest that this rider still has a seat on the trip.
  await f.owner.query(
    `INSERT INTO app.trip_events(trip_id,actor_user_id,operation,before_state,after_state)
     VALUES ($1,$2,'assign',$3,$4)`,
    [trip.id, f.adminId, { driverId: null }, { driverId: f.actor.userId }],
  );
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT kind FROM app.rider_notifications WHERE target_id=$1 ORDER BY created_at,id',
        [reservation],
      )
    ).rows.map((row) => row.kind),
    ['trip_cancelled'],
  );
  const published = await publish();
  assert.equal(published.statusCode, 200, published.body);
  const versions = (
    await f.owner.query(
      'SELECT id,state,effective_from,effective_to FROM app.route_pattern_versions WHERE id=ANY($1) ORDER BY revision',
      [[outbound.patternVersionId, draft]],
    )
  ).rows;
  assert.deepEqual(
    versions.map((v) => v.state),
    ['retired', 'published'],
  );
  assert.equal(versions[0]!.effective_to.toISOString(), '2026-01-10T00:00:00.000Z');
  assert.equal(versions[1]!.effective_to, null);
});

test('ASM-17 without the composed coordinator that same decision is unavailable', async (t) => {
  const f = await setup(t);
  // The state the design recorded as fail-closed: trip edits that could touch
  // a booking refuse rather than guess. This is the control for ASM-16 — if
  // the assembled backend stopped composing the coordinator, that scenario
  // would land here instead of releasing the seat.
  const uncoordinated = new TransportService({
    pool: f.runtime,
    cursorSecret: Buffer.alloc(32, 2),
    authorizeSession: f.dependencies.authorizeSession,
  });
  const vehicle = (
    await f.owner.query(
      "INSERT INTO app.vehicles(plate,capacity) VALUES ('ASM 17',18) RETURNING id",
    )
  ).rows[0].id;
  const trip = (
    await f.owner.query(
      `INSERT INTO app.trips(schedule_id,departure_id,pattern_version_id,service_date,scheduled_at,vehicle_id)
      SELECT id,departure_id,pattern_version_id,'2026-01-15'::date,'2026-01-15'::date+local_departure,$2
      FROM app.service_schedules WHERE id=$1 RETURNING *`,
      [f.input.legs.find((l) => l.direction === 'outbound')!.scheduleId, vehicle],
    )
  ).rows[0];
  const admin = { userId: f.adminId, sessionId: f.adminId };
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [f.adminId]);
  await assert.rejects(
    () =>
      uncoordinated.command(
        admin,
        'cancelTrip',
        trip.id,
        { reason: 'Corridor revision' },
        randomUUID(),
        `"trip:${trip.id}:${trip.version}"`,
      ),
    (error: unknown) => {
      const e = error as { status?: number; code?: string };
      assert.equal(e.status, 503);
      assert.equal(e.code, 'reservation_coordinator_unavailable');
      return true;
    },
  );
  assert.equal(
    (await f.owner.query('SELECT status FROM app.trips WHERE id=$1', [trip.id])).rows[0].status,
    'scheduled',
  );
});

test('ASM-18 raising the operations build floor must not switch the sweeps off', async (t) => {
  // The worker carries no app build: there is no release of it to upgrade. If
  // it were held to the console's floor, raising that floor to push an upgrade
  // would silently stop retention, erasure and period close, and the only
  // symptom would be a red cron nobody is watching.
  const { call, backend } = await assembled(t, { MINIMUM_BUILD_OPS: '9999' });
  const refused = await call('GET', '/v1/ops/routes', { client: 'ops' });
  assert.equal(refused.statusCode, 426, refused.body);
  assert.equal(refused.json().error.code, 'client_upgrade_required');
  for (const job of ['gps-retention', 'route-learning', 'payments'] as const) {
    const result = await runJob(backend, { job, limit: 5 });
    assert.equal(result.status, 200, `${job}: ${JSON.stringify(result.body)}`);
  }
  const fakeWorker = await call('POST', '/v1/ops/maintenance/gps-retention', {
    payload: { limit: 5 },
    client: 'worker',
  });
  assert.equal(fakeWorker.statusCode, 403, fakeWorker.body);
});

/** Five requests from one socket, each claiming a different client address. */
async function forwardedBurst(backend: Backend, peer: string) {
  const codes: number[] = [];
  for (let i = 0; i < 5; i++) {
    const response = await backend.app.inject({
      method: 'GET',
      url: '/v1/routes',
      remoteAddress: peer,
      headers: {
        'x-forwarded-for': `198.51.100.${i}`,
        'x-trotxi-client': 'commuter',
        'x-trotxi-build': '9',
        'x-trotxi-platform': 'ios',
      },
    });
    codes.push(response.statusCode);
  }
  return codes;
}

test('ASM-19 an untrusted peer cannot state the address it is limited by', async (t) => {
  // Every per-IP budget buckets on what the server sees. A deployment that has
  // not named its proxy must ignore the header, or a direct caller dodges its
  // own budget by inventing a new address for every request.
  const { backend } = await assembled(t, {
    REQUESTS_PER_IP_PER_MINUTE: '3',
    TRUST_PROXY: 'none',
  });
  const codes = await forwardedBurst(backend, '203.0.113.7');
  assert.equal(
    codes.filter((c) => c === 429).length,
    2,
    `a forged forwarded address bought a fresh budget: ${codes.join(',')}`,
  );
});

test('ASM-19b a named proxy is believed, so riders behind it keep their own budgets', async (t) => {
  // The other half, and the half that catches a value that is validated and
  // then dropped: behind a proxy this deployment has named, each client is
  // limited on its own address rather than all of them sharing the balancer's.
  const { backend } = await assembled(t, {
    REQUESTS_PER_IP_PER_MINUTE: '3',
    TRUST_PROXY: '127.0.0.1',
  });
  const codes = await forwardedBurst(backend, '127.0.0.1');
  assert.deepEqual(
    codes.filter((c) => c === 429),
    [],
    `the configured proxy was not believed: ${codes.join(',')}`,
  );
  // And the peer has to be the one that was named. An unnamed peer stating
  // someone else's address is still limited on its own.
  const stranger = await forwardedBurst(backend, '203.0.113.7');
  assert.equal(
    stranger.filter((c) => c === 429).length,
    2,
    `an unnamed peer was believed: ${stranger.join(',')}`,
  );
});

test('ASM-19c the backend is composed from configuration alone', () => {
  // No adapter parameter exists to pass a recording fake, a permissive session
  // callback or an in-memory object store through. A second required parameter
  // would fail this; an optional one would not, so the rule is also stated in
  // the README and enforced by review.
  assert.equal(composeBackend.length, 1);
});

test('ASM-20 money, coverage and a seat are one flow through the assembled backend', async (t) => {
  const { f, backend, call } = await assembled(t);
  // A committed purchase with its attempt, made by the domain fixture. Opening
  // checkout itself would call the provider, and nothing here talks to a
  // network: the point is what the assembled backend does with the money once
  // the provider says it arrived.
  // Coverage has to span now: the assembled backend closes ended periods on
  // the real clock, and a fixture month starting in January would be over.
  const now = new Date();
  const purchase = await f.buy(randomUUID(), now);
  const attempt = (
    await f.owner.query('SELECT * FROM app.payment_attempts WHERE purchase_id=$1', [purchase.id])
  ).rows[0];
  const body = JSON.stringify({
    event: 'charge.success',
    data: {
      id: '900001',
      reference: attempt.reference,
      status: 'success',
      amount: attempt.amount_pesewas,
      currency: 'GHS',
      domain: 'test',
      channel: 'mobile_money',
      fees: 0,
      paid_at: now.toISOString(),
    },
  });
  const delivered = await backend.app.inject({
    method: 'POST',
    url: '/webhooks/paystack',
    payload: body,
    headers: {
      'content-type': 'application/json',
      'x-paystack-signature': createHmac('sha512', PAYSTACK_KEY).update(body).digest('hex'),
    },
  });
  assert.equal(delivered.statusCode, 200, delivered.body);
  // Delivery settles the payment straight after the acknowledgement; the
  // payments job that follows is the safety net and finds nothing left.
  await backend.payments?.settled();
  const worked = await runJob(backend, { job: 'payments', limit: 10 });
  assert.equal(worked.status, 200, JSON.stringify(worked.body));
  assert.equal(
    (await f.owner.query("SELECT count(*)::int AS n FROM app.payment_events WHERE state='ready'"))
      .rows[0].n,
    0,
    'the webhook event was left for the inbox run',
  );
  // Payments granted coverage; membership materialised the commute the rider
  // paid for. Neither domain was called directly.
  const period = (
    await f.owner.query('SELECT * FROM app.billing_periods WHERE purchase_id=$1', [purchase.id])
  ).rows[0];
  assert.equal(period.state, 'open');
  assert.equal(
    (
      await f.owner.query(
        'SELECT COALESCE(SUM(delta_rides),0)::int AS n FROM app.ride_entries WHERE period_id=$1',
        [period.id],
      )
    ).rows[0].n,
    44,
  );
  const assignment = (
    await f.owner.query('SELECT * FROM app.commute_assignments WHERE period_id=$1', [period.id])
  ).rows[0];
  assert.ok(assignment, 'the paid-for commute was never materialised');
  // The rider reads their own membership through the assembled backend.
  const rider = await tokenFor(backend, f.actor.userId);
  const membership = await call('GET', '/v1/me/membership', {
    token: rider,
    client: 'commuter',
    platform: 'ios',
  });
  assert.equal(membership.statusCode, 200, membership.body);
  const view = membership.json().data;
  assert.equal(view.membership.lifecycle, 'open');
  assert.equal(view.coverage.id, period.id);
  // And takes a seat on a real run, which is transport's row and membership's
  // decision, reached over HTTP with the rider's own session.
  const outbound = f.input.legs.find((l) => l.direction === 'outbound')!;
  const travelDate = new Date(now.getTime() + 86400000).toISOString().slice(0, 10);
  const vehicle = (
    await f.owner.query(
      "INSERT INTO app.vehicles(plate,capacity) VALUES ('ASM 20',18) RETURNING id",
    )
  ).rows[0].id;
  await f.owner.query(
    `INSERT INTO app.trips(schedule_id,departure_id,pattern_version_id,service_date,scheduled_at,vehicle_id)
    SELECT id,departure_id,pattern_version_id,$2::date,$2::date+local_departure,$3
    FROM app.service_schedules WHERE id=$1`,
    [outbound.scheduleId, travelDate, vehicle],
  );
  const confirmed = await call('POST', '/v1/me/reservation-decisions', {
    token: rider,
    client: 'commuter',
    platform: 'ios',
    payload: { travelDate, direction: 'outbound', decision: 'confirm' },
  });
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  const reservation = (
    await f.owner.query('SELECT * FROM app.reservations WHERE period_id=$1', [period.id])
  ).rows[0];
  assert.equal(reservation.status, 'reserved');
  // Coverage the rider has paid for is not closed early. The batch does not
  // consider this period at all, which is the honest thing to assert here: the
  // seat does not block a close that was never attempted.
  //
  // That an unsettled funded seat blocks the close of the period funding it is
  // proven where it can be driven deterministically, by the preservation
  // harness at PAY-09, which fails if the refusal is reclassified.
  const close = await runJob(backend, { job: 'payments', limit: 10 });
  assert.equal(close.status, 200, JSON.stringify(close.body));
  const batch = (close.body as { data?: Record<string, unknown> }).data ?? close.body;
  assert.deepEqual(
    (batch as { periods: unknown }).periods,
    { considered: 0, succeeded: 0, blocked: 0, failed: 0, failures: [] },
    `a period whose coverage has not ended was considered for close: ${JSON.stringify(close.body)}`,
  );
  assert.equal(
    (await f.owner.query('SELECT state FROM app.billing_periods WHERE id=$1', [period.id])).rows[0]
      .state,
    'open',
  );
});

test('ASM-21 a provider this deployment does not have has no route at all', async (t) => {
  // With an Apple Developer account the deployment offers Apple and every
  // reviewed operation is routed, which ASM-10 checks. Without one, the
  // difference has to be visible in the surface rather than in a 503 a rider
  // meets after choosing the button.
  const { backend } = await assembled(t, { AUTH_PROVIDERS: 'google' });
  assert.equal(backend.app.hasRoute({ method: 'POST', url: '/v1/auth/google' }), true);
  assert.equal(backend.app.hasRoute({ method: 'POST', url: '/v1/auth/apple' }), false);
  const gone = await backend.app.inject({
    method: 'POST',
    url: '/v1/auth/apple',
    payload: { idToken: 'irrelevant' },
    headers: { 'x-trotxi-client': 'commuter', 'x-trotxi-build': '9', 'x-trotxi-platform': 'ios' },
  });
  assert.equal(gone.statusCode, 404, gone.body);
  assert.equal(gone.json().error.code, 'not_found');
  const absent = new Set(['signInApple', 'receiveResendWebhook']);
  const docs = (await backend.app.inject({ method: 'GET', url: '/docs/json' })).json();
  for (const [path, methods] of Object.entries(contract.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const enabled = !absent.has(operation.operationId);
      assert.equal(
        backend.app.hasRoute({
          method: method.toUpperCase() as 'GET',
          url: path.replaceAll(/\{([^}]+)\}/g, ':$1'),
        }),
        enabled,
        operation.operationId,
      );
      assert.equal(
        docs.paths[path]?.[method]?.operationId,
        enabled ? operation.operationId : undefined,
      );
    }
  }
});

test('ASM-22 two instances share one budget, and a closed window is the worker to clear', async (t) => {
  // The whole point of the shared counter: a budget kept in one process's
  // memory is a different budget in the next process, so scaling to two
  // instances quietly doubles what every rider is allowed.
  const f = await setup(t);
  const configuration = configurationFor(f, { REQUESTS_PER_MINUTE: '4' });
  const first = await composeBackend(configuration);
  t.after(() => first.close());
  const second = await composeBackend(configuration);
  t.after(() => second.close());
  const rider = await tokenFor(first, f.actor.userId);
  const ask = (backend: Backend) =>
    backend.app.inject({
      method: 'GET',
      url: '/v1/me/membership',
      headers: {
        authorization: `Bearer ${rider}`,
        'x-trotxi-client': 'commuter',
        'x-trotxi-build': '9',
        'x-trotxi-platform': 'ios',
      },
    });
  // Two each, alternating. A per-process budget of four would admit all four
  // and then four more; one shared budget of four admits exactly four.
  // The limiter uses fixed database-clock windows. A minute rollover between
  // calls legitimately resets the budget: collect six in one observed window
  // instead of assuming this test always starts far enough from its boundary.
  // Bound the attempts; a slow/inconclusive run must fail, never pass vacuously.
  let window: number | undefined;
  const codes: number[] = [];
  for (let i = 0; i < 18 && codes.length < 6; i++) {
    const response = await ask(i % 2 ? second : first);
    const row = (
      await f.owner.query(
        'SELECT window_started_at,count FROM app.admission_counters WHERE subject=$1',
        [f.actor.userId],
      )
    ).rows[0];
    assert.ok(row, 'admission must write the shared counter');
    const observed = row.window_started_at.getTime();
    if (observed !== window) {
      window = observed;
      codes.length = 0;
    }
    codes.push(response.statusCode);
    assert.equal(Number(row.count), codes.length, 'both instances count into this same window');
  }
  assert.equal(codes.length, 6, 'six alternating requests must share an observed window');
  assert.deepEqual(codes, [200, 200, 200, 200, 429, 429]);
  assert.equal(
    codes.filter((c) => c === 429).length,
    2,
    `the second instance did not share the first's budget: ${codes.join(',')}`,
  );
  const counter = (
    await f.owner.query('SELECT subject,count FROM app.admission_counters WHERE subject=$1', [
      f.actor.userId,
    ])
  ).rows[0];
  assert.equal(Number(counter.count), 6, 'both instances counted into one row');
  // A live window is a rider's spent budget: clearing it would hand them a
  // fresh one, so the guard refuses and the sweep leaves it alone.
  assert.equal(await first.admission.sweep(100), 0);
  await assert.rejects(
    () => f.runtime.query('DELETE FROM app.admission_counters WHERE subject=$1', [f.actor.userId]),
    /admission_window_live/,
  );
  await f.owner.query(
    "UPDATE app.admission_counters SET window_started_at=clock_timestamp()-interval '5 minutes' WHERE subject=$1",
    [f.actor.userId],
  );
  assert.equal(await first.admission.sweep(100), 1);
  assert.equal(
    (
      await f.owner.query(
        'SELECT count(*)::int AS n FROM app.admission_counters WHERE subject=$1',
        [f.actor.userId],
      )
    ).rows[0].n,
    0,
  );
  await first.app.inject({ url: '/v1/routes' });
  assert.ok(
    (await f.owner.query("SELECT subject FROM app.admission_counters WHERE subject LIKE 'ip:%'"))
      .rowCount! > 0,
    'live IP budgets must survive rider-window cleanup',
  );
});

test('ASM-24 composed replicas share hashed IP admission before authentication', async (t) => {
  const f = await setup(t);
  const configuration = configurationFor(f, { REQUESTS_PER_IP_PER_MINUTE: '1' });
  const first = await composeBackend(configuration),
    second = await composeBackend(configuration);
  t.after(() => first.close());
  t.after(() => second.close());
  const ipKey = Buffer.from(
    hkdfSync(
      'sha256',
      configuration.keys.cursorSecret,
      'trotxi:admission:v1',
      'ip-address-digest',
      32,
    ),
  );
  assert.notDeepEqual(ipKey, configuration.keys.cursorSecret);
  for (let attempt = 0; attempt < 6; attempt++) {
    // Shared buckets reset on the minute; the local limiter uses a rolling
    // minute. A boundary between replicas invalidates the pair, not either
    // limiter. Retry with a fresh IP so neither replica retains local spend.
    const ip = `192.0.2.${44 + attempt}`;
    const subject = `ip:all:${createHmac('sha256', ipKey).update(ip).digest('hex')}`;
    const request = {
      url: '/v1/routes',
      remoteAddress: ip,
      headers: { authorization: 'Bearer invalid-token' },
    };
    const readCounter = async () => {
      const row = (
        await f.owner.query(
          'SELECT window_started_at,count FROM app.admission_counters WHERE subject=$1',
          [subject],
        )
      ).rows[0];
      assert.ok(row, 'runtime composition must install shared IP admission');
      return row;
    };
    const accepted = await first.app.inject(request);
    const initial = await readCounter();
    assert.equal(accepted.statusCode, 400);
    assert.equal(Number(initial.count), 1);
    const refused = await second.app.inject(request);
    const final = await readCounter();
    if (final.window_started_at.getTime() !== initial.window_started_at.getTime()) {
      assert.equal(refused.statusCode, 400);
      assert.equal(Number(final.count), 1);
      continue;
    }
    assert.equal(refused.statusCode, 429);
    assert.equal(Number(final.count), 2);
    assert.ok(Number(refused.headers['retry-after']) > 0);
    assert.equal(subject.includes(ip), false);
    // Reusing the first replica is refused locally, before a database spend.
    const locallyRefused = await first.app.inject(request);
    assert.equal(locallyRefused.statusCode, 429);
    assert.equal(Number((await readCounter()).count), 2);
    return;
  }
  assert.fail('No pair of replica requests completed in the same admission window');
});
