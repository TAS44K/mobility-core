import { awaitingBus, BUS_NEAR_SECONDS, queueBusNear } from './bus-near.js';
import { offerSource, openOffer } from './offer-alert.js';
import { materializeSharingPush } from './sharing.js';
import { createDecipheriv } from 'node:crypto';
import type { Pool } from 'pg';
import { PushExpiredError, PushSendError } from './fcm.js';
import type { PushSender } from './fcm.js';

// Bound both provider traffic and checked-out database connections per drain.
const SEND_CONCURRENCY = 4;

const availableOffer = `${offerSource}
  JOIN app.push_devices d ON d.user_id=n.user_id AND d.revoked_at IS NULL
    AND d.token_ciphertext IS NOT NULL AND d.created_at<=n.created_at
  ${openOffer}`;

// The inbox records every trip edit, including driver and vehicle swaps. Only a
// moved or cancelled departure changes what a rider must do, so only those
// alert a phone. The newest such edit wins: an earlier one still queued is out
// of date. Saving the same time again is not such an edit and must not silence it. Apply the same test on retries, when the rider may have declined.
const departureChange = `
  FROM app.rider_notifications n
  JOIN app.trip_events e ON e.id=n.source_id
  JOIN app.trips t ON t.id=e.trip_id
  JOIN app.reservations r ON r.id=n.target_id AND r.user_id=n.user_id AND r.trip_id=t.id
  JOIN app.users u ON u.id=n.user_id AND u.role='commuter' AND u.deleted_at IS NULL
  JOIN app.push_devices d ON d.user_id=n.user_id AND d.revoked_at IS NULL
    AND d.token_ciphertext IS NOT NULL AND d.created_at<=n.created_at
  WHERE n.kind IN ('trip_changed','trip_cancelled') AND n.target_type='reservation'
    AND n.read_at IS NULL AND n.created_at>clock_timestamp()-interval '24 hours'
    AND ((e.operation='reschedule' AND t.status='scheduled' AND t.scheduled_at>clock_timestamp()
        AND e.before_state->>'scheduledAt' IS DISTINCT FROM e.after_state->>'scheduledAt'
        AND r.status IN ('pending','reserved'))
      OR (e.operation='cancel' AND t.status='cancelled'
        AND r.status IN ('pending','operator_cancelled')))
    AND NOT EXISTS (SELECT 1 FROM app.trip_events later WHERE later.trip_id=e.trip_id
      AND (later.operation='cancel' OR (later.operation='reschedule'
        AND later.before_state->>'scheduledAt' IS DISTINCT FROM later.after_state->>'scheduledAt'))
      AND (later.created_at,later.id)>(e.created_at,e.id))`;

/** Durable prompt fanout, bounded retries. Provider acceptance is not delivery. */
export class PushNotifications {
  constructor(private options: { pool: Pool; deviceKey: Buffer; sender: PushSender }) {}
  async drain(limit = 100) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('invalid_push_limit');
    const { pool } = this.options;
    await materializeSharingPush(pool, limit);
    // Both the removed and newly assigned driver need to refresh their roster.
    // Events are committed with commands, so rollback/replay creates no alert.
    await pool.query(
      `INSERT INTO app.push_deliveries(trip_event_id,device_id,user_id)
       SELECT e.id,d.id,u.id FROM app.trip_events e
       JOIN app.drivers dr ON dr.id::text IN (e.before_state->>'assignedDriverId',e.after_state->>'assignedDriverId')
       JOIN app.users u ON u.id=dr.user_id AND u.role='driver' AND u.deleted_at IS NULL
       JOIN app.push_devices d ON d.user_id=u.id AND d.revoked_at IS NULL AND d.created_at<=e.created_at
       WHERE e.operation IN ('assign','reschedule','cancel') AND dr.archived_at IS NULL
         AND e.created_at>clock_timestamp()-interval '24 hours'
         AND e.before_state IS DISTINCT FROM e.after_state
         AND NOT EXISTS(SELECT 1 FROM app.push_deliveries n WHERE n.trip_event_id=e.id AND n.device_id=d.id AND n.user_id=u.id)
       ORDER BY e.created_at,e.id,d.id LIMIT $1 ON CONFLICT DO NOTHING`,
      [limit],
    );
    await pool.query(
      `INSERT INTO app.push_deliveries(reservation_id,device_id,user_id)
      SELECT r.id,d.id,r.user_id FROM app.reservation_prompts p JOIN app.reservations r ON r.id=p.reservation_id
      JOIN app.trips t ON t.id=r.trip_id JOIN app.push_devices d ON d.user_id=r.user_id AND d.revoked_at IS NULL
      JOIN app.users u ON u.id=r.user_id AND u.deleted_at IS NULL
      WHERE r.status='pending' AND NOT r.journey_confirmed AND t.status='scheduled' AND t.scheduled_at>clock_timestamp()
        AND NOT EXISTS(SELECT 1 FROM app.push_deliveries n WHERE n.reservation_id=r.id AND n.device_id=d.id)
      ORDER BY p.created_at,r.id,d.id LIMIT $1 ON CONFLICT DO NOTHING`,
      [limit],
    );
    await pool.query(
      `INSERT INTO app.push_deliveries(rider_notification_id,device_id,user_id)
       SELECT n.id,d.id,n.user_id FROM app.rider_notifications n
       JOIN app.users u ON u.id=n.user_id AND u.role='commuter' AND u.deleted_at IS NULL
       JOIN app.push_devices d ON d.user_id=n.user_id AND d.revoked_at IS NULL AND d.token_ciphertext IS NOT NULL
       WHERE n.kind IN ('trip_sharing_request','trip_sharing_approved','trip_sharing_declined','trip_sharing_revoked')
         AND n.created_at>clock_timestamp()-interval '24 hours'
         AND NOT EXISTS(SELECT 1 FROM app.push_deliveries p WHERE p.rider_notification_id=n.id AND p.device_id=d.id AND p.user_id=n.user_id)
       ORDER BY n.created_at,n.id,d.id LIMIT $1 ON CONFLICT DO NOTHING`,
      [limit],
    );
    await pool.query(
      `INSERT INTO app.push_deliveries(rider_notification_id,device_id,user_id)
       SELECT n.id,d.id,n.user_id ${availableOffer}
         AND NOT EXISTS (SELECT 1 FROM app.push_deliveries p
           WHERE p.rider_notification_id=n.id AND p.device_id=d.id AND p.user_id=n.user_id)
       ORDER BY n.created_at,n.id,d.id LIMIT $1 ON CONFLICT DO NOTHING`,
      [limit],
    );
    await pool.query(
      `INSERT INTO app.push_deliveries(rider_notification_id,device_id,user_id)
       SELECT n.id,d.id,n.user_id ${departureChange}
         AND NOT EXISTS (SELECT 1 FROM app.push_deliveries p
           WHERE p.rider_notification_id=n.id AND p.device_id=d.id AND p.user_id=n.user_id)
       ORDER BY n.created_at,n.id,d.id LIMIT $1 ON CONFLICT DO NOTHING`,
      [limit],
    );
    // A trip that cannot be estimated must not hold back every other alert.
    // The run still fails, after sending, so the fault is seen.
    let busNearFailed: { error: unknown } | undefined;
    await queueBusNear(pool, limit).catch((error: unknown) => {
      busNearFailed = { error };
    });
    const candidates = (
      await pool.query(
        `SELECT id,user_id FROM app.push_deliveries WHERE state='pending'
      AND next_attempt_at<=clock_timestamp() ORDER BY next_attempt_at,id LIMIT $1`,
        [limit],
      )
    ).rows;
    const result = { considered: 0, accepted: 0, cancelled: 0, failed: 0, retried: 0 };
    let stopped = false;
    const deliver = async (item: { id: string; user_id: string }) => {
      const c = await pool.connect();
      try {
        if (stopped) return;
        await c.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='30s'");
        // Preserve erasure/device-transfer serialization without waiting behind
        // another drain's network call for this account. A later drain retries it.
        const owner = await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE SKIP LOCKED', [
          item.user_id,
        ]);
        if (!owner.rowCount) {
          await c.query('COMMIT');
          return;
        }
        const row = (
          await c.query(
            `SELECT * FROM app.push_deliveries WHERE id=$1 AND state='pending'
          AND next_attempt_at<=clock_timestamp() FOR UPDATE SKIP LOCKED`,
            [item.id],
          )
        ).rows[0];
        if (!row) {
          await c.query('COMMIT');
          return;
        }
        result.considered++;
        const device = (
          await c.query('SELECT * FROM app.push_devices WHERE id=$1 FOR UPDATE', [row.device_id])
        ).rows[0];
        // Keep acceptance and withdrawal serialized with the provider call.
        const offer = row.rider_notification_id
          ? (
              await c.query<{ expires_at: Date }>(
                `SELECT o.expires_at ${availableOffer}
                AND n.id=$1 AND n.user_id=$2 AND d.id=$3 FOR SHARE OF a,o`,
                [row.rider_notification_id, row.user_id, row.device_id],
              )
            ).rows[0]
          : undefined;
        // Takes no lock: the alert carries no trip details, so losing a race with
        // another edit is harmless, and Ops must not wait on the push provider.
        const change =
          row.rider_notification_id && !offer
            ? (
                await c.query<{ expires_at: Date }>(
                  `SELECT greatest(t.scheduled_at,clock_timestamp()+interval '5 minutes') AS expires_at
                  ${departureChange} AND n.id=$1 AND n.user_id=$2 AND d.id=$3`,
                  [row.rider_notification_id, row.user_id, row.device_id],
                )
              ).rows[0]
            : undefined;
        const eligible = row.rider_notification_id
          ? offer ||
            change ||
            (
              await c.query(
                `SELECT n.id FROM app.rider_notifications n
              JOIN app.trip_share_access a ON a.id=n.source_id JOIN app.trip_shares s ON s.id=a.share_id
              JOIN app.users owner ON owner.id=s.owner_user_id AND owner.deleted_at IS NULL
              WHERE n.id=$1 AND n.user_id=$2 AND n.created_at>clock_timestamp()-interval '24 hours'
                AND ((n.kind='trip_sharing_request' AND s.owner_user_id=$2 AND a.state='pending' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())
                  OR (a.recipient_user_id=$2 AND ((n.kind='trip_sharing_approved' AND a.state='approved' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())
                    OR (n.kind='trip_sharing_declined' AND a.state='declined') OR (n.kind='trip_sharing_revoked' AND a.state='revoked'))))
`,
                [row.rider_notification_id, row.user_id],
              )
            ).rowCount
          : row.trip_event_id
            ? (
                await c.query(
                  `SELECT e.id FROM app.trip_events e JOIN app.drivers dr
            ON dr.id::text IN (e.before_state->>'assignedDriverId',e.after_state->>'assignedDriverId')
            JOIN app.users u ON u.id=dr.user_id
            WHERE e.id=$1 AND u.id=$2 AND u.role='driver' AND u.deleted_at IS NULL
              AND dr.archived_at IS NULL AND e.created_at>clock_timestamp()-interval '24 hours'
              AND EXISTS(SELECT 1 FROM app.auth_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())
            FOR SHARE OF dr,u`,
                  [row.trip_event_id, row.user_id],
                )
              ).rowCount
            : row.bus_near_reservation_id
              ? // Unlocked: a rider who boards this instant gets one late alert, and
                // the driver's scan must not wait on the push provider.
                (
                  await c.query(
                    `SELECT 1 ${awaitingBus} AND r.id=$1 AND r.user_id=$2 AND d.id=$3`,
                    [row.bus_near_reservation_id, row.user_id, row.device_id],
                  )
                ).rowCount
              : (
                  await c.query(
                    `SELECT r.id FROM app.reservations r JOIN app.trips t ON t.id=r.trip_id
          JOIN app.billing_periods b ON b.id=r.period_id JOIN app.users u ON u.id=r.user_id
          WHERE r.id=$1 AND r.user_id=$2 AND u.deleted_at IS NULL AND r.status='pending' AND NOT r.journey_confirmed
            AND t.status='scheduled' AND t.scheduled_at>clock_timestamp() AND b.state='open'
            AND NOT app.personal_pause_blocks(b.id,r.service_date::timestamp AT TIME ZONE 'Africa/Accra')
            AND NOT EXISTS(SELECT 1 FROM app.membership_pauses p WHERE p.period_id=b.id AND p.ended_at IS NULL)
            AND NOT EXISTS(SELECT 1 FROM app.payment_access_blocks p WHERE p.period_id=b.id AND p.released_at IS NULL)
            AND NOT EXISTS(SELECT 1 FROM app.account_restrictions p WHERE p.user_id=r.user_id AND p.released_at IS NULL)
          FOR SHARE OF r,t,b`,
                    [row.reservation_id, row.user_id],
                  )
                ).rowCount;
        if (
          !eligible ||
          !device ||
          device.user_id !== row.user_id ||
          device.revoked_at ||
          !device.token_ciphertext
        ) {
          await c.query(
            "UPDATE app.push_deliveries SET state='cancelled',failure_code='ineligible' WHERE id=$1",
            [row.id],
          );
          result.cancelled++;
        } else {
          if (stopped) {
            await c.query('ROLLBACK');
            return;
          }
          const attempt = row.attempts + 1;
          let providerId: string | undefined;
          try {
            const bytes = device.token_ciphertext as Buffer;
            const cipher = createDecipheriv(
              'aes-256-gcm',
              this.options.deviceKey,
              bytes.subarray(0, 12),
            );
            cipher.setAuthTag(bytes.subarray(12, 28));
            const token = Buffer.concat([
              cipher.update(bytes.subarray(28)),
              cipher.final(),
            ]).toString('utf8');
            providerId = await this.options.sender.send(
              token,
              row.id,
              row.reservation_id ??
                row.trip_event_id ??
                row.rider_notification_id ??
                row.bus_near_reservation_id,
              row.bus_near_reservation_id
                ? 'bus_near'
                : change
                  ? 'trip_update'
                  : row.rider_notification_id
                    ? 'inbox_update'
                    : row.trip_event_id
                      ? 'driver_assignment'
                      : 'reservation_prompt',
              // A retry after the bus should have come and gone helps nobody.
              row.bus_near_reservation_id
                ? new Date(row.created_at.getTime() + BUS_NEAR_SECONDS * 1000)
                : (offer ?? change)?.expires_at,
            );
          } catch (error) {
            if (error instanceof PushExpiredError) {
              await c.query(
                "UPDATE app.push_deliveries SET state='cancelled',failure_code='expired' WHERE id=$1",
                [row.id],
              );
              await c.query('COMMIT');
              result.cancelled++;
              return;
            }
            const dead = error instanceof PushSendError && error.invalidToken;
            if (dead)
              await c.query(
                'UPDATE app.push_devices SET revoked_at=clock_timestamp(),token_ciphertext=NULL WHERE id=$1',
                [device.id],
              );
            const retry = error instanceof PushSendError && error.retryable && !dead && attempt < 5;
            await c.query(
              `UPDATE app.push_deliveries SET state=$2,attempts=$3,failure_code=$4,
              next_attempt_at=clock_timestamp()+interval '1 minute' * $5 WHERE id=$1`,
              [
                row.id,
                retry ? 'pending' : 'failed',
                attempt,
                dead ? 'invalid_token' : 'provider_unavailable',
                2 ** attempt,
              ],
            );
            if (retry) result.retried++;
            else result.failed++;
          }
          // Persistence failures are not provider refusals. Let the outer
          // handler stop every lane immediately, before any rollback awaits.
          if (providerId !== undefined) {
            await c.query(
              "UPDATE app.push_deliveries SET state='accepted',attempts=$2,provider_id=$3 WHERE id=$1",
              [row.id, attempt, providerId],
            );
            result.accepted++;
          }
        }
        await c.query('COMMIT');
      } catch (e) {
        stopped = true;
        await c.query('ROLLBACK');
        throw e;
      } finally {
        c.release();
      }
    };
    // Each account is serial within a drain: multiple devices/events must not
    // compete for the same user lock and skip each other's work.
    const byUser = new Map<string, { id: string; user_id: string }[]>();
    for (const item of candidates) {
      const group = byUser.get(item.user_id) ?? [];
      group.push(item);
      byUser.set(item.user_id, group);
    }
    const groups = [...byUser.values()];
    let next = 0;
    const worker = async () => {
      try {
        while (!stopped && next < groups.length) {
          const group = groups[next++]!;
          for (const item of group) {
            if (stopped) return;
            await deliver(item);
          }
        }
      } catch (error) {
        stopped = true;
        throw error;
      }
    };
    // Wait for every in-flight transaction before returning or throwing. The
    // caller can then safely close its pool or report a failed maintenance run.
    const workers = await Promise.allSettled(
      Array.from(
        { length: Math.min(SEND_CONCURRENCY, pool.options.max ?? 10, groups.length) },
        worker,
      ),
    );
    for (const outcome of workers) if (outcome.status === 'rejected') throw outcome.reason;
    if (busNearFailed) throw busNearFailed.error;
    return result;
  }
}
