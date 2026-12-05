import type { PoolClient } from 'pg';

/** The roster and artifact belong to the same occurrence. A directory address alone is insufficient. */
export async function reportMailTarget(c: PoolClient, runId: string, recipientId: string) {
  const target = await c.query<{ email: string; schedule_name: string; csv_text: string }>(
    `SELECT u.email,s.name AS schedule_name,f.csv_text
     FROM app.ops_report_run_recipients rr
     JOIN app.ops_report_runs r ON r.id=rr.run_id
     JOIN app.ops_report_schedules s ON s.id=r.schedule_id
     JOIN app.users owner ON owner.id=s.owner_id
     JOIN app.users u ON u.id=rr.user_id
     JOIN app.ops_report_run_files f ON f.run_id=rr.run_id
     WHERE rr.run_id=$1 AND rr.user_id=$2 AND u.email IS NOT NULL
       AND u.role='admin' AND u.deleted_at IS NULL AND NOT u.ops_invite_pending
       AND owner.role='admin' AND owner.deleted_at IS NULL AND NOT owner.ops_invite_pending
       AND (u.report_email_verified_at IS NOT NULL OR EXISTS (
         SELECT 1 FROM app.email_credentials e WHERE e.user_id=u.id AND e.verified_at IS NOT NULL
           AND e.email=lower(u.email)))
     FOR SHARE OF owner,u`,
    [runId, recipientId],
  );
  return target.rows[0];
}

export interface ReportMail {
  queueReport(
    c: PoolClient,
    runId: string,
    recipientId: string,
    previousAttemptId?: string,
  ): Promise<string | undefined>;
}
