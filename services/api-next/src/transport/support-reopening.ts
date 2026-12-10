import type { PoolClient, QueryResultRow } from 'pg';
import type { Actor, Body } from './service.js';
import { activeSupportStaff } from './support-handoffs.js';
import { fail } from './errors.js';

export type ReopenCommand =
  'reopenOpsSupportCase' | 'requestOpsSupportReopenReview' | 'decideOpsSupportReopenReview';
export const lastCaseLifecycle = `SELECT action,case_version FROM app.support_case_events
  WHERE case_id=sc.id AND action IN ('closed','reopened') ORDER BY case_version DESC LIMIT 1`;

// The underlying case row is locked by the command transaction. An approved
// reopening copies the original closure and leaves its accountable owner in place.
async function reopen(
  c: PoolClient,
  actor: Actor,
  row: QueryResultRow,
  reason: unknown,
  details: unknown,
  cmd: string,
) {
  await c.query(
    `INSERT INTO app.support_case_reopenings(case_id,command_id,reopened_by,previous_closed_at,previous_resolution,previous_owner_id,closed_case_version,reopen_reason,details)
       SELECT sc.id,$2,$3,sc.closed_at,sc.closure_note,sc.owner_id,e.case_version,$4,$5 FROM app.support_cases sc
       LEFT JOIN LATERAL (${lastCaseLifecycle}) e ON e.action='closed' WHERE sc.id=$1`,
    [row.id, cmd, actor.userId, reason, details ?? null],
  );
  await c.query('UPDATE app.support_cases SET closed_at=NULL,closure_note=NULL WHERE id=$1', [
    row.id,
  ]);
}
async function addressedDecision(
  c: PoolClient,
  actor: Actor,
  row: QueryResultRow,
  body: Body,
  cmd: string,
) {
  const review = (
    await c.query(
      `SELECT r.* FROM app.support_reopen_reviews r JOIN app.support_cases sc ON sc.id=r.case_id AND sc.closed_at=r.closure_at
    WHERE r.case_id=$1 AND r.id=$2 AND r.decided_at IS NULL AND r.superseded_at IS NULL FOR UPDATE OF r`,
      [row.id, body.reviewId],
    )
  ).rows[0];
  if (!review)
    fail(409, 'reopen_review_changed', 'The selected reopening request is no longer pending.');
  if (
    review.supervisor_id !== actor.userId ||
    !(
      await c.query(
        `SELECT id FROM app.users WHERE id=$1 AND ${activeSupportStaff} AND is_superadmin FOR SHARE`,
        [actor.userId],
      )
    ).rowCount
  )
    fail(
      403,
      'reopen_supervisor_required',
      'Only the addressed active supervisor can decide this request.',
    );
  await c.query(
    'UPDATE app.support_reopen_reviews SET decision=$2,decision_reason=$3,decision_command=$4,decided_at=clock_timestamp() WHERE id=$1',
    [review.id, body.decision, body.reason ?? null, cmd],
  );
  if (body.decision === 'approve') {
    await reopen(c, actor, row, review.reopen_reason, review.details, cmd);
    return { action: 'reopened', reviewId: review.id };
  }
  return { action: 'reopen_review_declined', reviewId: review.id };
}
export async function handleSupportReopening(
  c: PoolClient,
  actor: Actor,
  op: ReopenCommand,
  row: QueryResultRow,
  body: Body,
  cmd: string,
) {
  if (!row.closed_at) fail(409, 'case_open', 'The selected support case is already open.');
  if (op === 'decideOpsSupportReopenReview') return addressedDecision(c, actor, row, body, cmd);
  const staff = (
    await c.query(
      `SELECT id,is_superadmin FROM app.users WHERE id IN ($1,$2,$3) AND ${activeSupportStaff} ORDER BY id FOR SHARE`,
      [actor.userId, row.owner_id, body.supervisorId ?? null],
    )
  ).rows;
  const current = staff.find((p) => p.id === actor.userId),
    ownerActive = staff.some((p) => p.id === row.owner_id);
  if (!current || (ownerActive ? actor.userId !== row.owner_id : !current.is_superadmin))
    fail(
      403,
      'reopen_authority_required',
      'The active owner must request reopening. A supervisor can act when that owner is unavailable.',
    );
  const older = (
    await c.query(
      'SELECT app.support_reopen_requires_review(closed_at,clock_timestamp()) AS required FROM app.support_cases WHERE id=$1',
      [row.id],
    )
  ).rows[0].required;
  if (op === 'reopenOpsSupportCase') {
    if (older)
      fail(
        409,
        'reopen_review_required',
        'This case has been closed for more than seven days. Request supervisor review.',
      );
    await reopen(c, actor, row, body.reason, body.details, cmd);
    return { action: 'reopened', reviewId: null };
  }
  if (!older)
    fail(409, 'reopen_review_unnecessary', 'The case is within the seven-day reopening window.');
  if (
    body.supervisorId === actor.userId ||
    !staff.some((p) => p.id === body.supervisorId && p.is_superadmin)
  )
    fail(409, 'supervisor_unavailable', 'Choose a different active supervisor.');
  const pending = (
    await c.query(
      'SELECT id,supervisor_id FROM app.support_reopen_reviews WHERE case_id=$1 AND decided_at IS NULL AND superseded_at IS NULL FOR UPDATE',
      [row.id],
    )
  ).rows[0];
  if (pending) {
    if (
      (
        await c.query(
          `SELECT id FROM app.users WHERE id=$1 AND ${activeSupportStaff} AND is_superadmin FOR SHARE`,
          [pending.supervisor_id],
        )
      ).rowCount
    )
      fail(409, 'reopen_review_pending', 'There is an active reopening request for this case.');
    await c.query(
      'UPDATE app.support_reopen_reviews SET superseded_at=clock_timestamp() WHERE id=$1',
      [pending.id],
    );
  }
  const result = await c.query(
    `INSERT INTO app.support_reopen_reviews(case_id,closure_at,requester_id,supervisor_id,reopen_reason,details,review_reason,request_command)
    SELECT sc.id,sc.closed_at,$2,$3,$4,$5,$6,$7 FROM app.support_cases sc WHERE sc.id=$1 RETURNING id`,
    [
      row.id,
      actor.userId,
      body.supervisorId,
      body.reason,
      body.details ?? null,
      body.reviewReason,
      cmd,
    ],
  );
  return { action: 'reopen_review_requested', reviewId: result.rows[0].id };
}
