import type { Pool, PoolClient } from 'pg';

/** Call only after locking this recipient user; consent reads acquire no locks. */
export async function materializeSharingNotices(c: PoolClient, userId: string) {
  await c.query(
    `INSERT INTO app.rider_notifications(user_id,kind,source_id,target_type,target_id,created_at)
    SELECT user_id,kind,source_id,target_type,target_id,created_at
    FROM app.trip_share_notice_candidates candidate WHERE user_id=$1
      AND NOT EXISTS(SELECT 1 FROM app.rider_notifications n WHERE n.user_id=candidate.user_id AND n.kind=candidate.kind AND n.source_id=candidate.source_id)
    ORDER BY created_at,source_id LIMIT 100 ON CONFLICT DO NOTHING`,
    [userId],
  );
}
export async function materializeSharingPush(pool: Pool, limit: number) {
  const candidates = (
    await pool.query(
      `SELECT DISTINCT candidate.user_id FROM app.trip_share_notice_candidates candidate
    JOIN app.users u ON u.id=candidate.user_id AND u.deleted_at IS NULL
    WHERE candidate.created_at>clock_timestamp()-interval '24 hours'
      AND NOT EXISTS(SELECT 1 FROM app.rider_notifications n WHERE n.user_id=candidate.user_id AND n.kind=candidate.kind AND n.source_id=candidate.source_id)
    ORDER BY candidate.user_id LIMIT $1`,
      [limit],
    )
  ).rows;
  for (const candidate of candidates) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='30s'");
      const user = await c.query(
        'SELECT id FROM app.users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE SKIP LOCKED',
        [candidate.user_id],
      );
      if (user.rowCount) await materializeSharingNotices(c, candidate.user_id);
      await c.query('COMMIT');
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  }
}
