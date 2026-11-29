import type { PoolClient } from 'pg';
import type { Outcome } from './service.js';
import { fail } from './errors.js';

const checkKeys = [
  'driverCredentials',
  'confirmedWindow',
  'leaveClear',
  'driverSchedule',
  'vehicleSeats',
  'vehicleSchedule',
] as const;

export async function reliefCandidates(
  client: PoolClient,
  tripId: string,
  vehicleId: string | null,
): Promise<Outcome> {
  // A single statement gives every candidate the same trip, bookings and roster snapshot.
  const result = await client.query(
    `
    WITH target AS (
      SELECT t.*,t.scheduled_at + make_interval(mins=>s.planned_duration_minutes) AS finish,
        coalesce($2::uuid,t.vehicle_id) AS proposed_vehicle,
        (SELECT count(*) FROM app.reservations r WHERE r.trip_id=t.id AND r.status IN ('reserved','boarded')) AS allocated
      FROM app.trips t JOIN app.service_schedules s ON s.id=t.schedule_id WHERE t.id=$1
    ), other_runs AS (
      SELECT o.assigned_driver_id,o.vehicle_id,
        CASE WHEN o.scheduled_at=t.scheduled_at THEN true
          WHEN o.status='active' AND o.started_at<=t.scheduled_at AND t.scheduled_at<=now() THEN true
          WHEN t.finish IS NOT NULL AND o.scheduled_at>=t.finish THEN false
          WHEN o.status='scheduled' AND s.planned_duration_minutes IS NOT NULL
            AND o.scheduled_at+make_interval(mins=>s.planned_duration_minutes)<=t.scheduled_at THEN false
          WHEN o.status='scheduled' AND s.planned_duration_minutes IS NOT NULL AND t.finish IS NOT NULL THEN true
          ELSE NULL END AS overlaps
      FROM target t JOIN app.trips o ON o.id<>t.id AND o.status IN ('scheduled','active')
        AND (o.status='active' OR o.scheduled_at BETWEEN t.scheduled_at-interval '1 day' AND t.scheduled_at+interval '1 day')
      JOIN app.service_schedules s ON s.id=o.schedule_id
    )
    SELECT t.status,t.proposed_vehicle,v.plate,driver.id,driver.name,
      CASE WHEN driver.id IS NULL THEN NULL ELSE driver.user_id IS NOT NULL AND driver.license_number IS NOT NULL AND
        coalesce(c.status='active' AND (c.locked_until IS NULL OR c.locked_until<=now()) AND
          (NOT c.must_change_pin OR c.temporary_pin_expires_at IS NULL OR c.temporary_pin_expires_at>now()),false) END AS "driverCredentials",
      CASE WHEN driver.available_from IS NULL THEN NULL
        WHEN t.scheduled_at<driver.available_from OR t.scheduled_at>=driver.available_until THEN false
        WHEN t.finish IS NULL THEN NULL ELSE t.finish<=driver.available_until END AS "confirmedWindow",
      CASE WHEN EXISTS(SELECT 1 FROM app.driver_requests r WHERE r.driver_id=driver.id AND r.kind='leave'
        AND r.status='approved' AND r.from_date <= (coalesce(t.finish-interval '1 microsecond',t.scheduled_at) AT TIME ZONE 'Africa/Accra')::date
        AND r.to_date >= (t.scheduled_at AT TIME ZONE 'Africa/Accra')::date) THEN false
        WHEN t.finish IS NULL THEN NULL ELSE true END AS "leaveClear",
      CASE WHEN EXISTS(SELECT 1 FROM other_runs o WHERE o.assigned_driver_id=driver.id AND o.overlaps) THEN false
        WHEN t.finish IS NULL OR EXISTS(SELECT 1 FROM other_runs o WHERE o.assigned_driver_id=driver.id AND o.overlaps IS NULL) THEN NULL ELSE true END AS "driverSchedule",
      CASE WHEN t.proposed_vehicle IS NULL THEN NULL ELSE v.id IS NOT NULL AND v.archived_at IS NULL AND v.capacity>=t.allocated END AS "vehicleSeats",
      CASE WHEN v.id IS NULL THEN NULL
        WHEN EXISTS(SELECT 1 FROM other_runs o WHERE o.vehicle_id=v.id AND o.overlaps) THEN false
        WHEN t.finish IS NULL OR EXISTS(SELECT 1 FROM other_runs o WHERE o.vehicle_id=v.id AND o.overlaps IS NULL) THEN NULL ELSE true END AS "vehicleSchedule"
    FROM target t LEFT JOIN app.vehicles v ON v.id=t.proposed_vehicle
    LEFT JOIN app.drivers driver ON driver.archived_at IS NULL AND driver.id IS DISTINCT FROM t.assigned_driver_id
    LEFT JOIN app.driver_credentials c ON c.driver_id=driver.id ORDER BY driver.name,driver.id`,
    [tripId, vehicleId],
  );
  const trip = result.rows[0];
  if (!trip) fail(404, 'not_found', 'Trip not found.');
  if (trip.status !== 'scheduled')
    fail(409, 'trip_already_operated', 'Relief matching is available before departure.');
  if (vehicleId && !trip.plate) fail(404, 'vehicle_not_found', 'Vehicle not found.');
  const candidates = result.rows
    .filter((row) => row.id)
    .map((row) => {
      const checks = checkKeys.map((key) => ({
        key,
        state: row[key] == null ? 'unknown' : row[key] ? 'met' : 'failed',
      }));
      const passed = checks.filter((c) => c.state === 'met').length;
      const blocked = checks.some((c) => c.state === 'failed');
      return {
        driverId: row.id as string,
        name: row.name as string,
        passed,
        total: checks.length,
        percent: Math.round((passed * 100) / checks.length),
        status: blocked
          ? 'unavailable'
          : passed === checks.length
            ? 'matched'
            : 'needs_confirmation',
        checks,
      };
    })
    .sort(
      (a, b) =>
        Number(a.status === 'unavailable') - Number(b.status === 'unavailable') ||
        b.passed - a.passed ||
        a.name.localeCompare(b.name) ||
        a.driverId.localeCompare(b.driverId),
    );
  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: {
      data: {
        tripId,
        vehicleId: trip.proposed_vehicle,
        checkedAt: new Date().toISOString(),
        total: candidates.length,
        candidates: candidates.slice(0, 50),
      },
    },
  };
}
