import type { TestContext } from 'node:test';
import { setup } from './financial-fixture.js';
import { createTransportApp } from '../../src/http/app.js';
import { Pricing } from '../../src/payments/pricing.js';
import { MembershipService } from '../../src/membership/service.js';

export async function routePartnerFixture(t: TestContext) {
  const f = await setup(t);
  const actor = { userId: f.adminId, sessionId: f.adminId };
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [actor.userId]);
  const [north, south, empty] = (
    await f.owner.query(
      "INSERT INTO app.fleet_operators(name) VALUES ('Northern Review Fleet'),('Southern Review Fleet'),('Coastal Review Fleet') RETURNING id,name",
    )
  ).rows;
  const [northVan, southVan, busy, unowned] = (
    await f.owner.query(
      "INSERT INTO app.vehicles(plate,label,capacity,owner_operator_id) VALUES ('TEST-N16','Shuttle',16,$1),('TEST-S20','Minibus',20,$2),('TEST-S24','Coach',24,$2),('TEST-U18','Unknown owner',18,NULL) RETURNING id,plate",
      [north.id, south.id],
    )
  ).rows;
  const driver = (
    await f.owner.query(
      "INSERT INTO app.drivers(name,fleet_operator_id) VALUES ('Test captain',$1) RETURNING id",
      [north.id],
    )
  ).rows[0];
  const routeId = f.input.routeId;
  await f.owner.query("UPDATE app.routes SET name='Northern Review Corridor' WHERE id=$1", [
    routeId,
  ]);
  const schedule = (
    await f.owner.query(
      `WITH departure AS (
    INSERT INTO app.service_departures(pattern_id) SELECT pattern_id FROM app.service_schedules WHERE id=$1 RETURNING id,pattern_id)
    INSERT INTO app.service_schedules(departure_id,pattern_id,pattern_version_id,service_window,local_departure,weekdays,effective_from,planned_duration_minutes)
    SELECT d.id,d.pattern_id,s.pattern_version_id,s.service_window,time '07:30',s.weekdays,s.effective_from,60 FROM departure d JOIN app.service_schedules s ON s.id=$1 RETURNING id`,
      [f.input.legs[0]!.scheduleId],
    )
  ).rows[0].id as string;
  const trips = await f.owner.query(
    `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,assigned_driver_id,vehicle_id,run_number)
    SELECT s.id,s.pattern_version_id,s.departure_id,current_date+3,(current_date+3)+time '07:30'+(i-1)*interval '35 minutes',
       CASE WHEN i=1 THEN $2::uuid END,CASE WHEN i=2 THEN $3::uuid END,i FROM app.service_schedules s CROSS JOIN generate_series(1,2) AS i WHERE s.id=$1 RETURNING id,run_number`,
    [schedule, driver.id, busy.id],
  );
  const tripId = trips.rows.find((r) => r.run_number === 1)!.id as string;
  const otherTrip = trips.rows.find((r) => r.run_number === 2)!.id as string;
  const options = {
    pool: f.runtime,
    cursorSecret: Buffer.alloc(32, 57),
    authorizeSession: f.dependencies.authorizeSession,
  };
  const booking = new MembershipService(options);
  const app = await createTransportApp({
    ...options,
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
    verifyAccess: async (h) => (h === 'Bearer review-admin' ? actor : null),
    pricing: new Pricing(options),
    membership: booking,
    coordinateReservations: booking.coordinateReservations,
  });
  t.after(() => app.close());
  return {
    ...f,
    app,
    admin: actor,
    north,
    south,
    empty,
    northVan,
    southVan,
    busy,
    unowned,
    routeId,
    tripId,
    otherTrip,
    driver,
    schedule,
  };
}
