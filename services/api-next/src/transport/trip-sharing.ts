import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { beginTransaction } from '../db/transaction.js';
import { termsStatus } from '../auth/terms.js';
import { fail } from './errors.js';
import { Trips, tripId } from './trips.js';
import type { Actor, Body, Outcome } from './service.js';

export const sharingOperations = [
  'getReservationSharing',
  'createTripShare',
  'revokeTripShare',
  'decideTripShareAccess',
  'requestTripShareAccess',
  'getSharedTrip',
  'withdrawSharedTrip',
  'getReservationDriverContact',
] as const;
export type SharingOperation = (typeof sharingOperations)[number];
const missing = () => fail(404, 'not_found', 'Sharing is not available.');
const iso = (value: Date) => value.toISOString();
const reply = (data: Body, etag?: string): Outcome => ({
  status: 200,
  body: { data },
  headers: { 'cache-control': 'no-store', ...(etag ? { etag } : {}) },
});
const editToken = (type: string, row: QueryResultRow) => `"${type}:${row.id}:${row.version}"`;
const firstName = (row: QueryResultRow) =>
  row.first_name ||
  (row.display_name ? String(row.display_name).trim().split(/\s+/)[0]! : 'Trotxi rider');

export class TripSharing {
  private readonly key: Buffer;
  private readonly trips: Trips;
  constructor(
    private readonly options: {
      pool: Pool;
      cursorSecret: Buffer;
      encryptionKey: Buffer;
      webOrigin: string;
      authorizeSession: (c: PoolClient, actor: Actor) => Promise<void>;
    },
  ) {
    if (options.encryptionKey.length !== 32)
      throw new Error('Trip-sharing encryption key required');
    const origin = new URL(options.webOrigin);
    if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== options.webOrigin)
      throw new Error('Explicit sharing web origin required');
    this.key = Buffer.from(
      hkdfSync(
        'sha256',
        options.encryptionKey,
        'trotxi:trip-sharing:v1',
        'invitation-encryption',
        32,
      ),
    );
    this.trips = new Trips(options.cursorSecret);
  }
  private seal(token: string, id: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(`trip-share:${id}`));
    return Buffer.concat([iv, cipher.update(token, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  }
  private open(value: Buffer, id: string) {
    const cipher = createDecipheriv('aes-256-gcm', this.key, value.subarray(0, 12));
    cipher.setAAD(Buffer.from(`trip-share:${id}`));
    cipher.setAuthTag(value.subarray(-16));
    return Buffer.concat([cipher.update(value.subarray(12, -16)), cipher.final()]).toString('utf8');
  }
  private async tx<T>(actor: Actor, work: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.options.pool.connect();
    try {
      await beginTransaction(c);
      const user = (
        await c.query(
          "SELECT id,phone_registration_pending FROM app.users WHERE id=$1 AND role='commuter' AND deleted_at IS NULL FOR SHARE",
          [actor.userId],
        )
      ).rows[0];
      if (!user) fail(403, 'forbidden', 'This operation is for commuters only.');
      await this.options.authorizeSession(c, actor);
      if (user.phone_registration_pending)
        fail(403, 'profile_required', 'Complete your commuter account first.');
      const result = await work(c);
      await c.query('COMMIT');
      return result;
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  }
  private match(kind: string, row: QueryResultRow, match: string | undefined) {
    if (!match) fail(428, 'precondition_required', 'Refresh sharing and try again.');
    if (match !== editToken(kind, row))
      fail(412, 'precondition_failed', 'Sharing changed. Refresh and try again.');
  }
  /** Only an owned confirmation grants contact or permission to invite others. */
  private async reservation(c: PoolClient, userId: string, id: string) {
    return (
      await c.query(
        `SELECT r.*,t.status AS trip_status,t.scheduled_at,t.pattern_version_id AS current_pattern_version_id,
      t.assigned_driver_id,t.current_stop_occurrence_id,reached.ordinal AS reached_ordinal,rt.name AS route_name,v.plate AS vehicle_plate,
      pickup.name AS pickup_name,pickup.latitude AS pickup_latitude,pickup.longitude AS pickup_longitude,pickup.ordinal AS pickup_ordinal,
      dropoff.name AS dropoff_name,dropoff.latitude AS dropoff_latitude,dropoff.longitude AS dropoff_longitude,dropoff.ordinal AS dropoff_ordinal,
      u.first_name,u.display_name,u.deleted_at AS owner_deleted_at,
      b.state AS period_state,b.starts_at,b.effective_ends_at,
      NOT EXISTS(SELECT 1 FROM app.membership_pauses p WHERE p.period_id=b.id AND p.ended_at IS NULL)
        AND NOT EXISTS(SELECT 1 FROM app.payment_access_blocks p WHERE p.period_id=b.id AND p.released_at IS NULL)
        AND NOT EXISTS(SELECT 1 FROM app.account_restrictions a WHERE a.user_id=r.user_id AND a.released_at IS NULL)
        AND NOT app.personal_pause_blocks(b.id,app.personal_pause_now()) AS access_allowed,
      clock_timestamp() AS now
      FROM app.reservations r JOIN app.users u ON u.id=r.user_id
      LEFT JOIN app.trips t ON t.id=r.trip_id
      LEFT JOIN app.billing_periods b ON b.id=r.period_id AND b.user_id=r.user_id
      LEFT JOIN app.route_pattern_versions pv ON pv.id=r.pattern_version_id
      LEFT JOIN app.route_patterns p ON p.id=pv.pattern_id LEFT JOIN app.routes rt ON rt.id=p.route_id
      LEFT JOIN app.vehicles v ON v.id=t.vehicle_id
      LEFT JOIN app.route_pattern_stops reached ON reached.id=t.current_stop_occurrence_id
      LEFT JOIN app.route_pattern_stops pickup ON pickup.id=r.pickup_occurrence_id
      LEFT JOIN app.route_pattern_stops dropoff ON dropoff.id=r.dropoff_occurrence_id
      WHERE r.id=$1 AND r.user_id=$2`,
        [tripId(id), userId],
      )
    ).rows[0];
  }
  private eligible(r: QueryResultRow | undefined): r is QueryResultRow {
    return (
      !!r &&
      !r.owner_deleted_at &&
      r.journey_confirmed &&
      ['pending', 'reserved', 'boarded'].includes(r.status) &&
      ['scheduled', 'active'].includes(r.trip_status) &&
      r.period_state !== 'reversed' &&
      r.pattern_version_id === r.current_pattern_version_id &&
      !(
        r.status === 'boarded' &&
        r.reached_ordinal != null &&
        r.dropoff_ordinal != null &&
        r.reached_ordinal >= r.dropoff_ordinal
      ) &&
      !!r.starts_at &&
      r.starts_at <= r.scheduled_at &&
      r.scheduled_at < r.effective_ends_at &&
      r.access_allowed &&
      r.now < new Date(r.scheduled_at.getTime() + 86_400_000)
    );
  }
  private state(row: QueryResultRow, now: Date): string {
    if (row.revocation_reason === 'journey_ended') return 'ended';
    if (row.expires_at <= now || row.revocation_reason === 'expired') return 'expired';
    return row.revoked_at ? 'revoked' : 'active';
  }
  private accessView(row: QueryResultRow): Body {
    return {
      id: row.id,
      editToken: editToken('trip-share-access', row),
      recipientName: row.display_name || 'Trotxi rider',
      recipientHint: `Account ${String(row.recipient_user_id).slice(-6).toUpperCase()}`,
      state: row.state,
      approvedAt: row.approved_at ? iso(row.approved_at) : null,
      decidedAt: row.decided_at ? iso(row.decided_at) : null,
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
      version: row.version,
    };
  }
  private async ownerView(c: PoolClient, row: QueryResultRow): Promise<Body> {
    const now = (await c.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
    let state = this.state(row, now);
    const trip = (
      await c.query(
        'SELECT t.status FROM app.reservations r JOIN app.trips t ON t.id=r.trip_id WHERE r.id=$1',
        [row.reservation_id],
      )
    ).rows[0];
    if (trip && ['completed', 'cancelled'].includes(trip.status)) state = 'ended';
    const requests = (
      await c.query(
        `SELECT a.*,u.display_name FROM app.trip_share_access a
      JOIN app.users u ON u.id=a.recipient_user_id AND u.deleted_at IS NULL
      WHERE a.share_id=$1 ORDER BY a.created_at,a.id LIMIT 25`,
        [row.id],
      )
    ).rows;
    return {
      id: row.id,
      editToken: editToken('trip-share', row),
      reservationId: row.reservation_id,
      state,
      shareUrl:
        state === 'active'
          ? `${this.options.webOrigin}/shared-trip/#share=${this.open(row.token_ciphertext, row.id)}`
          : null,
      expiresAt: iso(row.expires_at),
      revokedAt: row.revoked_at ? iso(row.revoked_at) : null,
      requests: requests.map((a) => this.accessView(a)),
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
      version: row.version,
    };
  }
  async execute(
    actor: Actor,
    operation: SharingOperation,
    id: string | undefined,
    body: Body,
    match?: string,
  ): Promise<Outcome> {
    return this.tx(actor, async (c) => {
      if (
        ['createTripShare', 'requestTripShareAccess'].includes(operation) ||
        (operation === 'decideTripShareAccess' && body.decision === 'approve')
      ) {
        if ((await termsStatus(c, { id: actor.userId, role: 'commuter' })).acceptanceRequired)
          fail(
            403,
            'terms_acceptance_required',
            'Read and accept the current terms before sharing.',
          );
      }
      if (operation === 'getReservationDriverContact') return this.contact(c, actor, tripId(id));
      if (operation === 'getReservationSharing' || operation === 'createTripShare') {
        // Serialize link creation per reservation, including the expired-link replacement.
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended('trip-sharing:'||$1,0))", [
          tripId(id),
        ]);
        const r = await this.reservation(c, actor.userId, tripId(id));
        if (!r) return missing();
        if (operation === 'createTripShare' && !this.eligible(r))
          fail(
            409,
            'sharing_unavailable',
            'Sharing is available for a confirmed upcoming or active journey.',
          );
        await c.query(
          `UPDATE app.trip_shares SET revoked_at=clock_timestamp(),revocation_reason='expired',token_digest=NULL,token_ciphertext=NULL
          WHERE reservation_id=$1 AND revoked_at IS NULL AND expires_at<=clock_timestamp()`,
          [r.id],
        );
        let row = (
          await c.query(
            'SELECT * FROM app.trip_shares WHERE reservation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE',
            [r.id],
          )
        ).rows[0];
        if (operation === 'createTripShare' && (!row || row.revoked_at)) {
          const token = randomBytes(32).toString('base64url'),
            shareId = randomUUID();
          const expires = new Date(
            Math.min(
              r.scheduled_at.getTime() + 86_400_000,
              r.now.getTime() + 7 * 86_400_000 - 1000,
            ),
          );
          row = (
            await c.query(
              `INSERT INTO app.trip_shares(id,owner_user_id,reservation_id,token_digest,token_ciphertext,expires_at)
            VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
              [
                shareId,
                actor.userId,
                r.id,
                createHash('sha256').update(token).digest('hex'),
                this.seal(token, shareId),
                expires,
              ],
            )
          ).rows[0];
        }
        if (operation === 'getReservationSharing')
          return reply({ share: row ? await this.ownerView(c, row) : null });
        return reply(await this.ownerView(c, row!), editToken('trip-share', row!));
      }
      if (operation === 'revokeTripShare') {
        const row = (
          await c.query(
            'SELECT * FROM app.trip_shares WHERE id=$1 AND owner_user_id=$2 FOR UPDATE',
            [tripId(id), actor.userId],
          )
        ).rows[0];
        if (!row) return missing();
        this.match('trip-share', row, match);
        const changed = row.revoked_at
          ? row
          : (
              await c.query(
                `UPDATE app.trip_shares SET revoked_at=clock_timestamp(),revocation_reason='owner',token_digest=NULL,token_ciphertext=NULL WHERE id=$1 RETURNING *`,
                [row.id],
              )
            ).rows[0];
        return reply(await this.ownerView(c, changed), editToken('trip-share', changed));
      }
      if (operation === 'decideTripShareAccess') {
        // Link lock precedes access lock on every mutation, including global revoke.
        const parent = (
          await c.query(
            'SELECT s.* FROM app.trip_shares s JOIN app.trip_share_access a ON a.share_id=s.id WHERE a.id=$1 AND s.owner_user_id=$2 FOR UPDATE OF s',
            [tripId(id), actor.userId],
          )
        ).rows[0];
        if (!parent) return missing();
        const row = (
          await c.query(
            'SELECT a.*,u.display_name FROM app.trip_share_access a JOIN app.users u ON u.id=a.recipient_user_id AND u.deleted_at IS NULL WHERE a.id=$1 FOR UPDATE OF a',
            [tripId(id)],
          )
        ).rows[0];
        if (!row) return missing();
        this.match('trip-share-access', row, match);
        const decision = body.decision;
        if (!['approve', 'decline', 'revoke'].includes(String(decision)))
          fail(400, 'invalid_request', 'Choose an access decision.');
        const desired =
          decision === 'approve' ? 'approved' : decision === 'decline' ? 'declined' : 'revoked';
        if (row.state === desired)
          return reply(this.accessView(row), editToken('trip-share-access', row));
        if (decision !== 'revoke') {
          const r = await this.reservation(c, actor.userId, parent.reservation_id);
          if (!this.eligible(r) || this.state(parent, r.now) !== 'active')
            fail(409, 'sharing_unavailable', 'This sharing invitation is no longer active.');
        }
        if (
          (decision !== 'revoke' && row.state !== 'pending') ||
          (decision === 'revoke' && !['pending', 'approved'].includes(row.state))
        )
          fail(409, 'invalid_state', 'This request is no longer waiting for that decision.');
        const changed = (
          await c.query(
            `UPDATE app.trip_share_access SET state=$2,decided_at=clock_timestamp(),approved_at=CASE WHEN $2='approved' THEN clock_timestamp() ELSE approved_at END WHERE id=$1 RETURNING *`,
            [row.id, desired],
          )
        ).rows[0];
        return reply(
          this.accessView({ ...changed, display_name: row.display_name }),
          editToken('trip-share-access', changed),
        );
      }
      if (operation === 'requestTripShareAccess') {
        if (typeof body.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.token))
          return missing();
        const parent = (
          await c.query(
            'SELECT *,clock_timestamp() AS now FROM app.trip_shares WHERE token_digest=$1 FOR UPDATE',
            [createHash('sha256').update(body.token).digest('hex')],
          )
        ).rows[0];
        if (!parent || this.state(parent, parent.now) !== 'active') return missing();
        if (parent.owner_user_id === actor.userId)
          fail(409, 'own_invitation', 'You already own this journey. Manage sharing in the app.');
        const r = await this.reservation(c, parent.owner_user_id, parent.reservation_id);
        if (!this.eligible(r)) return missing();
        let row = (
          await c.query(
            'SELECT * FROM app.trip_share_access WHERE share_id=$1 AND recipient_user_id=$2',
            [parent.id, actor.userId],
          )
        ).rows[0];
        if (!row) {
          const total = (
            await c.query(
              'SELECT count(*)::integer AS n FROM app.trip_share_access WHERE share_id=$1',
              [parent.id],
            )
          ).rows[0].n;
          if (total >= 25)
            fail(409, 'sharing_limit', 'This invitation cannot accept more requests.');
          row = (
            await c.query(
              'INSERT INTO app.trip_share_access(share_id,recipient_user_id) VALUES($1,$2) RETURNING *',
              [parent.id, actor.userId],
            )
          ).rows[0];
        }
        return this.viewer(c, actor, row.id);
      }
      if (operation === 'withdrawSharedTrip') {
        const parent = (
          await c.query(
            'SELECT s.* FROM app.trip_shares s JOIN app.trip_share_access a ON a.share_id=s.id WHERE a.id=$1 AND a.recipient_user_id=$2 FOR UPDATE OF s',
            [tripId(id), actor.userId],
          )
        ).rows[0];
        if (!parent) return missing();
        await c.query(
          "UPDATE app.trip_share_access SET state='withdrawn',decided_at=clock_timestamp() WHERE id=$1 AND recipient_user_id=$2 AND state IN ('pending','approved')",
          [tripId(id), actor.userId],
        );
        return this.viewer(c, actor, tripId(id));
      }
      return this.viewer(c, actor, tripId(id));
    });
  }
  private async contact(c: PoolClient, actor: Actor, id: string): Promise<Outcome> {
    const r = await this.reservation(c, actor.userId, id);
    if (!r) return missing();
    const none = (reason: string) => reply({ available: false, name: null, phone: null, reason });
    if (!this.eligible(r))
      return none(
        ['completed', 'cancelled'].includes(r.trip_status) ||
          ['declined', 'unseated', 'no_show', 'operator_cancelled'].includes(r.status)
          ? 'journey_ended'
          : 'not_available',
      );
    if (!r.assigned_driver_id) return none('not_assigned');
    if (r.scheduled_at.getTime() - r.now.getTime() > 48 * 3_600_000) return none('not_available');
    const driver = (
      await c.query(
        `SELECT d.name,d.phone FROM app.drivers d JOIN app.users u ON u.id=d.user_id
      JOIN app.driver_credentials dc ON dc.driver_id=d.id AND dc.status='active'
      WHERE d.id=$1 AND d.archived_at IS NULL AND u.deleted_at IS NULL AND u.role='driver'`,
        [r.assigned_driver_id],
      )
    ).rows[0];
    if (
      !driver ||
      typeof driver.phone !== 'string' ||
      !/^\+?[0-9][0-9 ()-]{6,24}$/.test(driver.phone)
    )
      return none('not_available');
    return reply({ available: true, name: driver.name, phone: driver.phone, reason: null });
  }
  private async viewer(c: PoolClient, actor: Actor, id: string): Promise<Outcome> {
    const row = (
      await c.query(
        `SELECT a.*,s.owner_user_id,s.reservation_id,s.expires_at,s.revoked_at,s.revocation_reason,
      clock_timestamp() AS now,u.first_name,u.display_name,u.deleted_at AS owner_deleted_at
      FROM app.trip_share_access a JOIN app.trip_shares s ON s.id=a.share_id JOIN app.users u ON u.id=s.owner_user_id
      WHERE a.id=$1 AND a.recipient_user_id=$2 FOR SHARE OF a,s`,
        [id, actor.userId],
      )
    ).rows[0];
    if (!row) return missing();
    const linkState = this.state(row, row.now);
    let state = linkState === 'active' ? row.state : linkState;
    let journey: Body | null = null;
    if (row.owner_deleted_at) state = 'unavailable';
    if (state === 'approved') {
      const r = await this.reservation(c, row.owner_user_id, row.reservation_id);
      if (!r || ['completed', 'cancelled'].includes(r.trip_status)) state = 'ended';
      else if (!this.eligible(r)) state = 'unavailable';
      else {
        const snapshot = await this.trips.snapshotForSharing(c, row.owner_user_id, r.trip_id);
        if (!snapshot) state = 'unavailable';
        else {
          const stop = (prefix: string) =>
            r[`${prefix}_name`]
              ? {
                  occurrenceId: r[`${prefix}_occurrence_id`],
                  name: r[`${prefix}_name`],
                  ordinal: r[`${prefix}_ordinal`],
                  location: {
                    latitude: Number(r[`${prefix}_latitude`]),
                    longitude: Number(r[`${prefix}_longitude`]),
                  },
                }
              : null;
          journey = {
            routeName: r.route_name || 'Shared journey',
            ownerName: firstName(row),
            vehiclePlate: r.vehicle_plate || null,
            pickupStop: stop('pickup'),
            dropoffStop: stop('dropoff'),
            live: snapshot,
          };
        }
      }
    }
    return reply({
      id: row.id,
      state,
      ownerName: ['pending', 'approved'].includes(state) ? firstName(row) : null,
      createdAt: iso(row.created_at),
      expiresAt: iso(row.expires_at),
      journey,
    });
  }
}
