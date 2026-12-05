import type { PoolClient, QueryResultRow } from 'pg';
import type { Actor, Body, Outcome, Dependencies } from './service.js';
import {
  activeSupportStaff,
  retirePendingHandoff,
  writeSupportHandoff,
} from './support-handoffs.js';
import { listCaseCalls, normalizeSupportCall, recordSupportCall } from './support-calls.js';
import { handleSupportReopening, lastCaseLifecycle } from './support-reopening.js';
import { fail } from './errors.js';
import { fleetId, incidentText } from './fleet.js';

export const supportCommands = [
  'createOpsSupportCase',
  'claimOpsSupportCase',
  'escalateOpsSupportCase',
  'reviewOpsSupportEscalation',
  'closeOpsSupportCase',
  'reopenOpsSupportCase',
  'requestOpsSupportReopenReview',
  'decideOpsSupportReopenReview',
  'recordOpsSupportCall',
  'recordOpsSupportReplyTurn',
  'requestOpsSupportHandoff',
  'decideOpsSupportHandoff',
] as const;
export const supportReads = [
  'listOpsSupportCases',
  'listOpsSupportCalls',
  'listOpsSupportSupervisors',
  'listOpsSupportHandoffRecipients',
  'listOpsSupportHistory',
] as const;
export type SupportCommand = (typeof supportCommands)[number];
export type SupportRead = (typeof supportReads)[number];

const caseToken = (row: QueryResultRow) => `"support-case:${row.id}:${row.version}"`;

function reportText(value: unknown, field: string, max = 2000) {
  const s = incidentText(value, field);
  if (!s || s.length > max)
    fail(400, 'invalid_case_field', `Enter a ${field} of up to ${max} characters.`);
  return s;
}
function casePriority(value: unknown) {
  if (value !== 'normal' && value !== 'high' && value !== 'urgent')
    fail(400, 'invalid_case_priority', 'Select a case priority.');
  return value;
}
export function normalizeSupport(op: SupportCommand, input: Body): Body {
  if (op === 'recordOpsSupportReplyTurn') {
    const nextReply = input.nextReply;
    if (nextReply !== 'participant' && nextReply !== 'staff' && nextReply !== 'none')
      fail(400, 'invalid_next_reply', 'Select who owes the next reply.');
    return { nextReply };
  }
  if (op === 'recordOpsSupportCall') return normalizeSupportCall(input);
  if (op === 'createOpsSupportCase') {
    if (
      !['account_booking', 'journey', 'payment', 'access', 'other'].includes(String(input.category))
    )
      fail(400, 'invalid_case_category', 'Select a case category.');
    return {
      personId: fleetId(input.personId),
      routeId: input.routeId == null ? null : fleetId(input.routeId),
      relatedCaseId: input.relatedCaseId == null ? null : fleetId(input.relatedCaseId),
      subject: reportText(input.subject, 'subject', 160),
      category: input.category!,
      priority: casePriority(input.priority),
      description: reportText(input.description, 'description'),
    };
  }
  if (op === 'escalateOpsSupportCase')
    return {
      supervisorId: fleetId(input.supervisorId),
      priority: casePriority(input.priority),
      reason: reportText(input.reason, 'reason'),
    };
  if (op === 'requestOpsSupportHandoff')
    return {
      recipientId: fleetId(input.recipientId),
      reason: reportText(input.reason, 'handoff reason'),
    };
  if (op === 'decideOpsSupportHandoff') {
    if (input.decision !== 'accept' && input.decision !== 'decline')
      fail(400, 'invalid_handoff_decision', 'Accept or decline the handoff.');
    if (input.decision === 'accept' && input.reason !== undefined)
      fail(400, 'invalid_handoff_reason', 'A decline reason applies only to a declined handoff.');
    return {
      handoffId: fleetId(input.handoffId),
      decision: input.decision,
      ...(input.decision === 'decline'
        ? { reason: reportText(input.reason, 'decline reason') }
        : {}),
    };
  }
  if (op === 'reviewOpsSupportEscalation') return { escalationId: fleetId(input.escalationId) };
  if (op === 'reopenOpsSupportCase' || op === 'requestOpsSupportReopenReview') {
    const proposal = {
      reason: reportText(input.reason, 'reopening reason'),
      ...(input.details === undefined
        ? {}
        : { details: reportText(input.details, 'reopening details') }),
    };
    return op === 'requestOpsSupportReopenReview'
      ? {
          ...proposal,
          reviewReason: reportText(input.reviewReason, 'review reason'),
          supervisorId: fleetId(input.supervisorId),
        }
      : proposal;
  }
  if (op === 'decideOpsSupportReopenReview') {
    if (input.decision !== 'approve' && input.decision !== 'decline')
      fail(400, 'invalid_review_decision', 'Approve or decline this reopening request.');
    if (input.decision === 'approve' && input.reason !== undefined)
      fail(400, 'invalid_review_reason', 'A decline reason applies only to a declined request.');
    return {
      reviewId: fleetId(input.reviewId),
      decision: input.decision,
      ...(input.decision === 'decline'
        ? { reason: reportText(input.reason, 'decline reason') }
        : {}),
    };
  }
  if (op === 'closeOpsSupportCase') return { reason: reportText(input.reason, 'resolution') };
  return {};
}
export async function lockSupportCase(c: PoolClient, id: string) {
  const row = (
    await c.query(
      'SELECT * FROM app.support_cases WHERE id=$1 AND person_id IS NOT NULL FOR UPDATE',
      [id],
    )
  ).rows[0];
  if (!row) fail(404, 'not_found', 'This support case is unavailable.');
  return row;
}
export function checkSupportVersion(row: QueryResultRow, token?: string) {
  if (!token) fail(428, 'precondition_required', 'Supply the case edit token.');
  if (token !== caseToken(row))
    fail(412, 'case_changed', 'The case has changed. Reload it before confirming.');
}

export async function writeSupportCase(
  c: PoolClient,
  actor: Actor,
  op: SupportCommand,
  row: QueryResultRow | null,
  body: Body,
  cmd: string,
  keys: Pick<Dependencies, 'cursorSecret' | 'supportPhoneKey'>,
): Promise<Outcome> {
  let caseId: string,
    version: number,
    reviewId: string | null = null,
    handoffId: string | null = null,
    escalationId: string | null = null,
    action: string;
  if (op === 'createOpsSupportCase') {
    if (
      !(
        await c.query(
          "SELECT id FROM app.users WHERE id=$1 AND role IN ('commuter','driver') AND deleted_at IS NULL FOR UPDATE",
          [body.personId],
        )
      ).rowCount
    )
      fail(404, 'case_person_unavailable', 'Select an active rider or driver.');
    if (
      body.routeId &&
      !(
        await c.query('SELECT id FROM app.routes WHERE id=$1 AND archived_at IS NULL FOR SHARE', [
          body.routeId,
        ])
      ).rowCount
    )
      fail(409, 'case_route_unavailable', 'Select a current route.');
    const related = (
      await c.query(
        'SELECT id FROM app.support_cases WHERE person_id=$1 AND closed_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 1',
        [body.personId],
      )
    ).rows[0];
    if ((related?.id ?? null) !== body.relatedCaseId)
      fail(
        409,
        'related_case_changed',
        'Review the latest open case for this person before creating a separate case.',
      );
    const created = (
      await c.query(
        `INSERT INTO app.support_cases(person_id,route_id,subject,category,priority,description,related_case_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,version`,
        [
          body.personId,
          body.routeId,
          body.subject,
          body.category,
          body.priority,
          body.description,
          body.relatedCaseId,
        ],
      )
    ).rows[0];
    caseId = created.id;
    version = created.version;
    action = 'created';
  } else {
    if (!row) fail(404, 'not_found', 'Support case not found.');
    const reopening =
      op === 'reopenOpsSupportCase' ||
      op === 'requestOpsSupportReopenReview' ||
      op === 'decideOpsSupportReopenReview';
    if (row.closed_at && !reopening) fail(409, 'case_closed', 'This support case is closed.');
    caseId = row.id;
    if (reopening) {
      const result = await handleSupportReopening(c, actor, op, row, body, cmd);
      action = result.action;
      reviewId = result.reviewId;
    } else if (op === 'recordOpsSupportReplyTurn') {
      if (row.owner_id !== actor.userId)
        fail(403, 'case_owner_required', 'Only the current case owner can record the next reply.');
      if (row.next_reply === body.nextReply)
        fail(409, 'reply_unchanged', 'This reply status is already recorded.');
      await c.query('UPDATE app.support_cases SET next_reply=$2 WHERE id=$1', [
        caseId,
        body.nextReply,
      ]);
      action = 'reply_' + body.nextReply;
    } else if (op === 'recordOpsSupportCall') {
      await recordSupportCall(c, actor, row, body, cmd, keys);
      action = 'call_recorded';
    } else if (op === 'requestOpsSupportHandoff' || op === 'decideOpsSupportHandoff') {
      const result = await writeSupportHandoff(c, actor, op, row, body);
      action = result.action;
      handoffId = result.id;
    } else if (op === 'claimOpsSupportCase') {
      if (
        row.owner_id &&
        (
          await c.query(
            `SELECT id FROM app.users WHERE id=$1 AND ${activeSupportStaff} FOR SHARE`,
            [row.owner_id],
          )
        ).rowCount
      )
        fail(409, 'case_owned', 'This support case already has an active owner.');
      if (row.owner_id) await retirePendingHandoff(c, caseId, true);
      await c.query('UPDATE app.support_cases SET owner_id=$2 WHERE id=$1', [caseId, actor.userId]);
      action = 'claimed';
    } else {
      const pending = (
        await c.query(
          `SELECT * FROM app.support_case_escalations WHERE case_id=$1
        AND reviewed_at IS NULL AND superseded_at IS NULL FOR UPDATE`,
          [caseId],
        )
      ).rows[0];
      if (op === 'reviewOpsSupportEscalation') {
        if (!pending || pending.id !== body.escalationId)
          fail(409, 'review_changed', 'The selected escalation is no longer pending.');
        if (
          pending.supervisor_id !== actor.userId ||
          !(
            await c.query(
              `SELECT id FROM app.users WHERE id=$1 AND ${activeSupportStaff} AND is_superadmin FOR SHARE`,
              [actor.userId],
            )
          ).rowCount
        )
          fail(
            403,
            'review_recipient_required',
            'Only the assigned support supervisor can acknowledge this review.',
          );
        escalationId = pending.id;
        action = 'reviewed';
        await c.query(
          'UPDATE app.support_case_escalations SET reviewed_at=clock_timestamp() WHERE id=$1',
          [escalationId],
        );
      } else {
        if (row.owner_id !== actor.userId)
          fail(403, 'case_owner_required', 'The current case owner must confirm this action.');
        if (op === 'closeOpsSupportCase') {
          if (pending)
            fail(
              409,
              'case_awaiting_review',
              'Complete the pending supervisor review before closing the case.',
            );
          await retirePendingHandoff(c, caseId);
          await c.query(
            'UPDATE app.support_cases SET closed_at=clock_timestamp(),closure_note=$2,next_reply=NULL WHERE id=$1',
            [caseId, body.reason],
          );
          action = 'closed';
        } else {
          if (body.supervisorId === actor.userId)
            fail(
              409,
              'separate_supervisor_required',
              'Select another supervisor to review this case.',
            );
          if (
            !(
              await c.query(
                `SELECT id FROM app.users WHERE id=$1 AND ${activeSupportStaff} AND is_superadmin FOR SHARE`,
                [body.supervisorId],
              )
            ).rowCount
          )
            fail(409, 'supervisor_unavailable', 'The selected supervisor is no longer available.');
          if (pending) {
            if (
              (
                await c.query(
                  `SELECT id FROM app.users WHERE id=$1 AND ${activeSupportStaff} AND is_superadmin FOR SHARE`,
                  [pending.supervisor_id],
                )
              ).rowCount
            )
              fail(409, 'review_pending', 'A supervisor is already reviewing this case.');
            await c.query(
              'UPDATE app.support_case_escalations SET superseded_at=clock_timestamp() WHERE id=$1',
              [pending.id],
            );
          }
          const inserted = await c.query(
            `INSERT INTO app.support_case_escalations(case_id,supervisor_id,priority,reason)
            VALUES ($1,$2,$3,$4) RETURNING id`,
            [caseId, body.supervisorId, body.priority, body.reason],
          );
          escalationId = inserted.rows[0].id;
          action = 'escalated';
        }
      }
    }
    version = (
      await c.query(
        'UPDATE app.support_cases SET version=version+1 WHERE id=$1 RETURNING version',
        [caseId],
      )
    ).rows[0].version;
  }
  await c.query(
    `INSERT INTO app.support_case_events(case_id,actor_user_id,command_id,action,escalation_id,case_version,handoff_id,reopen_review_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [caseId, actor.userId, cmd, action, escalationId, version, handoffId, reviewId],
  );
  const editToken = caseToken({ id: caseId, version });
  return {
    status: op === 'createOpsSupportCase' ? 201 : 200,
    body: { data: { id: caseId, editToken } },
    headers: { etag: editToken },
  };
}

type Cursor = { time: string; id: string } | null;
export async function supportPage(
  c: PoolClient,
  actor: Actor,
  op: SupportRead,
  target: string | undefined,
  limit: number,
  after: Cursor,
) {
  const params = [after?.time ?? null, after?.id ?? null, limit + 1];
  if (op === 'listOpsSupportCalls') return listCaseCalls(c, target!, params);
  if (op === 'listOpsSupportSupervisors' || op === 'listOpsSupportHandoffRecipients') {
    const rows = (
      await c.query(
        `SELECT id,display_name, to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM app.users WHERE ${activeSupportStaff} AND ($5::boolean=false OR is_superadmin) AND id<>$4
      AND ($1::timestamptz IS NULL OR (created_at,id)<($1::timestamptz,$2::uuid)) ORDER BY created_at DESC,id DESC LIMIT $3`,
        [...params, actor.userId, op === 'listOpsSupportSupervisors'],
      )
    ).rows;
    return rows.map((r) => ({
      id: r.id,
      cursor_time: r.cursor_time,
      data: { id: r.id, name: r.display_name || null },
    }));
  }
  if (op === 'listOpsSupportHistory') {
    if (
      !(
        await c.query('SELECT id FROM app.support_cases WHERE id=$1 AND person_id IS NOT NULL', [
          target,
        ])
      ).rowCount
    )
      fail(404, 'not_found', 'Support case not found.');
    const rows = (
      await c.query(
        `SELECT e.id,e.action,e.actor_user_id,u.display_name,e.created_at,
      to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,
      coalesce(s.supervisor_id,rv.supervisor_id) AS supervisor_id,coalesce(su.display_name,sv.display_name) AS supervisor,s.priority,CASE e.action
      WHEN 'reopen_review_requested' THEN rv.reopen_reason WHEN 'reopen_review_declined' THEN rv.decision_reason WHEN 'reopened' THEN ro.reopen_reason WHEN 'closed' THEN
        CASE WHEN oc.command_id IS NOT NULL THEN oc.previous_resolution WHEN sc.closed_at IS NOT NULL AND e.case_version=lc.case_version AND lc.action='closed' THEN sc.closure_note END
      WHEN 'handoff_requested' THEN h.reason WHEN 'handoff_declined' THEN h.decision_reason ELSE s.reason END AS reason,
      coalesce(s.superseded_at,h.superseded_at,rv.superseded_at) AS superseded_at,rv.id AS reopen_review_id,rv.review_reason,coalesce(ro.details,rv.details) AS reopen_details,h.id AS handoff_id,h.recipient_id,hu.display_name AS recipient,ro.previous_closed_at,ro.previous_resolution,ro.previous_owner_id,po.display_name AS previous_owner
      FROM app.support_case_events e JOIN app.users u ON u.id=e.actor_user_id JOIN app.support_cases sc ON sc.id=e.case_id AND sc.person_id IS NOT NULL
      LEFT JOIN app.support_case_escalations s ON s.id=e.escalation_id LEFT JOIN app.users su ON su.id=s.supervisor_id
      LEFT JOIN app.support_case_handoffs h ON h.id=e.handoff_id LEFT JOIN app.users hu ON hu.id=h.recipient_id
      LEFT JOIN app.support_case_reopenings ro ON ro.command_id=e.command_id AND ro.case_id=e.case_id
      LEFT JOIN app.support_reopen_reviews rv ON rv.id=e.reopen_review_id
      LEFT JOIN app.users sv ON sv.id=rv.supervisor_id
      LEFT JOIN LATERAL (${lastCaseLifecycle}) lc ON true
      LEFT JOIN app.users po ON po.id=ro.previous_owner_id
      LEFT JOIN app.support_case_reopenings oc ON oc.case_id=e.case_id AND oc.closed_case_version=e.case_version
      WHERE e.case_id=$4 AND ($1::timestamptz IS NULL OR (e.created_at,e.id)<($1::timestamptz,$2::uuid))
      ORDER BY e.created_at DESC,e.id DESC LIMIT $3`,
        [...params, target],
      )
    ).rows;
    return rows.map((r) => ({
      id: r.id,
      cursor_time: r.cursor_time,
      data: {
        id: r.id,
        action: r.action,
        reopenReviewId: r.reopen_review_id,
        reopenReviewReason: r.review_reason,
        reopenDetails: r.reopen_details,
        previousClosure: r.previous_closed_at
          ? {
              closedAt: r.previous_closed_at.toISOString(),
              closureNote: r.previous_resolution,
              ownerId: r.previous_owner_id,
              ownerName: r.previous_owner || null,
            }
          : null,
        handoffId: r.handoff_id,
        recipientId: r.recipient_id,
        recipientName: r.recipient || null,
        actorId: r.actor_user_id,
        actorName: r.display_name || null,
        occurredAt: r.created_at.toISOString(),
        supervisorId: r.supervisor_id,
        supervisorName: r.supervisor || null,
        priority: r.priority,
        reason: r.reason,
        superseded: Boolean(r.superseded_at),
      },
    }));
  }
  const rows = (
    await c.query(
      `SELECT sc.*,p.display_name AS person,p.role AS person_role,rt.name AS route_name,o.display_name AS owner,
    (o.role='admin' AND NOT o.ops_invite_pending AND o.deleted_at IS NULL) AS owner_active,
    s.id AS escalation_id,s.priority AS escalation_priority,s.supervisor_id,su.display_name AS supervisor,
    (su.role='admin' AND su.is_superadmin AND NOT su.ops_invite_pending AND su.deleted_at IS NULL) AS recipient_active,
    h.id AS handoff_id,h.requester_id,hr.display_name AS requester,h.recipient_id,ht.display_name AS recipient,
    h.reason,h.decision,h.requested_at,h.decided_at,h.superseded_at,h.decision_reason,
    (ht.role='admin' AND NOT ht.ops_invite_pending AND ht.deleted_at IS NULL) AS handoff_recipient_active,
    app.support_reopen_requires_review(sc.closed_at,statement_timestamp()) AS reopen_requires_review,
    CASE WHEN sc.closed_at IS NULL THEN recent.created_at END AS reopened_at,rv.id AS rv_id,rv.requester_id AS rv_requester,rv.supervisor_id AS rv_supervisor,
    rv.requested_at AS rv_requested,rv.decided_at AS rv_decided,rv.decision AS rv_decision,rv.reopen_reason AS rv_reason,
    rv.details AS rv_details,rv.review_reason AS rv_review_reason,rv.decision_reason AS rv_decision_reason,rs.display_name AS rv_supervisor_name,
    (rs.role='admin' AND rs.is_superadmin AND NOT rs.ops_invite_pending AND rs.deleted_at IS NULL) AS rv_active,rr.display_name AS rv_requester_name,
    to_char(sc.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM app.support_cases sc JOIN app.users p ON p.id=sc.person_id AND p.deleted_at IS NULL LEFT JOIN app.routes rt ON rt.id=sc.route_id
    LEFT JOIN app.users o ON o.id=sc.owner_id LEFT JOIN app.support_case_escalations s ON s.case_id=sc.id AND s.reviewed_at IS NULL AND s.superseded_at IS NULL
    LEFT JOIN LATERAL (SELECT * FROM app.support_case_handoffs WHERE case_id=sc.id ORDER BY requested_at DESC,id DESC LIMIT 1) h ON true
    LEFT JOIN LATERAL (SELECT created_at,command_id FROM app.support_case_events WHERE case_id=sc.id AND action='reopened' ORDER BY case_version DESC LIMIT 1) recent ON true
    LEFT JOIN LATERAL (SELECT * FROM app.support_reopen_reviews WHERE case_id=sc.id AND superseded_at IS NULL
      AND (closure_at=sc.closed_at OR (sc.closed_at IS NULL AND decision_command=recent.command_id))
      ORDER BY requested_at DESC,id DESC LIMIT 1) rv ON true
    LEFT JOIN app.users rs ON rs.id=rv.supervisor_id LEFT JOIN app.users rr ON rr.id=rv.requester_id
    LEFT JOIN app.users hr ON hr.id=h.requester_id LEFT JOIN app.users ht ON ht.id=h.recipient_id
    LEFT JOIN app.users su ON su.id=s.supervisor_id WHERE ($1::timestamptz IS NULL OR (sc.created_at,sc.id)<($1::timestamptz,$2::uuid))
    ORDER BY sc.created_at DESC,sc.id DESC LIMIT $3`,
      params,
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    cursor_time: r.cursor_time,
    data: {
      id: r.id,
      reference: 'INC-' + r.reference,
      subject: r.subject,
      description: r.description,
      category: r.category,
      priority: r.priority,
      personId: r.person_id,
      personName: r.person || null,
      personRole: r.person_role,
      routeId: r.route_id,
      routeName: r.route_name,
      ownerId: r.owner_id,
      ownerName: r.owner || null,
      ownerActive: Boolean(r.owner_active),
      createdAt: r.created_at.toISOString(),
      closedAt: r.closed_at?.toISOString() ?? null,
      closureNote: r.closure_note,
      reopenedAt: r.reopened_at?.toISOString() ?? null,
      nextReply: r.next_reply,
      reopenRequiresReview: r.reopen_requires_review,
      reopenReview: r.rv_id
        ? {
            id: r.rv_id,
            status:
              r.rv_decision === 'approve'
                ? 'approved'
                : r.rv_decision === 'decline'
                  ? 'declined'
                  : 'pending',
            requesterId: r.rv_requester,
            requesterName: r.rv_requester_name || null,
            supervisorId: r.rv_supervisor,
            supervisorName: r.rv_supervisor_name || null,
            recipientActive: Boolean(r.rv_active),
            reason: r.rv_reason,
            details: r.rv_details,
            reviewReason: r.rv_review_reason,
            requestedAt: r.rv_requested.toISOString(),
            decidedAt: r.rv_decided?.toISOString() ?? null,
            decisionReason: r.rv_decision_reason,
          }
        : null,
      editToken: caseToken(r),
      handoff:
        r.handoff_id && !r.superseded_at
          ? {
              id: r.handoff_id,
              requesterId: r.requester_id,
              requesterName: r.requester || null,
              recipientId: r.recipient_id,
              recipientName: r.recipient || null,
              recipientActive: Boolean(r.handoff_recipient_active),
              reason: r.reason,
              requestedAt: r.requested_at.toISOString(),
              decidedAt: r.decided_at?.toISOString() ?? null,
              decisionReason: r.decision_reason,
              status:
                r.decision === 'accept'
                  ? 'accepted'
                  : r.decision === 'decline'
                    ? 'declined'
                    : 'pending',
            }
          : null,
      escalation: r.escalation_id
        ? {
            id: r.escalation_id,
            priority: r.escalation_priority,
            supervisorId: r.supervisor_id,
            supervisorName: r.supervisor || null,
            recipientActive: Boolean(r.recipient_active),
          }
        : null,
    },
  }));
}
