import type { Pool, QueryResultRow } from 'pg';
import { ETA_AGE_LIMIT_SECONDS, stopEtas } from '../transport/trips.js';

/**
 * How far ahead a rider hears that their bus is coming. Long enough to walk to
 * the stop, short enough that leaving on the alert is right.
 */
export const BUS_NEAR_SECONDS = 600;
/** Still standing at a stop it has reached, rather than driving away from it. */
const AT_STOP_METRES = 200;
/**
 * Coming up to the first stop, which has no estimate because no published road
 * leads to it. A straight line, so well under ten minutes of driving.
 */
const FIRST_STOP_METRES = 1500;

const within = (metres: number) => `ST_DWithin(l.location::geography,
    ST_SetSRID(ST_MakePoint(s.longitude,s.latitude),4326)::geography,${metres})`;

/**
 * Booked riders not yet aboard whose bus is running, recently seen and has not
 * left their pickup behind. Coverage follows the same rules as watching the bus
 * live, since the alert says as much. Used to queue alerts and again before
 * each attempt, when the rider may have boarded or the bus moved on.
 */
export const awaitingBus = `
  FROM app.reservations r
  JOIN app.trips t ON t.id=r.trip_id AND t.status='active'
  JOIN app.trip_live_positions l ON l.trip_id=t.id
    AND l.effective_captured_at>clock_timestamp()-interval '${ETA_AGE_LIMIT_SECONDS} seconds'
  JOIN app.route_pattern_stops s
    ON s.id=r.pickup_occurrence_id AND s.pattern_version_id=t.pattern_version_id
  LEFT JOIN app.route_pattern_stops reached ON reached.id=t.current_stop_occurrence_id
  JOIN app.billing_periods b ON b.id=r.period_id AND b.state<>'reversed'
    AND b.starts_at<=t.scheduled_at AND t.scheduled_at<b.effective_ends_at
  JOIN app.users u ON u.id=r.user_id AND u.role='commuter' AND u.deleted_at IS NULL
  JOIN app.push_devices d ON d.user_id=r.user_id AND d.revoked_at IS NULL
    AND d.token_ciphertext IS NOT NULL
  WHERE r.status='reserved'
    AND (reached.id IS NULL OR s.ordinal>reached.ordinal OR (s.id=reached.id AND ${within(AT_STOP_METRES)}))
    AND NOT app.personal_pause_blocks(b.id,app.personal_pause_now())
    AND NOT EXISTS (SELECT 1 FROM app.membership_pauses p WHERE p.period_id=b.id AND p.ended_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM app.payment_access_blocks p WHERE p.period_id=b.id AND p.released_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM app.account_restrictions p WHERE p.user_id=r.user_id AND p.released_at IS NULL)`;

const unalerted = `
    AND NOT EXISTS (SELECT 1 FROM app.push_deliveries p
      WHERE p.bus_near_reservation_id=r.id AND p.device_id=d.id)`;

/**
 * Queue one alert per booked ride and device when the bus is close. A later
 * pass finds the ride already alerted, so a bus held in traffic says it once.
 */
export async function queueBusNear(pool: Pool, limit: number) {
  // Every running trip with someone waiting is looked at. Stopping after the
  // first few would pick the same ones each pass while their buses are still
  // far off, and never reach a later trip whose bus is close.
  const trips = (
    await pool.query(
      `SELECT t.id,t.pattern_version_id,t.current_stop_occurrence_id,sc.service_window,
         ST_Y(l.location) AS latitude,ST_X(l.location) AS longitude,
         CASE WHEN reached.id IS NULL OR reached.ordinal=(SELECT min(f.ordinal)
             FROM app.route_pattern_stops f WHERE f.pattern_version_id=t.pattern_version_id)
           THEN greatest(extract(epoch FROM t.scheduled_at-clock_timestamp()),0) ELSE 0 END AS hold
       FROM app.trips t JOIN app.service_schedules sc ON sc.id=t.schedule_id
       JOIN app.trip_live_positions l ON l.trip_id=t.id
       LEFT JOIN app.route_pattern_stops reached ON reached.id=t.current_stop_occurrence_id
       WHERE t.id IN (SELECT t.id ${awaitingBus} ${unalerted})
       ORDER BY t.scheduled_at,t.id`,
    )
  ).rows;
  let failed: { error: unknown } | undefined;
  for (const trip of trips) {
    // One trip that cannot be estimated must not silence the ones after it.
    await queueTrip(pool, trip, limit).catch((error: unknown) => {
      failed ??= { error };
    });
  }
  if (failed) throw failed.error;
}

async function queueTrip(pool: Pool, trip: QueryResultRow, limit: number) {
  // An early bus waits at the first stop until the departure time, and every
  // stop after it waits just as long.
  const hold = Number(trip.hold);
  if (hold > BUS_NEAR_SECONDS) return;
  // Before the first arrival the bus may still be driving to the route, and
  // an estimate would place it wherever the line happens to pass closest.
  const near = trip.current_stop_occurrence_id
    ? (await stopEtas(pool, trip, trip))
        .filter((eta) => hold + eta.durationSeconds <= BUS_NEAR_SECONDS)
        .map((eta) => eta.stopOccurrenceId)
    : [];
  // Estimates start from the next stop ahead. The stop the bus is standing at
  // and the first one of the run are judged by distance instead.
  await pool.query(
    `INSERT INTO app.push_deliveries(bus_near_reservation_id,device_id,user_id)
       SELECT r.id,d.id,r.user_id ${awaitingBus} ${unalerted}
         AND t.id=$1 AND (s.id=ANY($2::uuid[]) OR s.id=reached.id
           OR (reached.id IS NULL AND ${within(FIRST_STOP_METRES)}
             AND s.ordinal=(SELECT min(f.ordinal) FROM app.route_pattern_stops f
               WHERE f.pattern_version_id=t.pattern_version_id)))
       ORDER BY r.id,d.id LIMIT $3 ON CONFLICT DO NOTHING`,
    [trip.id, near, limit],
  );
}
