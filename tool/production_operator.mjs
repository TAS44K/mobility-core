/** Installer-only first-operator setup. Invitation uses the existing Google /
 * passkey flow. No email, preverified user, passkey or login session is created.
 */
import { createHash, randomBytes } from 'node:crypto';
import { teamLock } from '../services/api-next/src/auth/ops-team.ts';
import { bootstrapSuperadmin } from '../services/api-next/src/auth/ops-bootstrap.ts';
import { assertMaintenanceIdentity } from '../services/api-next/scripts/maintenance-safety.ts';

export async function createFirstOperator(
  pool,
  maintenanceId,
  operator,
  origin,
  savePrivateInvite,
  { reissue = false } = {},
) {
  const email = operator.email;
  if (
    typeof email !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email !== email.trim().toLowerCase() ||
    typeof operator.name !== 'string' ||
    !operator.name.trim() ||
    operator.name.trim().length > 200
  )
    throw new Error('Invalid first operator input.');
  await assertMaintenanceIdentity(pool, maintenanceId);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await teamLock(c);
    let prior;
    if (reissue) {
      const invitations = await c.query('SELECT * FROM app.ops_invitations LIMIT 2 FOR UPDATE');
      prior = invitations.rows[0];
      if (
        invitations.rows.length !== 1 ||
        prior.email !== email ||
        prior.inviter_id !== maintenanceId ||
        !['pending', 'claimed'].includes(prior.state)
      )
        throw new Error('Only the unaccepted initial owner invitation can be reissued.');
      if (prior.user_id) {
        const target = (
          await c.query(
            `SELECT 1 FROM app.users WHERE id=$1 AND role='admin'
          AND ops_invite_pending AND deleted_at IS NULL AND lower(email)=$2`,
            [prior.user_id, email],
          )
        ).rowCount;
        if (target !== 1) throw new Error('The existing setup cannot be safely resumed.');
        // Extending the invitation must not revive an old pending setup session.
        // Keep the Google identity and registered passkeys, but require a fresh
        // sign-in with the new private invitation and fresh challenges.
        await c.query(
          'UPDATE app.auth_sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE user_id=$1',
          [prior.user_id],
        );
        await c.query(
          'UPDATE app.admin_passkey_challenges SET consumed_at=COALESCE(consumed_at,clock_timestamp()) WHERE user_id=$1',
          [prior.user_id],
        );
      }
    }
    const forbidden = await c.query(
      `SELECT 1 FROM app.ops_bootstrap
      UNION ALL SELECT 1 FROM app.users WHERE is_superadmin OR (role='admin' AND id<>$1 AND id<>$3)
      UNION ALL SELECT 1 FROM app.ops_invitations WHERE NOT $4::boolean
      UNION ALL SELECT 1 FROM app.users WHERE lower(email)=$2 AND id<>$3`,
      [maintenanceId, email, prior?.user_id ?? maintenanceId, reissue],
    );
    if (forbidden.rowCount)
      throw new Error('First operator setup has already started or account conflicts.');
    const token = randomBytes(32).toString('base64url');
    const hash = createHash('sha256').update(token).digest('hex');
    const invite = reissue
      ? (
          await c.query(
            `UPDATE app.ops_invitations SET token_hash=$2,
      version=version+1,expires_at=clock_timestamp()+interval '48 hours' WHERE id=$1 RETURNING id,expires_at`,
            [prior.id, hash],
          )
        ).rows[0]
      : (
          await c.query(
            `INSERT INTO app.ops_invitations(email,name,token_hash,inviter_id,expires_at)
      VALUES ($1,$2,$3,$4,clock_timestamp()+interval '48 hours') RETURNING id,expires_at`,
            [email, operator.name.trim(), hash, maintenanceId],
          )
        ).rows[0];
    await c.query(
      `INSERT INTO app.ops_team_events(actor_user_id,target_id,action)
      VALUES($1,$2,$3)`,
      [
        maintenanceId,
        invite.id,
        reissue ? 'bootstrap_invitation_reissued' : 'bootstrap_invitation',
      ],
    );
    await savePrivateInvite({
      invitationId: invite.id,
      expiresAt: invite.expires_at,
      invitationUrl: `${origin}/#invite=${token}`,
    });
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }
}

export async function completeFirstOperator(pool, operator, databaseName) {
  const users = await pool.query(
    `SELECT u.id FROM app.users u
    JOIN app.auth_identities i ON i.user_id=u.id AND i.provider='google'
    WHERE u.role='admin' AND lower(u.email)=$1 AND u.deleted_at IS NULL`,
    [operator.email],
  );
  if (users.rows.length !== 1) throw new Error('Complete Google sign-in and passkey setup first.');
  // Existing bootstrap also requires an accepted invitation, a live elevated
  // session, a registered passkey and the exact database, and refuses reruns.
  await bootstrapSuperadmin(pool, users.rows[0].id, databaseName);
}
