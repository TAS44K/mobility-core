import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { reliefAssignmentFixture } from './helpers/relief-assignment-fixture.js';
import { tripEditToken } from '../src/transport/service.js';

async function fixture(t: TestContext) {
  const f = await reliefAssignmentFixture(t);
  const headers = {
    authorization: 'Bearer ' + f.staffToken,
    'x-trotxi-client': 'ops',
    'x-trotxi-build': '1',
  };
  const tag = async (id: string) =>
    tripEditToken(
      (await f.owner.query('SELECT id,version FROM app.trips WHERE id=$1', [id])).rows[0],
    );
  const put = async (
    id: string,
    vehicleId: string,
    key = randomUUID(),
    edit?: string,
    extra: Record<string, unknown> = {},
  ) =>
    f.app.inject({
      method: 'PUT',
      url: '/v1/ops/trips/' + id + '/assignment',
      headers: { ...headers, 'if-match': edit ?? (await tag(id)), 'idempotency-key': key },
      payload: { driverId: f.candidate.id, vehicleId, confirmRelief: true, ...extra },
    });
  const read = async (vehicleId: string) => {
    const r = await f.app.inject({
      method: 'GET',
      url: '/v1/ops/trips/' + f.tripId + '/relief-candidates?vehicleId=' + vehicleId,
      headers,
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().data;
  };
  const count = async () =>
    (
      await f.owner.query(
        "SELECT count(*)::int AS n FROM app.trip_events WHERE operation='assign' AND trip_id IN ($1,$2)",
        [f.tripId, f.otherTrip],
      )
    ).rows[0].n;
  return { ...f, put, tag, count, read };
}

test('OPS-DISPATCH-RELIEF-01 rechecks the exact crew, retains independent ownership, and replays one durable receipt', async (t) => {
  const f = await fixture(t);
  const review = await f.read(f.southVan.id);
  const candidate = review.candidates.find(
    (x: { driverId: string }) => x.driverId === f.candidate.id,
  );
  assert.deepEqual(
    [
      candidate.status,
      candidate.passed,
      candidate.total,
      review.currentVehicleOwner,
      review.proposedVehicleOwner,
    ],
    ['matched', 6, 6, f.north.name, f.south.name],
  );
  assert.equal((await f.read(f.unowned.id)).proposedVehicleOwner, null);
  const leave = (
    await f.owner.query(
      `INSERT INTO app.driver_requests(driver_id,kind,status,from_date,to_date,decided_by,decided_at,decision_note)
    VALUES ($1,'leave','approved',$2,$2,$3,now(),'Isolated schedule review') RETURNING id`,
      [f.candidate.id, f.date, f.adminId],
    )
  ).rows[0];
  let res = await f.put(f.tripId, f.southVan.id);
  assert.deepEqual([res.statusCode, res.json().error.code], [409, 'relief_unavailable']);
  assert.equal(await f.count(), 0);
  await f.owner.query('DELETE FROM app.driver_requests WHERE id=$1', [leave.id]);
  await f.owner.query(
    'UPDATE app.drivers SET available_from=NULL,available_until=NULL WHERE id=$1',
    [f.candidate.id],
  );
  res = await f.put(f.tripId, f.southVan.id);
  assert.deepEqual([res.statusCode, res.json().error.code], [409, 'relief_unconfirmed']);
  assert.equal(await f.count(), 0);
  await f.owner.query(
    "UPDATE app.drivers SET available_from=$2::date,available_until=$2::date+interval '1 day' WHERE id=$1",
    [f.candidate.id, f.date],
  );
  const busConflict = await f.put(f.tripId, f.busy.id);
  assert.deepEqual(
    [busConflict.statusCode, busConflict.json().error.code],
    [409, 'relief_unavailable'],
  );
  const mixed = await f.put(f.tripId, f.southVan.id, randomUUID(), undefined, {
    routePartner: { routeId: f.routeId, companyId: f.south.id, routeVersion: 1 },
  });
  assert.equal(mixed.statusCode, 400);
  const edit = await f.tag(f.tripId),
    key = randomUUID();
  assert.equal((await f.put(f.tripId, f.southVan.id, randomUUID(), '"stale"')).statusCode, 412);
  const ok = await f.put(f.tripId, f.southVan.id, key, edit);
  assert.equal(ok.statusCode, 200, ok.body);
  const replay = await f.put(f.tripId, f.southVan.id, key, edit);
  assert.equal(replay.statusCode, 200, replay.body);
  assert.deepEqual(replay.json(), ok.json());
  assert.equal(await f.count(), 1);
  const row = (
    await f.owner.query(
      `SELECT t.assigned_driver_id,t.vehicle_id,d.fleet_operator_id AS employer,
    v.owner_operator_id AS owner,r.fleet_operator_id AS route_partner
    FROM app.trips t JOIN app.drivers d ON d.id=t.assigned_driver_id JOIN app.vehicles v ON v.id=t.vehicle_id
    JOIN app.routes r ON r.id=$2 WHERE t.id=$1`,
      [f.tripId, f.routeId],
    )
  ).rows[0];
  assert.deepEqual(row, {
    assigned_driver_id: f.candidate.id,
    vehicle_id: f.southVan.id,
    employer: f.north.id,
    owner: f.south.id,
    route_partner: null,
  });
  const event = (
    await f.owner.query(
      "SELECT before_state,after_state FROM app.trip_events WHERE trip_id=$1 AND operation='assign'",
      [f.tripId],
    )
  ).rows[0];
  assert.equal(event.before_state.assignedDriverId, f.driver.id);
  assert.equal(event.after_state.assignedDriverId, f.candidate.id);
});

test('OPS-DISPATCH-RELIEF-02 competing overlapping departures get one relief assignment, adjacent windows allow both', async (t) => {
  const f = await fixture(t);
  const replies = await Promise.all([
    f.put(f.tripId, f.southVan.id),
    f.put(f.otherTrip, f.unowned.id),
  ]);
  assert.deepEqual(replies.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(replies.find((r) => r.statusCode === 409)!.json().error.code, 'relief_unavailable');
  assert.equal(await f.count(), 1);
  await f.owner.query(
    "UPDATE app.trips SET scheduled_at=(SELECT scheduled_at FROM app.trips WHERE id=$2)+interval '60 minutes' WHERE id=$1",
    [f.otherTrip, f.tripId],
  );
  const i = replies[0]!.statusCode === 409 ? 0 : 1;
  const ok = await f.put(i === 0 ? f.tripId : f.otherTrip, i === 0 ? f.southVan.id : f.unowned.id);
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(await f.count(), 2);
});
