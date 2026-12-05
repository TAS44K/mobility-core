import type { Pool } from 'pg';

// Seed already-approved staff permissions for suites whose subject is catalog or trip behavior.
// The route publication integration test exercises the normal access request and decision APIs.
export async function seedRouteGrant(
  pool: Pool,
  staffId: string,
  scope: 'edit_route_drafts' | 'publish_routes',
) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const reviewer = (
      await c.query("INSERT INTO app.users(role,is_superadmin) VALUES('admin',true) RETURNING id")
    ).rows[0].id;
    const review = (
      await c.query(
        "INSERT INTO app.ops_access_reviews(requester_id,reviewer_id,kind,scope,request_reason) VALUES($1,$2,'request',$3,'Route fixture') RETURNING id",
        [staffId, reviewer, scope],
      )
    ).rows[0].id;
    const grant = (
      await c.query(
        'INSERT INTO app.ops_access_grants(user_id,scope,latest_review_id) VALUES($1,$2,$3) RETURNING id',
        [staffId, scope, review],
      )
    ).rows[0].id;
    await c.query(
      "INSERT INTO app.ops_access_decisions(review_id,reviewer_id,decision,reason,grant_id) VALUES($1,$2,'approve','job_responsibility',$3)",
      [review, reviewer, grant],
    );
    await c.query("UPDATE app.ops_access_reviews SET state='approved' WHERE id=$1", [review]);
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }
}
