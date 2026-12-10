import type { PoolClient, QueryResultRow } from 'pg';
import type { Actor, Body } from './service.js';
import { fail } from './errors.js';

export const activeSupportStaff = "role='admin' AND NOT ops_invite_pending AND deleted_at IS NULL";

async function activeStaffMember(c: PoolClient, id: unknown) {
  return Boolean(
    (
      await c.query(`SELECT id FROM app.users WHERE id=$1 AND ${activeSupportStaff} FOR SHARE`, [
        id,
      ])
    ).rowCount,
  );
}

// All callers have already taken the case row lock in the transport transaction.
export async function retirePendingHandoff(c: PoolClient, caseId: string, replacingOwner = false) {
  const pending = (
    await c.query(
      'SELECT id,recipient_id FROM app.support_case_handoffs WHERE case_id=$1 AND decided_at IS NULL AND superseded_at IS NULL FOR UPDATE',
      [caseId],
    )
  ).rows[0];
  if (!pending) return;
  if (!replacingOwner && (await activeStaffMember(c, pending.recipient_id)))
    fail(
      409,
      'handoff_pending',
      'The receiving colleague must respond to the current handoff first.',
    );
  await c.query(
    'UPDATE app.support_case_handoffs SET superseded_at=clock_timestamp() WHERE id=$1',
    [pending.id],
  );
}

export async function writeSupportHandoff(
  c: PoolClient,
  actor: Actor,
  op: 'requestOpsSupportHandoff' | 'decideOpsSupportHandoff',
  row: QueryResultRow,
  body: Body,
) {
  if (!(await activeStaffMember(c, actor.userId)))
    fail(403, 'staff_required', 'An active staff account is required.');
  if (op === 'requestOpsSupportHandoff') {
    if (row.owner_id !== actor.userId)
      fail(403, 'case_owner_required', 'Only the current owner can request a handoff.');
    if (body.recipientId === actor.userId || !(await activeStaffMember(c, body.recipientId)))
      fail(
        409,
        'handoff_recipient_unavailable',
        'Select another active colleague to receive the case.',
      );
    await retirePendingHandoff(c, row.id);
    const result = await c.query(
      'INSERT INTO app.support_case_handoffs(case_id,requester_id,recipient_id,reason) VALUES ($1,$2,$3,$4) RETURNING id',
      [row.id, actor.userId, body.recipientId, body.reason],
    );
    return { id: result.rows[0].id, action: 'handoff_requested' };
  }
  const pending = (
    await c.query(
      'SELECT id,recipient_id,requester_id FROM app.support_case_handoffs WHERE id=$1 AND case_id=$2 AND decided_at IS NULL AND superseded_at IS NULL FOR UPDATE',
      [body.handoffId, row.id],
    )
  ).rows[0];
  if (!pending || pending.requester_id !== row.owner_id)
    fail(409, 'handoff_changed', 'The selected handoff is no longer pending.');
  if (pending.recipient_id !== actor.userId)
    fail(
      403,
      'handoff_recipient_required',
      'Only the receiving colleague can respond to this handoff.',
    );
  if (!(await activeStaffMember(c, pending.requester_id)))
    fail(
      409,
      'handoff_owner_unavailable',
      'The original owner is inactive. Claim the case to take responsibility.',
    );
  await c.query(
    'UPDATE app.support_case_handoffs SET decided_at=clock_timestamp(), decision=$2, decision_reason=$3 WHERE id=$1',
    [pending.id, body.decision, body.reason ?? null],
  );
  if (body.decision === 'accept')
    await c.query('UPDATE app.support_cases SET owner_id=$2 WHERE id=$1', [row.id, actor.userId]);
  return {
    id: pending.id,
    action: body.decision === 'accept' ? 'handoff_accepted' : 'handoff_declined',
  };
}
