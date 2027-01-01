import { seedRouteGrant } from './helpers/route-grants.js';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers/financial-fixture.js';
import { AccountService } from '../src/account/service.js';
import { MembershipService } from '../src/membership/service.js';
import { PushNotifications } from '../src/notifications/push.js';
import { PushSendError } from '../src/notifications/fcm.js';
import type { PushSender } from '../src/notifications/fcm.js';
import { FinancialFoundation } from '../src/payments/foundation.js';
import { createTransportApp } from '../src/http/app.js';
import { TransportError } from '../src/transport/errors.js';
import type { Actor } from '../src/transport/service.js';

type Response = { statusCode: number; body: string; json(): any };
function expectStatus(response: Response, code: number) {
  assert.equal(response.statusCode, code, response.body);
  return response.json().data;
}

/** A paid rider on a published corridor, a driver, and an HTTP surface. */
async function fixture(t: TestContext, options: { liveCacheMs?: number } = {}) {
  const f = await setup(t);
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [f.adminId]);
  const admin = { userId: f.adminId, sessionId: f.adminId };
  const publisherId = randomUUID();
  // Entitlement asks whether coverage is current, so the fixture lives on the
  // database's clock rather than a frozen one a year in the past.
  const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const membership = new MembershipService({
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    cursorSecret: Buffer.alloc(32, 9),
    now: () => new Date(),
    fareForSelection: async () => 600,
  });
  const financial = new FinancialFoundation({
    ...f.dependencies,
    assertCheckoutAllowed: membership.assertCheckoutAllowed,
    assertPeriodCanClose: membership.assertPeriodCanClose,
    materializeAssignment: membership.materializeAssignment,
  });
  const buy = async (who: Actor = f.actor) => {
    // Coverage that started yesterday and still runs, so "now" is inside it.
    const from = new Date(Date.now() - 86400000);
    const p = await financial.checkout(who, f.input, randomUUID(), from);
    assert.equal(await financial.fulfill(f.settle(p, from)), 'fulfilled');
    return f.period(p.id);
  };
  /** A driver with a real account, so the assigned-driver grant is testable. */
  const driverUser = (
    await f.owner.query("INSERT INTO app.users(role) VALUES ('driver') RETURNING id")
  ).rows[0].id;
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [driverUser]);
  const driverId = (
    await f.owner.query(
      "INSERT INTO app.drivers(user_id,name) VALUES ($1,'Trip fixture') RETURNING id",
      [driverUser],
    )
  ).rows[0].id;
  const outbound = f.input.legs[0]!;

  const trip = async (options: { day?: string; status?: string; scheduleId?: string } = {}) => {
    const scheduleId = options.scheduleId ?? outbound.scheduleId;
    const vehicle = (
      await f.owner.query(
        "INSERT INTO app.vehicles(plate,capacity,label) VALUES ($1,20,'Bus 7') RETURNING id",
        [randomUUID().slice(0, 8).toUpperCase()],
      )
    ).rows[0].id;
    const row = (
      await f.owner.query(
        `INSERT INTO app.trips(schedule_id,departure_id,pattern_version_id,service_date,scheduled_at,assigned_driver_id,vehicle_id)
        SELECT id,departure_id,pattern_version_id,$2::date,$2::date+local_departure,$3,$4
        FROM app.service_schedules WHERE id=$1 RETURNING *`,
        [scheduleId, options.day ?? day(), driverId, vehicle],
      )
    ).rows[0];
    if (options.status === 'active' || options.status === 'completed')
      await f.owner.query(
        "UPDATE app.trips SET status='active',started_at=clock_timestamp() WHERE id=$1",
        [row.id],
      );
    if (options.status === 'completed')
      await f.owner.query(
        "UPDATE app.trips SET status='completed',completed_at=clock_timestamp() WHERE id=$1",
        [row.id],
      );
    if (options.status === 'cancelled')
      await f.owner.query("UPDATE app.trips SET status='cancelled' WHERE id=$1", [row.id]);
    return row;
  };
  /** A live marker a given number of metres along the published line. */
  const place = async (tripId: string, metres: number, agoSeconds = 0) => {
    const position = (
      await f.owner.query(
        `INSERT INTO app.trip_positions
          (trip_id,client_fix_id,captured_at,effective_captured_at,received_at,location,payload_digest)
        SELECT $1,gen_random_uuid(),statement_timestamp()-make_interval(secs => $3),
          statement_timestamp()-make_interval(secs => $3),statement_timestamp(),
          ST_LineInterpolatePoint(g.line,LEAST(1,$2::float8/ST_Length(g.line::geography))),
          encode(sha256(gen_random_uuid()::text::bytea),'hex')
        FROM app.trips t
        JOIN app.route_pattern_versions v ON v.id=t.pattern_version_id
        JOIN app.route_geometries g ON g.id=v.geometry_id
        WHERE t.id=$1 RETURNING id`,
        [tripId, metres, agoSeconds],
      )
    ).rows[0].id;
    await f.owner.query(
      `INSERT INTO app.trip_live_positions(trip_id,position_id,effective_captured_at,received_at,location)
      SELECT trip_id,id,effective_captured_at,received_at,location FROM app.trip_positions WHERE id=$1
      ON CONFLICT (trip_id) DO UPDATE SET position_id=EXCLUDED.position_id,
        effective_captured_at=EXCLUDED.effective_captured_at,received_at=EXCLUDED.received_at,
        location=EXCLUDED.location,updated_at=clock_timestamp()`,
      [position],
    );
  };
  /** A second published corridor, so "only this route" means something. */
  const corridor = async (name: string, firstStopMetres = 0, stopCount = 2) => {
    const one = async (sql: string, args: unknown[] = []) =>
      (await f.owner.query(sql + ' RETURNING id', args)).rows[0].id as string;
    const route = await one('INSERT INTO app.routes(name) VALUES ($1)', [name]);
    const pattern = await one(
      "INSERT INTO app.route_patterns(route_id,direction) VALUES ($1,'outbound')",
      [route],
    );
    const version = await one(
      'INSERT INTO app.route_pattern_versions(pattern_id,revision) VALUES ($1,1)',
      [pattern],
    );
    const physical = await one(
      'INSERT INTO app.stops(name,latitude,longitude) VALUES ($1,5.6,-0.2)',
      [name],
    );
    const occurrences: string[] = [];
    for (let ordinal = 0; ordinal < stopCount; ordinal++)
      occurrences.push(
        await one(
          `INSERT INTO app.route_pattern_stops(pattern_version_id,stop_id,ordinal,name,latitude,longitude)
          VALUES ($1,$2,$3,$4,5.6,-0.2)`,
          [version, physical, ordinal, name],
        ),
      );
    const geometry = await one(
      `INSERT INTO app.route_geometries(pattern_version_id,source,line)
      VALUES ($1,'configured',ST_GeomFromText('LINESTRING(-0.2 5.6,-0.21 5.6,-0.2 5.6)',4326))`,
      [version],
    );
    for (const [index, occurrence] of occurrences.entries())
      await f.owner.query('INSERT INTO app.geometry_stop_distances VALUES ($1,$2,$3,$4)', [
        geometry,
        version,
        occurrence,
        firstStopMetres + index * 1000,
      ]);
    await f.owner.query("UPDATE app.route_geometries SET state='published' WHERE id=$1", [
      geometry,
    ]);
    await f.owner.query(
      `UPDATE app.route_pattern_versions
      SET state='published',geometry_id=$2,effective_from='2025-01-01' WHERE id=$1`,
      [version, geometry],
    );
    const departure = await one('INSERT INTO app.service_departures(pattern_id) VALUES ($1)', [
      pattern,
    ]);
    const schedule = await one(
      `INSERT INTO app.service_schedules(departure_id,pattern_id,pattern_version_id,service_window,local_departure,weekdays,effective_from)
      VALUES ($1,$2,$3,'morning','07:30',ARRAY[1,2,3,4,5,6,7]::smallint[],'2025-01-01')`,
      [departure, pattern, version],
    );
    return { routeId: route, scheduleId: schedule, patternVersionId: version };
  };
  /** Drive a request to a consented pause, the way ops would. */
  const pauseCoverage = async () => {
    const data = (o: any) => (o.body as any).data;
    const request = data(
      await membership.command(
        f.actor,
        'createCommuteRequest',
        undefined,
        {
          routeId: f.input.routeId,
          legs: f.input.legs,
          requestedDate: day(1),
          pauseIfWaitlisted: true,
        } as never,
        randomUUID(),
      ),
    );
    for (const action of ['waitlist', 'pause']) {
      const current = data(await membership.read(admin, 'listOpsCommuteRequests')).find(
        (r: any) => r.id === request.id,
      );
      await membership.command(
        admin,
        'decideCommuteRequest',
        request.id,
        { action, note: 'Trip fixture decision' } as never,
        randomUUID(),
        current.editToken,
      );
    }
    return request.id as string;
  };
  const app = await createTransportApp({
    pool: f.runtime,
    cursorSecret: Buffer.alloc(32, 9),
    authorizeSession: f.dependencies.authorizeSession,
    coordinateReservations: membership.coordinateReservations,
    membership,
    verifyAccess: async (header) =>
      ({
        'Bearer rider': f.actor,
        'Bearer other': f.other,
        'Bearer ops': admin,
        'Bearer publisher': { userId: publisherId, sessionId: publisherId },
        'Bearer driver': { userId: driverUser, sessionId: driverUser },
      })[header as string] ?? null,
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
    liveCacheMs: options.liveCacheMs,
  });
  t.after(() => app.close());
  const get = (path: string, who = 'rider') =>
    app.inject({
      method: 'GET',
      url: path,
      headers: {
        ...(who === 'none' ? {} : { authorization: `Bearer ${who}` }),
        'x-trotxi-client': who === 'ops' ? 'ops' : who === 'driver' ? 'driver' : 'commuter',
        'x-trotxi-build': '1',
        ...(who === 'ops' ? {} : { 'x-trotxi-platform': 'android' }),
      },
    }) as Promise<Response>;
  return {
    ...f,
    publisherId,
    admin,
    membership,
    financial,
    buy,
    trip,
    place,
    corridor,
    pauseCoverage,
    app,
    day,
    get,
    driverId,
    driverUser,
  };
}

test('TRP-12 expired raw positions are hidden even while physical deletion is delayed', async (t) => {
  const f = await fixture(t);
  const trip = await f.trip({ status: 'active' });
  const position = (
    await f.owner.query(
      `INSERT INTO app.trip_positions(trip_id,client_fix_id,captured_at,effective_captured_at,received_at,location,payload_digest)
    VALUES ($1,gen_random_uuid(),statement_timestamp()-interval '31 days',statement_timestamp()-interval '31 days',statement_timestamp()-interval '31 days',ST_SetSRID(ST_MakePoint(-0.2,5.6),4326),repeat('a',64)) RETURNING id`,
      [trip.id],
    )
  ).rows[0].id;
  await f.owner.query(
    `INSERT INTO app.trip_live_positions(trip_id,position_id,effective_captured_at,received_at,location)
    SELECT trip_id,id,effective_captured_at,received_at,location FROM app.trip_positions WHERE id=$1`,
    [position],
  );
  const data = expectStatus(await f.get(`/v1/trips/${trip.id}/live`, 'driver'), 200);
  assert.equal(data.position, null);
  assert.equal(data.state, 'awaiting_fix');
  assert.deepEqual(data.etas, []);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int n FROM app.trip_positions WHERE id=$1', [position]))
      .rows[0].n,
    1,
    'the read cannot depend on the sweep having run',
  );
});

test('TRP-01 the trip list is for signed-in riders, live corridors only, in departure order', async (t) => {
  const f = await fixture(t);
  await f.buy();
  const first = await f.trip({ day: f.day(0) });
  const second = await f.trip({ day: f.day(1) });
  const elsewhere = await f.corridor('Second corridor');
  const other = await f.trip({ day: f.day(0), scheduleId: elsewhere.scheduleId });

  assert.equal((await f.get('/v1/trips', 'none')).statusCode, 401);
  const listed = expectStatus(await f.get('/v1/trips'), 200);
  assert.deepEqual(
    listed.map((x: any) => x.id),
    [first.id, other.id, second.id],
    'every published departure, earliest first, across corridors',
  );
  assert.equal(listed[0].vehicleLabel, 'Bus 7');
  assert.equal('assignedDriverId' in listed[0], false, 'the catalogue never names the driver');
  assert.equal('vehicleId' in listed[0], false);

  assert.deepEqual(
    expectStatus(await f.get(`/v1/trips?routeId=${elsewhere.routeId}`), 200).map((x: any) => x.id),
    [other.id],
    'one corridor means one corridor',
  );
  assert.deepEqual(
    expectStatus(await f.get(`/v1/trips?fromDate=${f.day(1)}&toDate=${f.day(1)}`), 200).map(
      (x: any) => x.id,
    ),
    [second.id],
  );
  assert.equal((await f.get('/v1/trips?fromDate=2026-13-01')).statusCode, 400);
  assert.equal((await f.get('/v1/trips?fromDate=2026-01-05&toDate=2026-01-01')).statusCode, 400);

  // An archived corridor takes its departures out of the catalogue with it.
  await f.owner.query('UPDATE app.routes SET archived_at=clock_timestamp() WHERE id=$1', [
    elsewhere.routeId,
  ]);
  assert.deepEqual(
    expectStatus(await f.get('/v1/trips'), 200).map((x: any) => x.id),
    [first.id, second.id],
  );
});

test('TRP-02 a cursor belongs to the query that issued it', async (t) => {
  const f = await fixture(t);
  await f.buy();
  for (const offset of [0, 1, 2]) await f.trip({ day: f.day(offset) });
  const page = await f.get('/v1/trips?limit=1');
  const cursor = page.json().page.nextCursor;
  assert.ok(cursor, 'three departures do not fit one page');
  assert.equal(
    expectStatus(await f.get(`/v1/trips?limit=1&cursor=${encodeURIComponent(cursor)}`), 200)[0].id,
    (await f.get('/v1/trips?limit=2')).json().data[1].id,
    'the next page continues where the first stopped',
  );
  // The same cursor under a different filter would silently hide departures.
  assert.equal(
    (await f.get(`/v1/trips?limit=1&fromDate=${f.day(1)}&cursor=${encodeURIComponent(cursor)}`))
      .statusCode,
    400,
  );
});

test('TRP-03 getTrip is the catalogue view, and archived service is absent', async (t) => {
  const f = await fixture(t);
  await f.buy();
  const row = await f.trip({ status: 'active' });
  const data = expectStatus(await f.get(`/v1/trips/${row.id}`), 200);
  assert.partialDeepStrictEqual(data, {
    id: row.id,
    serviceDate: f.day(0),
    runNumber: 1,
    direction: 'outbound',
    status: 'active',
    vehicleLabel: 'Bus 7',
  });
  assert.equal((await f.get(`/v1/trips/${randomUUID()}`)).statusCode, 404);
  assert.equal((await f.get('/v1/trips/not-a-uuid')).statusCode, 404);

  const elsewhere = await f.corridor('Archived corridor');
  const doomed = await f.trip({ day: f.day(3), scheduleId: elsewhere.scheduleId });
  assert.equal((await f.get(`/v1/trips/${doomed.id}`)).statusCode, 200);
  await f.owner.query('UPDATE app.routes SET archived_at=clock_timestamp() WHERE id=$1', [
    elsewhere.routeId,
  ]);
  assert.equal(
    (await f.get(`/v1/trips/${doomed.id}`)).statusCode,
    404,
    'an archived corridor takes its departures with it',
  );
});

test('TRP-04 live position is for people entitled to watch this run', async (t) => {
  const f = await fixture(t);
  const period = await f.buy();
  const row = await f.trip({ status: 'active' });
  await f.place(row.id, 100);
  const live = (who: string) => f.get(`/v1/trips/${row.id}/live`, who);

  // A funded commute on this corridor is enough; a booking is not required.
  const watching = expectStatus(await live('rider'), 200);
  assert.equal(watching.state, 'live');
  assert.equal(watching.riderPickupOccurrenceId, f.input.legs[0]!.pickupOccurrenceId);
  // Ops and the assigned driver see it; neither of them boards anywhere.
  for (const who of ['ops', 'driver'])
    assert.equal(expectStatus(await live(who), 200).riderPickupOccurrenceId, null);
  assert.equal((await live('none')).statusCode, 401);
  assert.equal((await live('other')).statusCode, 404, 'no coverage, no location');

  // Every withdrawal of entitlement is the same 404, and none of them explain.
  const blocked = async (label: string) =>
    assert.equal((await live('rider')).statusCode, 404, label);
  const request = await f.pauseCoverage();
  assert.equal(
    (await f.owner.query('SELECT 1 FROM app.membership_pauses WHERE request_id=$1', [request]))
      .rowCount,
    1,
    'the fixture really paused something',
  );
  await blocked('paused coverage');
  const current = (f.membership as never as { read: Function }).read;
  void current;
  await f.membership.command(
    f.admin,
    'decideCommuteRequest',
    request,
    { action: 'resume', note: 'Trip fixture resume' } as never,
    randomUUID(),
    ((await f.membership.read(f.admin, 'listOpsCommuteRequests')).body as any).data.find(
      (r: any) => r.id === request,
    ).editToken,
  );
  assert.equal((await live('rider')).statusCode, 200, 'resuming restores the view');

  const restriction = (
    await f.owner.query(
      `INSERT INTO app.account_restrictions(user_id,actor_user_id,reason,review_at)
      VALUES ($1,$2,'under review',clock_timestamp()+interval '30 days') RETURNING id`,
      [f.actor.userId, f.adminId],
    )
  ).rows[0].id;
  await blocked('account restriction');
  await f.owner.query(
    `UPDATE app.account_restrictions SET released_at=clock_timestamp(),released_by=$2,
      release_reason='cleared' WHERE id=$1`,
    [restriction, f.adminId],
  );
  assert.equal((await live('rider')).statusCode, 200, 'and releasing it restores the view');

  // A seat held on this very run stands on its own: a rider whose commute has
  // since moved elsewhere still watches the bus they are booked on. Booking
  // happens while the departure is still scheduled, as it does in service.
  const booked = await f.trip({ day: f.day(1) });
  await f.membership.command(
    f.actor,
    'decideReservation',
    undefined,
    { travelDate: f.day(1), direction: 'outbound', decision: 'confirm' } as never,
    randomUUID(),
  );
  await f.owner.query(
    "UPDATE app.trips SET status='active',started_at=clock_timestamp() WHERE id=$1",
    [booked.id],
  );
  await f.place(booked.id, 150);
  await f.owner.query(
    'UPDATE app.commute_assignments SET effective_to=$2::date WHERE period_id=$1 AND effective_to IS NULL',
    [period.id, f.day(0)],
  );
  assert.equal((await live('rider')).statusCode, 404, 'the commute no longer covers this run');
  const seat = expectStatus(await f.get(`/v1/trips/${booked.id}/live`), 200);
  assert.equal(seat.riderPickupOccurrenceId, f.input.legs[0]!.pickupOccurrenceId);
  await f.owner.query("UPDATE app.reservations SET status='declined' WHERE user_id=$1", [
    f.actor.userId,
  ]);
  assert.equal(
    (await f.get(`/v1/trips/${booked.id}/live`)).statusCode,
    404,
    'a declined seat confers nothing',
  );
});

test('TRP-05 a run reports what it is doing, and never predicts from a stale fix', async (t) => {
  const f = await fixture(t);
  await f.buy();
  const shape = (data: any) => ({
    state: data.state,
    position: data.position === null ? null : 'present',
    etas: data.etas.length > 0,
  });
  const live = async (row: { id: string }) =>
    shape(expectStatus(await f.get(`/v1/trips/${row.id}/live`), 200));

  assert.deepEqual(await live(await f.trip({ day: f.day(0) })), {
    state: 'not_started',
    position: null,
    etas: false,
  });
  assert.deepEqual(await live(await f.trip({ day: f.day(1), status: 'active' })), {
    state: 'awaiting_fix',
    position: null,
    etas: false,
  });

  const running = await f.trip({ day: f.day(2), status: 'active' });
  await f.place(running.id, 100);
  const fresh = expectStatus(await f.get(`/v1/trips/${running.id}/live`), 200);
  assert.deepEqual(shape(fresh), { state: 'live', position: 'present', etas: true });
  assert.equal(fresh.trip.id, running.id);
  assert.equal(fresh.trip.patternVersionId, fresh.patternVersionId);
  assert.ok(fresh.position.ageSeconds <= 2, String(fresh.position.ageSeconds));
  assert.ok(fresh.serverTime > fresh.position.capturedAt);
  const cached = expectStatus(await f.get(`/v1/trips/${running.id}/live`), 200);
  assert.equal(cached.serverTime, fresh.serverTime, 'shared live work is reused briefly per trip');

  // A fix the projection is still showing, but old enough to be labelled.
  const lagging = await f.trip({ day: f.day(3), status: 'active' });
  await f.place(lagging.id, 200, 60);
  assert.deepEqual(await live(lagging), { state: 'stale', position: 'present', etas: true });

  const ancient = await f.trip({ day: f.day(4), status: 'active' });
  await f.place(ancient.id, 300, 130);
  assert.deepEqual(
    await live(ancient),
    { state: 'stale', position: 'present', etas: false },
    'the marker and its age still go out; a predicted arrival does not',
  );

  const done = await f.trip({ day: f.day(5), status: 'active' });
  await f.place(done.id, 400);
  await f.owner.query(
    "UPDATE app.trips SET status='completed',completed_at=clock_timestamp() WHERE id=$1",
    [done.id],
  );
  assert.deepEqual(await live(done), { state: 'ended', position: null, etas: false });
});

test('TRP-06 an estimate says what it was built from', async (t) => {
  const f = await fixture(t, { liveCacheMs: 0 });
  await f.buy();
  const run = await f.trip({ status: 'active' });
  await f.place(run.id, 0);
  const fallback = expectStatus(await f.get(`/v1/trips/${run.id}/live`), 200).etas;
  assert.equal(fallback.length, 1, 'one stop lies ahead of the origin');
  assert.equal(fallback[0].basis, 'fallback', 'nothing has been learned here yet');
  assert.ok(Math.abs(fallback[0].distanceMeters - 1000) < 20, fallback[0].distanceMeters);
  assert.ok(Math.abs(fallback[0].durationSeconds - 1000 / 6) < 5, fallback[0].durationSeconds);

  // Two runs is not yet evidence, so the estimate still says it fell back.
  const learn = (samples: number) =>
    f.owner.query(
      `INSERT INTO app.segment_speeds
        (pattern_version_id,service_window,from_ordinal,metres_per_second,sample_count,geometry_id)
      SELECT v.id,'morning',0,4,$2,v.geometry_id FROM app.route_pattern_versions v WHERE v.id=$1
      ON CONFLICT (pattern_version_id,service_window,from_ordinal) DO UPDATE
        SET metres_per_second=EXCLUDED.metres_per_second,sample_count=EXCLUDED.sample_count`,
      [run.pattern_version_id, samples],
    );
  await learn(2);
  assert.equal(
    expectStatus(await f.get(`/v1/trips/${run.id}/live`), 200).etas[0].basis,
    'fallback',
  );
  await learn(3);
  const observed = expectStatus(await f.get(`/v1/trips/${run.id}/live`), 200).etas[0];
  assert.equal(observed.basis, 'observed');
  assert.ok(Math.abs(observed.durationSeconds - 1000 / 4) < 5, observed.durationSeconds);
});

test("TRP-07 publishing a future revision leaves today's departures visible", async (t) => {
  const f = await fixture(t);
  await f.buy();
  const run = await f.trip({ status: 'active' });
  await f.place(run.id, 100);
  assert.equal((await f.get(`/v1/trips/${run.id}/live`, 'ops')).statusCode, 200);

  // Publication retires the predecessor the moment the new revision is
  // accepted, even for a date a day out. The old revision is still the one
  // running today, and its departures are still real service.
  const version = (
    await f.owner.query('SELECT * FROM app.route_pattern_versions WHERE id=$1', [
      run.pattern_version_id,
    ])
  ).rows[0];
  const stops = (
    await f.owner.query(
      'SELECT * FROM app.route_pattern_stops WHERE pattern_version_id=$1 ORDER BY ordinal',
      [version.id],
    )
  ).rows;
  await f.owner.query("INSERT INTO app.users(id,role) VALUES ($1,'admin')", [f.publisherId]);
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [f.publisherId]);
  await seedRouteGrant(f.owner, f.adminId, 'edit_route_drafts');
  await seedRouteGrant(f.owner, f.publisherId, 'publish_routes');
  const post = (url: string, payload: unknown, token?: string) =>
    f.app.inject({
      method: 'POST',
      url,
      payload: payload as never,
      headers: {
        authorization: url.endsWith('/publish') ? 'Bearer publisher' : 'Bearer ops',
        'x-trotxi-client': 'ops',
        'x-trotxi-build': '1',
        'idempotency-key': randomUUID(),
        ...(token ? { 'if-match': token } : {}),
      },
    }) as Promise<Response>;
  const draft = expectStatus(
    await post(`/v1/ops/route-patterns/${version.pattern_id}/versions`, {
      stops: stops.map((s: any) => ({
        stopId: s.stop_id,
        name: s.name,
        location: { latitude: Number(s.latitude), longitude: Number(s.longitude) },
      })),
      geometry: {
        points: [
          { latitude: 5.6, longitude: -0.2 },
          { latitude: 5.6, longitude: -0.21 },
          { latitude: 5.6, longitude: -0.2 },
        ],
        stopDistancesMeters: [0, 1000],
      },
    }),
    201,
  );
  expectStatus(
    await post(
      `/v1/ops/route-patterns/${version.pattern_id}/versions/${draft.id}/publish`,
      {
        reason: 'A revision for tomorrow',
        effectiveFrom: new Date(Date.now() + 86400000).toISOString(),
      },
      draft.editToken,
    ),
    200,
  );
  const retired = (
    await f.owner.query('SELECT state,effective_to FROM app.route_pattern_versions WHERE id=$1', [
      version.id,
    ])
  ).rows[0];
  assert.equal(retired.state, 'retired', 'the fixture really did retire the predecessor');
  assert.ok(new Date() < retired.effective_to, 'and it is still the effective revision');

  assert.equal((await f.get(`/v1/trips/${run.id}`)).statusCode, 200);
  assert.equal((await f.get(`/v1/trips/${run.id}/live`, 'ops')).statusCode, 200);
  assert.equal(
    expectStatus(await f.get('/v1/trips'), 200).some((r: any) => r.id === run.id),
    true,
  );
});

test('TRP-08 coverage that has lapsed buys no more watching', async (t) => {
  const f = await fixture(t);
  // Bought four months ago and never renewed. No month arithmetic: the period
  // states its own end, and the run is placed just inside it.
  const bought = new Date(Date.now() - 120 * 86400000);
  const purchase = await f.financial.checkout(f.actor, f.input, randomUUID(), bought);
  assert.equal(await f.financial.fulfill(f.settle(purchase, bought)), 'fulfilled');
  const period = await f.period(purchase.id);
  const ends = period.effective_ends_at as Date;
  const run = await f.trip({ day: ends.toISOString().slice(0, 10) });
  // An ordinary delayed run that crossed the paid deadline while running.
  await f.owner.query(
    "UPDATE app.trips SET scheduled_at=$2,status='active',started_at=$2 WHERE id=$1",
    [run.id, new Date(ends.getTime() - 60_000)],
  );
  await f.place(run.id, 100);
  const facts = (
    await f.owner.query(
      `SELECT effective_ends_at,clock_timestamp() AS now,
        (SELECT count(*)::int FROM app.reservations WHERE user_id=$2) AS seats
      FROM app.billing_periods WHERE id=$1`,
      [period.id, f.actor.userId],
    )
  ).rows[0];
  assert.ok(facts.effective_ends_at < facts.now, 'coverage really has lapsed');
  assert.equal(facts.seats, 0, 'and there is no seat to carry it');
  assert.equal((await f.get(`/v1/trips/${run.id}/live`)).statusCode, 404);
  assert.equal(
    (await f.get(`/v1/trips/${run.id}/live`, 'ops')).statusCode,
    200,
    'ops still sees it',
  );
});

test('TRP-09 a line that doubles back keeps counting down on the way home', async (t) => {
  const f = await fixture(t, { liveCacheMs: 0 });
  await f.buy();
  const route = await f.corridor('Three-stop loop', 0, 3);
  const run = await f.trip({ status: 'active', scheduleId: route.scheduleId });
  const stops = (
    await f.owner.query(
      'SELECT id,ordinal FROM app.route_pattern_stops WHERE pattern_version_id=$1 ORDER BY ordinal',
      [route.patternVersionId],
    )
  ).rows;
  await f.owner.query('UPDATE app.trips SET current_stop_occurrence_id=$2 WHERE id=$1', [
    run.id,
    stops[1].id,
  ]);

  // Past the middle stop, on a line that returns along its own path. Locating
  // the bus on the whole line would answer with the outbound pass and pin
  // every remaining estimate to the last arrival.
  for (const [travelled, remaining] of [
    [1500, 500],
    [1800, 200],
  ] as const) {
    await f.place(run.id, travelled);
    const etas = expectStatus(await f.get(`/v1/trips/${run.id}/live`, 'ops'), 200).etas;
    assert.equal(
      etas.some((e: any) => e.stopOccurrenceId === stops[1].id),
      false,
      'a recorded arrival stays behind the bus',
    );
    const next = etas.find((e: any) => e.stopOccurrenceId === stops[2].id);
    assert.ok(next, 'the last stop is still ahead');
    assert.ok(
      Math.abs(next.distanceMeters - remaining) < 30,
      `at ${travelled}m expected about ${remaining}m, got ${next.distanceMeters}`,
    );
    assert.ok(
      Math.abs(next.durationSeconds - remaining / 6) < 6,
      `at ${travelled}m expected about ${Math.round(remaining / 6)}s, got ${next.durationSeconds}`,
    );
  }
});

test('TRP-10 the run up to the first stop is ground the rider is waiting through', async (t) => {
  const f = await fixture(t);
  await f.buy();
  const route = await f.corridor('Offset first stop', 200);
  const run = await f.trip({ status: 'active', scheduleId: route.scheduleId });
  const stops = (
    await f.owner.query(
      'SELECT id,ordinal FROM app.route_pattern_stops WHERE pattern_version_id=$1 ORDER BY ordinal',
      [route.patternVersionId],
    )
  ).rows;
  await f.place(run.id, 0);
  const etas = expectStatus(await f.get(`/v1/trips/${run.id}/live`, 'ops'), 200).etas;
  assert.equal(etas.length, 2, 'both stops are still ahead of a bus at the origin');
  assert.equal(etas[0].stopOccurrenceId, stops[0].id);
  assert.ok(Math.abs(etas[0].distanceMeters - 200) < 20, etas[0].distanceMeters);
  assert.ok(Math.abs(etas[0].durationSeconds - 200 / 6) < 5, etas[0].durationSeconds);
  // The second stop's wait includes the approach, not only the segment between.
  assert.ok(Math.abs(etas[1].distanceMeters - 1200) < 20, etas[1].distanceMeters);
  assert.ok(Math.abs(etas[1].durationSeconds - 1200 / 6) < 8, etas[1].durationSeconds);
});

test('TRP-11 a day that never existed is a bad request, not a crash', async (t) => {
  const f = await fixture(t);
  await f.buy();
  for (const value of ['2026-02-30', '2026-13-01', '2026-00-10', '2025-02-29', '0000-01-01'])
    assert.equal(
      (await f.get(`/v1/trips?fromDate=${value}`)).statusCode,
      400,
      `${value} is not a calendar day`,
    );
  assert.equal((await f.get('/v1/trips?fromDate=2024-02-29')).statusCode, 200, 'a leap day is');
});

test('TRP-14 recorded arrival is included only in the entitled live snapshot', async (t) => {
  const f = await fixture(t, { liveCacheMs: 0 });
  await f.buy();
  const running = await f.trip({ status: 'active' });
  const path = `/v1/trips/${running.id}/live`;
  assert.equal(expectStatus(await f.get(path), 200).lastReachedStopOccurrenceId, null);
  const pickup = f.input.legs[0]!.pickupOccurrenceId;
  await f.owner.query('UPDATE app.trips SET current_stop_occurrence_id=$2 WHERE id=$1', [
    running.id,
    pickup,
  ]);
  const live = expectStatus(await f.get(path), 200);
  assert.equal(live.lastReachedStopOccurrenceId, pickup);
  assert.equal(live.riderPickupOccurrenceId, pickup);
  assert.equal(live.state, 'awaiting_fix', 'recording arrival alone never manufactures GPS');
  assert.equal(live.position, null);
  const catalogue = expectStatus(await f.get(`/v1/trips/${running.id}`), 200);
  assert.equal('lastReachedStopOccurrenceId' in catalogue, false);
  assert.equal(
    (await f.get(path, 'other')).statusCode,
    404,
    'progress uses the same live entitlement',
  );
  assert.equal('assignedDriverId' in live, false);
  assert.equal('driverPhone' in live, false);
  const dropoff = f.input.legs[0]!.dropoffOccurrenceId;
  await f.owner.query('UPDATE app.trips SET current_stop_occurrence_id=$2 WHERE id=$1', [
    running.id,
    dropoff,
  ]);
  assert.equal(expectStatus(await f.get(path), 200).lastReachedStopOccurrenceId, dropoff);
});

/** A booked rider with a phone, a bus on the road and a push worker. */
async function busNearFixture(t: TestContext) {
  const f = await fixture(t);
  await f.buy();
  const trip = await f.trip({ day: f.day(1) });
  await f.membership.command(
    f.actor,
    'decideReservation',
    undefined,
    { travelDate: f.day(1), direction: 'outbound', decision: 'confirm' } as never,
    randomUUID(),
  );
  const account = new AccountService({
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    deviceKey: Buffer.alloc(32, 2),
  });
  await account.handle(
    f.actor,
    'registerDevice',
    { platform: 'android', token: 'rider-token' },
    undefined,
    randomUUID(),
  );
  const sent: { kind?: string; expiresAt?: Date }[] = [];
  const provider: { failure?: Error } = {};
  const sender: PushSender = {
    send: async (_token, _id, _source, kind, expiresAt) => {
      if (provider.failure) throw provider.failure;
      sent.push({ kind, expiresAt });
      return 'provider-id';
    },
  };
  const push = new PushNotifications({
    pool: f.runtime,
    deviceKey: Buffer.alloc(32, 2),
    sender,
  });
  const start = () =>
    f.owner.query("UPDATE app.trips SET status='active',started_at=clock_timestamp() WHERE id=$1", [
      trip.id,
    ]);
  const reach = (stop: string | null) =>
    f.owner.query('UPDATE app.trips SET current_stop_occurrence_id=$2 WHERE id=$1', [
      trip.id,
      stop,
    ]);
  /** Set up a state directly, without the service rules that guard it. */
  const unguarded = async (sql: string, args: unknown[]) => {
    const c = await f.owner.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role=replica');
      assert.equal((await c.query(sql, args)).rowCount, 1);
      await c.query('COMMIT');
    } finally {
      c.release();
    }
  };
  const seat = (set: string, args: unknown[] = []) =>
    unguarded(`UPDATE app.reservations SET ${set} WHERE trip_id=$1 AND user_id=$2`, [
      trip.id,
      f.actor.userId,
      ...args,
    ]);
  /** Move the departure, since a seat can only be booked ahead of it. */
  const departs = (seconds: number) =>
    unguarded(
      `UPDATE app.trips SET scheduled_at=clock_timestamp()+make_interval(secs => $2) WHERE id=$1`,
      [trip.id, seconds],
    );
  await departs(-60);
  /** One worker pass, and how many bus alerts have ever gone out. */
  const alerts = async (limit?: number) => {
    await push.drain(limit);
    return sent.filter((s) => s.kind === 'bus_near').length;
  };
  const rows = async () =>
    (
      await f.owner.query(
        'SELECT state,failure_code FROM app.push_deliveries WHERE bus_near_reservation_id IS NOT NULL',
      )
    ).rows;
  return {
    ...f,
    trip,
    anotherTrip: f.trip,
    sent,
    provider,
    start,
    reach,
    departs,
    unguarded,
    seat,
    alerts,
    rows,
  };
}

test('BUS-01 a booked rider hears once that the bus is close to their stop', async (t) => {
  const f = await busNearFixture(t);
  const [pickup, next] = (
    await f.owner.query(
      'SELECT id FROM app.route_pattern_stops WHERE pattern_version_id=$1 ORDER BY ordinal',
      [f.trip.pattern_version_id],
    )
  ).rows.map((r) => r.id);
  // Board at the second stop, a kilometre along, on a road that runs at 1 m/s.
  await f.seat('pickup_occurrence_id=$3,dropoff_occurrence_id=$4', [next, pickup]);
  await f.owner.query(
    `INSERT INTO app.segment_speeds
      (pattern_version_id,service_window,from_ordinal,metres_per_second,sample_count,geometry_id)
    SELECT v.id,'morning',0,1,3,v.geometry_id FROM app.route_pattern_versions v WHERE v.id=$1`,
    [f.trip.pattern_version_id],
  );
  await f.place(f.trip.id, 600);
  assert.equal(await f.alerts(), 0, 'the run has not started');
  await f.start();
  await f.place(f.trip.id, 600);
  assert.equal(await f.alerts(), 0, 'still on its way to the first stop, wherever that passes');
  await f.reach(pickup);
  await f.place(f.trip.id, 100);
  assert.equal(await f.alerts(), 0, 'fifteen minutes away is not close');
  await f.departs(300);
  await f.place(f.trip.id, 600);
  assert.equal(await f.alerts(), 0, 'seven minutes of road after five of waiting');

  await f.departs(60);
  assert.equal(await f.alerts(), 1);
  const { expiresAt } = f.sent.find((s) => s.kind === 'bus_near')!;
  const left = expiresAt!.getTime() - Date.now();
  assert.ok(left > 540_000 && left <= 600_000, `expires in ${left} ms`);
  await f.place(f.trip.id, 700);
  assert.equal(await f.alerts(), 1, 'said once, however long the traffic');
  assert.deepEqual(await f.rows(), [{ state: 'accepted', failure_code: null }]);
});

test('BUS-02 the first stop counts as close by distance, until the bus leaves it', async (t) => {
  const f = await busNearFixture(t);
  const pickup = f.input.legs[0]!.pickupOccurrenceId;
  const at = async (longitude: number) => {
    await f.place(f.trip.id, 0);
    await f.unguarded(
      `UPDATE app.trip_live_positions SET location=ST_SetSRID(ST_MakePoint($2,5.6),4326)
      WHERE trip_id=$1`,
      [f.trip.id, longitude],
    );
  };
  await f.start();
  await f.place(f.trip.id, 0, 130);
  assert.equal(await f.alerts(), 0, 'an old position says nothing about now');
  // 0.01 degrees of longitude is about 1.1 km here.
  await at(-0.23);
  assert.equal(await f.alerts(), 0, 'three kilometres out');
  await f.reach(pickup);
  await at(-0.205);
  assert.equal(await f.alerts(), 0, 'it has been and gone');
  await f.reach(f.input.legs[0]!.dropoffOccurrenceId);
  await at(-0.2);
  assert.equal(await f.alerts(), 0, 'the pickup is behind the bus');
  await f.reach(pickup);
  await f.departs(1500);
  assert.equal(await f.alerts(), 0, 'early, and not leaving for twenty-five minutes');
  await f.departs(540);
  assert.equal(await f.alerts(), 1, 'standing at the stop');
});

test('BUS-03 only a rider still waiting with live coverage is told', async (t) => {
  const f = await busNearFixture(t);
  await f.start();
  await f.place(f.trip.id, 100);
  for (const status of ['boarded', 'declined', 'no_show']) {
    await f.seat('status=$3', [status]);
    assert.equal(await f.alerts(), 0, status);
  }
  await f.seat("status='reserved'");
  const restriction = (
    await f.owner.query(
      `INSERT INTO app.account_restrictions(user_id,actor_user_id,reason,review_at)
      VALUES ($1,$2,'under review',clock_timestamp()+interval '30 days') RETURNING id`,
      [f.actor.userId, f.adminId],
    )
  ).rows[0].id;
  assert.equal(await f.alerts(), 0, 'account restriction');
  await f.owner.query(
    `UPDATE app.account_restrictions SET released_at=clock_timestamp(),released_by=$2,
      release_reason='cleared' WHERE id=$1`,
    [restriction, f.adminId],
  );
  assert.deepEqual(await f.rows(), []);

  // The provider refuses, and the rider boards before the retry.
  f.provider.failure = new PushSendError(true);
  assert.equal(await f.alerts(), 0);
  assert.deepEqual(await f.rows(), [{ state: 'pending', failure_code: 'provider_unavailable' }]);
  f.provider.failure = undefined;
  await f.seat("status='boarded'");
  await f.owner.query(
    "UPDATE app.push_deliveries SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE state='pending'",
  );
  assert.equal(await f.alerts(), 0);
  assert.deepEqual(await f.rows(), [{ state: 'cancelled', failure_code: 'ineligible' }]);
});

test('BUS-04 buses still far off do not hold back one that is close', async (t) => {
  const f = await busNearFixture(t);
  await f.start();
  await f.place(f.trip.id, 0);
  // An earlier departure with its own waiting rider, three kilometres out.
  const far = await f.anotherTrip({ day: f.day(2) });
  await f.unguarded(
    `INSERT INTO app.reservations(user_id,period_id,assignment_id,selection_id,direction,service_date,
      trip_id,schedule_id,pattern_version_id,pickup_occurrence_id,dropoff_occurrence_id,status,source)
    SELECT user_id,period_id,assignment_id,selection_id,direction,service_date+1,
      $2,schedule_id,pattern_version_id,pickup_occurrence_id,dropoff_occurrence_id,status,source
    FROM app.reservations WHERE trip_id=$1`,
    [f.trip.id, far.id],
  );
  await f.unguarded(
    `UPDATE app.trips SET status='active',started_at=clock_timestamp(),
      scheduled_at=clock_timestamp()-interval '2 minutes' WHERE id=$1`,
    [far.id],
  );
  await f.place(far.id, 0);
  await f.unguarded(
    `UPDATE app.trip_live_positions SET location=ST_SetSRID(ST_MakePoint(-0.23,5.6),4326)
    WHERE trip_id=$1`,
    [far.id],
  );
  assert.equal(await f.alerts(1), 1);
  const alerted = await f.owner.query(
    `SELECT r.trip_id FROM app.push_deliveries p JOIN app.reservations r
      ON r.id=p.bus_near_reservation_id`,
  );
  assert.deepEqual(alerted.rows, [{ trip_id: f.trip.id }]);
});
