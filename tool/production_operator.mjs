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
    const forbidden = await c.query(
      `SELECT 1 FROM app.ops_bootstrap
      UNION ALL SELECT 1 FROM app.users WHERE is_superadmin OR (role='admin' AND id<>$1)
      UNION ALL SELECT 1 FROM app.ops_invitations
      UNION ALL SELECT 1 FROM app.users WHERE lower(email)=$2`,
      [maintenanceId, email],
    );
    if (forbidden.rowCount)
      throw new Error('First operator setup has already started or account conflicts.');
    const token = randomBytes(32).toString('base64url');
    const invite = (
      await c.query(
        `INSERT INTO app.ops_invitations(email,name,token_hash,inviter_id,expires_at)
      VALUES ($1,$2,$3,$4,clock_timestamp()+interval '48 hours') RETURNING id,expires_at`,
        [
          email,
          operator.name.trim(),
          createHash('sha256').update(token).digest('hex'),
          maintenanceId,
        ],
      )
    ).rows[0];
    await c.query(
      `INSERT INTO app.ops_team_events(actor_user_id,target_id,action)
      VALUES($1,$2,'invite')`,
      [maintenanceId, invite.id],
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
