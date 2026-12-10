import { extraConflictPair } from './helpers/dispatch-conflict-fixture.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reliefAssignmentFixture } from './helpers/relief-assignment-fixture.js';

test('OPS-DISPATCH-CONFLICT-01 checks recorded driver and vehicle intervals across pages and service dates', async (t) => {
  const f = await reliefAssignmentFixture(t);
  const headers = {
    authorization: 'Bearer ' + f.staffToken,
    'x-trotxi-client': 'ops',
    'x-trotxi-build': '1',
  };
  async function board(from = f.date, limit = 200, cursor?: string) {
    const query = new URLSearchParams({ fromDate: from, toDate: from, limit: String(limit) });
    if (cursor) query.set('cursor', cursor);
    const result = await f.app.inject({ method: 'GET', url: '/v1/ops/trips?' + query, headers });
    assert.equal(result.statusCode, 200, result.body);
    return result.json() as {
      data: { id: string; scheduleConflict: { driver: boolean | null; vehicle: boolean | null } }[];
      page: { nextCursor: string | null };
    };
  }
  const before = await board();
  const pair = (rows: typeof before.data) =>
    [f.tripId, f.otherTrip].map((id) => rows.find((row) => row.id === id)?.scheduleConflict);
  const same = (driver: boolean | null, vehicle: boolean | null) => [
    { driver, vehicle },
    { driver, vehicle },
  ];
  assert.deepEqual(pair(before.data), same(false, false));
  await f.owner.query('UPDATE app.trips SET assigned_driver_id=$1 WHERE id=$2', [
    f.driver.id,
    f.otherTrip,
  ]);
  assert.deepEqual(pair((await board()).data), same(true, false));
  await f.owner.query('UPDATE app.trips SET vehicle_id=$1 WHERE id=$2', [
    f.northVan.id,
    f.otherTrip,
  ]);
  assert.deepEqual(pair((await board()).data), same(true, true));
  let cursor: string | undefined;
  const separated = new Map<string, number>();
  for (let index = 0; index < 25; index++) {
    const one = await board(f.date, 1, cursor);
    for (const row of one.data)
      if (row.id === f.tripId || row.id === f.otherTrip) {
        assert.deepEqual(row.scheduleConflict, { driver: true, vehicle: true });
        separated.set(row.id, index);
      }
    if (!one.page.nextCursor) break;
    cursor = one.page.nextCursor;
  }
  assert.equal(separated.size, 2);
  assert.notEqual(separated.get(f.tripId), separated.get(f.otherTrip));
  await f.owner.query(
    "UPDATE app.trips SET scheduled_at=(SELECT scheduled_at FROM app.trips WHERE id=$1)+interval '60 minutes' WHERE id=$2",
    [f.tripId, f.otherTrip],
  );
  assert.deepEqual(pair((await board()).data), same(false, false));
  const unknown = await extraConflictPair(f, 4, '07:30', null);
  const flags = (rows: typeof before.data, ids: string[]) =>
    ids.map((id) => rows.find((r) => r.id === id)?.scheduleConflict);
  const unknownIds = [unknown.first, unknown.second];
  assert.deepEqual(flags((await board(unknown.day)).data, unknownIds), same(null, null));
  await f.owner.query(
    'UPDATE app.trips SET scheduled_at=(SELECT scheduled_at FROM app.trips WHERE id=$1) WHERE id=$2',
    [unknown.first, unknown.second],
  );
  assert.deepEqual(flags((await board(unknown.day)).data, unknownIds), same(true, true));
  await f.owner.query("UPDATE app.trips SET status='cancelled' WHERE id=$1", [unknown.second]);
  assert.deepEqual(flags((await board(unknown.day)).data, unknownIds), same(false, false));
  const midnight = await extraConflictPair(f, 7, '23:40', 60);
  const firstDay = (await board(midnight.day)).data,
    secondDay = (await board(midnight.nextDay)).data;
  assert.ok(
    !firstDay.some((r) => r.id === midnight.second) &&
      !secondDay.some((r) => r.id === midnight.first),
  );
  assert.deepEqual(
    flags([...firstDay, ...secondDay], [midnight.first, midnight.second]),
    same(true, true),
  );
  await f.owner.query("UPDATE app.trips SET status='active',started_at=scheduled_at WHERE id=$1", [
    midnight.first,
  ]);
  const captured = await f.owner.query(
    "SELECT planned_terminal_arrival_at=scheduled_at+interval '60 minutes' AS recorded FROM app.trips WHERE id=$1",
    [midnight.first],
  );
  assert.equal(captured.rows[0].recorded, true);
  assert.deepEqual(flags((await board(midnight.day)).data, [midnight.first]), [
    { driver: true, vehicle: true },
  ]);
});
