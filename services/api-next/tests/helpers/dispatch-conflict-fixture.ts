import type { reliefAssignmentFixture } from './relief-assignment-fixture.js';

export async function extraConflictPair(
  f: Awaited<ReturnType<typeof reliefAssignmentFixture>>,
  dayOffset: number,
  localDeparture: string,
  minutes: number | null,
) {
  // Immutable schedule revisions require a new service to exercise a missing duration.
  const schedule = await f.owner.query(
    `WITH departure AS (
        INSERT INTO app.service_departures(pattern_id)
        SELECT pattern_id FROM app.service_schedules WHERE id=$1 RETURNING id,pattern_id
     )
     INSERT INTO app.service_schedules(departure_id,pattern_id,pattern_version_id,service_window,local_departure,weekdays,effective_from,planned_duration_minutes)
     SELECT d.id,d.pattern_id,s.pattern_version_id,s.service_window,$2::time,s.weekdays,s.effective_from,$3
     FROM departure d JOIN app.service_schedules s ON s.id=$1 RETURNING id`,
    [f.schedule, localDeparture, minutes],
  );
  const pair = await f.owner.query(
    `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,assigned_driver_id,vehicle_id,run_number)
     SELECT s.id,s.pattern_version_id,s.departure_id,local_start::date,local_start AT TIME ZONE 'Africa/Accra',$5,$6,run
     FROM app.service_schedules s CROSS JOIN generate_series(1,2) AS run
     CROSS JOIN LATERAL (SELECT ($2::date+$3::integer)+$4::time+(run-1)*interval '35 minutes' AS local_start) AS timing
     WHERE s.id=$1 RETURNING id,run_number,service_date::text AS date`,
    [schedule.rows[0].id, f.date, dayOffset, localDeparture, f.driver.id, f.northVan.id],
  );
  const first = pair.rows.find((r) => r.run_number === 1),
    second = pair.rows.find((r) => r.run_number === 2);
  return {
    first: first.id as string,
    second: second.id as string,
    day: first.date as string,
    nextDay: second.date as string,
  };
}
