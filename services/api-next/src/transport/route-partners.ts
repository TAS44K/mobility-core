import type { PoolClient } from 'pg';
import { fail } from './errors.js';
import type { Actor, Body, TripRow } from './service.js';

// The same materialized, future service is shown in the picker and rechecked at confirmation.
const nextService = `SELECT t.id,t.assigned_driver_id,t.vehicle_id,t.version,t.scheduled_at,
  t.scheduled_at + make_interval(mins=>s.planned_duration_minutes) AS finish,v.plate
  FROM app.trips t JOIN app.route_pattern_versions pv ON pv.id=t.pattern_version_id
  JOIN app.route_patterns p ON p.id=pv.pattern_id JOIN app.service_schedules s ON s.id=t.schedule_id
  LEFT JOIN app.vehicles v ON v.id=t.vehicle_id
  WHERE p.route_id=r.id AND r.archived_at IS NULL AND pv.state='published'
    AND t.status='scheduled' AND t.scheduled_at>now()
  ORDER BY t.scheduled_at,t.id LIMIT 1`;

export async function partnerWindow(c: PoolClient, routeId: string) {
  const row = (
    await c.query(
      `SELECT r.id,r.version,r.fleet_operator_id,f.name AS company,t.id AS trip,t.assigned_driver_id,
      t.vehicle_id,t.version AS trip_version,t.scheduled_at,t.finish,t.plate
      FROM app.routes r LEFT JOIN app.fleet_operators f ON f.id=r.fleet_operator_id
      LEFT JOIN LATERAL (${nextService}) t ON true WHERE r.id=$1`,
      [routeId],
    )
  ).rows[0];
  if (!row) fail(404, 'not_found', 'Route not found.');
  return {
    routeId: row.id as string,
    routeVersion: row.version as number,
    companyId: row.fleet_operator_id as string | null,
    companyName: row.company as string | null,
    trip: row.trip
      ? {
          id: row.trip as string,
          driverId: row.assigned_driver_id as string | null,
          vehicleId: row.vehicle_id as string | null,
          plate: row.plate as string | null,
          startsAt: row.scheduled_at.toISOString() as string,
          endsAt: row.finish?.toISOString() ?? null,
          editToken: `"trip:${row.trip}:${row.trip_version}"`,
        }
      : null,
  };
}

// A confirmed collision wins over an unknown end time. Adjacent services do not overlap.
const vehicleOptions = `WITH target AS (
  SELECT t.id,t.scheduled_at,t.status,t.scheduled_at + make_interval(mins=>s.planned_duration_minutes) AS finish,
    (SELECT count(*) FROM app.reservations b WHERE b.trip_id=t.id AND b.status IN ('reserved','boarded','no_show')) AS demand
    FROM app.trips t JOIN app.service_schedules s ON s.id=t.schedule_id WHERE t.id=$1
)
SELECT v.id,v.plate,v.label,v.capacity,c.id AS company_id,c.name AS company_name,
 to_char(v.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,
 CASE WHEN t.status<>'scheduled' OR t.scheduled_at<=now() THEN 'closed'
      WHEN v.capacity<t.demand THEN 'capacity'
      WHEN conflicts.overlaps THEN 'conflict'
      WHEN t.finish IS NULL OR conflicts.unknown THEN 'unknown'
      ELSE 'ready' END AS readiness
 FROM target t CROSS JOIN app.vehicles v JOIN app.fleet_operators c ON c.id=v.owner_operator_id
 LEFT JOIN LATERAL (
   SELECT bool_or(x.overlap) AS overlaps,bool_or(x.overlap IS NULL) AS unknown FROM (
     SELECT CASE
       WHEN o.scheduled_at=t.scheduled_at THEN true
       WHEN t.finish IS NOT NULL AND coalesce(o.started_at,o.scheduled_at)>=t.finish THEN false
       WHEN o.status='scheduled' AND os.planned_duration_minutes IS NOT NULL AND
         o.scheduled_at+make_interval(mins=>os.planned_duration_minutes)<=t.scheduled_at THEN false
       WHEN o.status='scheduled' AND os.planned_duration_minutes IS NOT NULL AND t.finish IS NOT NULL THEN true
       ELSE NULL END AS overlap
       FROM app.trips o JOIN app.service_schedules os ON os.id=o.schedule_id
       WHERE o.vehicle_id=v.id AND o.id<>t.id AND o.status IN ('scheduled','active')
   ) x
 ) conflicts ON true
 WHERE v.archived_at IS NULL`;

export async function partnerVehicles(
  c: PoolClient,
  tripId: string,
  limit: number,
  cursor: { time: string; id: string } | null,
) {
  if (!(await c.query('SELECT 1 FROM app.trips WHERE id=$1', [tripId])).rowCount)
    fail(404, 'not_found', 'Trip not found.');
  return (
    await c.query(
      vehicleOptions +
        `
    AND ($2::timestamptz IS NULL OR (v.created_at,v.id)<($2::timestamptz,$3::uuid))
    ORDER BY v.created_at DESC,v.id DESC LIMIT $4`,
      [tripId, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
    )
  ).rows;
}

export async function assignRoutePartner(
  c: PoolClient,
  actor: Actor,
  commandId: string,
  trip: TripRow,
  input: Body,
) {
  const partner = input.routePartner as Body;
  const routeId = String(partner.routeId);
  const route = (
    await c.query('SELECT version,fleet_operator_id FROM app.routes WHERE id=$1 FOR UPDATE', [
      routeId,
    ])
  ).rows[0];
  if (!route) fail(404, 'not_found', 'Route not found.');
  if (route.version !== partner.routeVersion)
    fail(412, 'precondition_failed', 'Route changed. Reload the available partners.');
  const service = await partnerWindow(c, routeId);
  if (service.trip?.id !== trip.id || input.driverId !== trip.assigned_driver_id)
    fail(
      409,
      'partner_service_changed',
      'The next departure or driver changed. Reload the available partners.',
    );
  if (!input.vehicleId) fail(409, 'partner_vehicle_required', 'Choose an operator-owned vehicle.');
  await c.query('SELECT id FROM app.vehicles WHERE id=$1 FOR UPDATE', [input.vehicleId]);
  const choice = (
    await c.query(vehicleOptions + ' AND v.id=$2 AND c.id=$3', [
      trip.id,
      input.vehicleId,
      partner.companyId,
    ])
  ).rows[0];
  if (!choice || choice.readiness !== 'ready')
    fail(
      409,
      'partner_vehicle_unavailable',
      'Ownership, seats or the service window could not be confirmed. Reload the available partners.',
    );
  if (route.fleet_operator_id !== partner.companyId)
    await c.query('UPDATE app.routes SET fleet_operator_id=$2 WHERE id=$1', [
      routeId,
      partner.companyId,
    ]);
  await c.query(
    `INSERT INTO app.route_partner_assignment_events
    (route_id,trip_id,previous_operator_id,operator_id,vehicle_id,actor_user_id,command_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [
      routeId,
      trip.id,
      route.fleet_operator_id,
      partner.companyId,
      input.vehicleId,
      actor.userId,
      commandId,
    ],
  );
}
