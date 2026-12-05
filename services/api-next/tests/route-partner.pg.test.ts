import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { routePartnerFixture } from './helpers/route-partner-fixture.js';

test('Assign Partner checks seats, explicit ownership and service duration and commits both records once', async (t) => {
  const f = await routePartnerFixture(t);
  const headers = {
    authorization: 'Bearer review-admin',
    'x-trotxi-client': 'ops',
    'x-trotxi-build': '1',
  };
  const get = async (url: string) => {
    const r = await f.app.inject({ method: 'GET', url, headers });
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  const winPath = '/v1/ops/routes/' + f.routeId + '/partner-window';
  const choices = '/v1/ops/trips/' + f.tripId + '/partner-vehicles';
  const window = (await get(winPath)).data;
  assert.equal(window.trip.id, f.tripId);
  assert.equal(window.companyId, null);
  const first = await get(choices + '?limit=1');
  assert.equal(first.data.length, 1);
  assert.ok(first.page.nextCursor);
  const next = await get(choices + '?limit=1&cursor=' + encodeURIComponent(first.page.nextCursor));
  assert.notEqual(next.data[0].id, first.data[0].id);
  const all = (await get(choices)).data;
  assert.equal(all.length, 3);
  assert.equal(all.find((v: { id: string }) => v.id === f.busy.id).readiness, 'conflict');
  assert.equal(all.find((v: { id: string }) => v.id === f.southVan.id).readiness, 'ready');
  const put = (
    vehicleId: string,
    companyId: string,
    key = randomUUID(),
    routeVersion = window.routeVersion,
    tag = window.trip.editToken,
  ) =>
    f.app.inject({
      method: 'PUT',
      url: '/v1/ops/trips/' + f.tripId + '/assignment',
      headers: { ...headers, 'if-match': tag, 'idempotency-key': key },
      payload: {
        driverId: f.driver.id,
        vehicleId,
        routePartner: { routeId: f.routeId, companyId, routeVersion },
      },
    });
  const events = async () =>
    (await f.owner.query('SELECT count(*)::int AS n FROM app.route_partner_assignment_events'))
      .rows[0].n;
  assert.equal((await put(f.northVan.id, f.south.id)).statusCode, 409);
  assert.equal((await put(f.unowned.id, f.south.id)).statusCode, 409);
  assert.equal((await put(f.busy.id, f.south.id)).statusCode, 409);
  const undated = (
    await f.owner.query(
      `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,vehicle_id)
    SELECT id,pattern_version_id,departure_id,current_date+3,(current_date+3)+time '06:00',$2 FROM app.service_schedules WHERE id=$1 RETURNING id`,
      [f.input.legs[1]!.scheduleId, f.southVan.id],
    )
  ).rows[0].id;

  assert.equal(
    (await get(choices)).data.find((v: { id: string }) => v.id === f.southVan.id).readiness,
    'unknown',
  );
  assert.equal((await put(f.southVan.id, f.south.id)).statusCode, 409);
  assert.equal(await events(), 0);
  await f.owner.query("UPDATE app.trips SET status='cancelled' WHERE id=$1", [undated]);
  await f.owner.query("UPDATE app.routes SET description='Different editor' WHERE id=$1", [
    f.routeId,
  ]);
  assert.equal((await put(f.southVan.id, f.south.id)).statusCode, 412);
  const refreshed = (await get(winPath)).data;
  const key = randomUUID();
  const confirm = () =>
    put(f.southVan.id, f.south.id, key, refreshed.routeVersion, refreshed.trip.editToken);
  const ok = await confirm();
  assert.equal(ok.statusCode, 200, ok.body);
  const replay = await confirm();
  assert.equal(replay.statusCode, 200);
  assert.deepEqual(ok.json(), replay.json());
  assert.equal(await events(), 1);
  const after = (await get(winPath)).data;
  assert.equal(after.companyId, f.south.id);
  assert.equal(after.trip.vehicleId, f.southVan.id);
  assert.equal(after.trip.driverId, f.driver.id);
  assert.equal(
    (await f.owner.query('SELECT fleet_operator_id FROM app.drivers WHERE id=$1', [f.driver.id]))
      .rows[0].fleet_operator_id,
    f.north.id,
  );
  assert.equal(
    (await f.owner.query('SELECT owner_operator_id FROM app.vehicles WHERE id=$1', [f.southVan.id]))
      .rows[0].owner_operator_id,
    f.south.id,
  );
  await f.owner.query("UPDATE app.trips SET status='cancelled' WHERE id=ANY($1)", [
    [f.tripId, f.otherTrip],
  ]);
  assert.equal((await get(winPath)).data.trip, null);
});
