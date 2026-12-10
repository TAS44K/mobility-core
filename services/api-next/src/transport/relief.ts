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

async function evaluateRelief(
  client: PoolClient,
  tripId: string,
  vehicleId: string | null,
  selectedDriver: string | null,
) {
  // A single statement gives every candidate the same trip, bookings and roster snapshot.
  const result = await client.query(
    `
    WITH target AS (
      SELECT t.*,t.scheduled_at + make_interval(mins=>s.planned_duration_minutes) AS finish,
        coalesce($2::uuid,t.vehicle_id) AS proposed_vehicle,
        (SELECT count(*) FROM app.reservations r WHERE r.trip_id=t.id AND r.status IN ('reserved','boarded','no_show')) AS allocated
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
      current_owner.name AS current_owner,proposed_owner.name AS proposed_owner,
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
    LEFT JOIN app.vehicles previous ON previous.id=t.vehicle_id
    LEFT JOIN app.fleet_operators current_owner ON current_owner.id=previous.owner_operator_id
    LEFT JOIN app.fleet_operators proposed_owner ON proposed_owner.id=v.owner_operator_id
    LEFT JOIN app.drivers driver ON driver.archived_at IS NULL AND driver.id IS DISTINCT FROM t.assigned_driver_id
      AND ($3::uuid IS NULL OR driver.id=$3)
    LEFT JOIN app.driver_credentials c ON c.driver_id=driver.id ORDER BY driver.name,driver.id`,
    [tripId, vehicleId, selectedDriver],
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
    tripId,
    vehicleId: trip.proposed_vehicle as string | null,
    currentVehicleOwner: trip.current_owner as string | null,
    proposedVehicleOwner: trip.proposed_owner as string | null,
    checkedAt: new Date().toISOString(),
    total: candidates.length,
    candidates: candidates.slice(0, 50),
  };
}

export async function reliefCandidates(
  client: PoolClient,
  tripId: string,
  vehicleId: string | null,
): Promise<Outcome> {
  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: { data: await evaluateRelief(client, tripId, vehicleId, null) },
  };
}

export async function requireReliefMatch(
  client: PoolClient,
  tripId: string,
  driverId: string,
  vehicleId: string,
) {
  // The trip is already locked. Serialize competing relief confirmations on the same
  // crew before taking a fresh read-committed snapshot of the six roster checks.
  await client.query('SELECT id FROM app.drivers WHERE id=$1 FOR UPDATE', [driverId]);
  await client.query('SELECT id FROM app.vehicles WHERE id=$1 FOR UPDATE', [vehicleId]);
  await client.query('SELECT driver_id FROM app.driver_credentials WHERE driver_id=$1 FOR SHARE', [
    driverId,
  ]);
  await client.query(
    "SELECT id FROM app.driver_requests WHERE driver_id=$1 AND kind='leave' AND status IN ('approved','pending') ORDER BY id FOR SHARE",
    [driverId],
  );
  const result = await evaluateRelief(client, tripId, vehicleId, driverId);
  const match = result.candidates[0];
  if (!match || match.status === 'unavailable')
    fail(
      409,
      'relief_unavailable',
      'This crew is no longer available. Review the latest assignment checks.',
    );
  if (match.status !== 'matched')
    fail(
      409,
      'relief_unconfirmed',
      'Some assignment checks are unconfirmed. Review the latest availability.',
    );
}
