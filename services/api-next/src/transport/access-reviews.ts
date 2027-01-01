import type { PoolClient } from 'pg';
import type { Actor, Body, Outcome } from './service.js';
import { requireRecentPasskey, requireSuperadmin } from '../auth/ops-team.js';
import type { CatalogCommand } from './catalog.js';
import { fail } from './errors.js';

const financeScope = 'export_payment_summaries';
const routeScopes = ['edit_route_drafts', 'publish_routes'] as const;
type RouteScope = (typeof routeScopes)[number];
type AccessScope = typeof financeScope | RouteScope;

export const isAccessScope = (value: unknown): value is AccessScope =>
  value === financeScope || routeScopes.some((scope) => value === scope);

const instant = (date: Date | null) => date?.toISOString() ?? null;
const activeStaff = "role='admin' AND deleted_at IS NULL AND NOT ops_invite_pending";
const scopeLocks = (c: PoolClient, id: string, scope: AccessScope) =>
  c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`access-review:${id}:${scope}`]);
const summaryRows = `SELECT r.*,a.display_name AS requester_name,b.display_name AS reviewer_name,
   b.is_superadmin AND b.role='admin' AND b.deleted_at IS NULL AND NOT b.ops_invite_pending AS reviewer_active,
   CASE WHEN a.role<>'admin' OR a.deleted_at IS NOT NULL OR a.ops_invite_pending THEN 'none'
        WHEN a.is_superadmin THEN 'superadmin' WHEN authority.id IS NOT NULL THEN 'granted' ELSE 'none' END AS effective_access,
   CASE WHEN a.role='admin' AND a.deleted_at IS NULL AND NOT a.ops_invite_pending AND NOT a.is_superadmin THEN authority.expires_at END AS effective_end,
   d.reviewer_id AS signed_by,d.created_at AS signed_at,d.reason AS decision_reason,d.note,d.grant_id
  FROM app.ops_access_reviews r JOIN app.users a ON a.id=r.requester_id JOIN app.users b ON b.id=r.reviewer_id
  LEFT JOIN app.ops_access_decisions d ON d.review_id=r.id
  LEFT JOIN LATERAL (SELECT id,expires_at FROM app.ops_access_grants g WHERE g.user_id=r.requester_id AND g.scope=r.scope
    AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()) ORDER BY g.created_at DESC,g.id DESC LIMIT 1) authority ON true`;

function view(row: Record<string, any>, actor: Actor): Body {
  const reviewer = { id: row.reviewer_id, name: row.reviewer_name };
  return {
    id: row.id,
    scope: row.scope,
    kind: row.kind,
    requester: { id: row.requester_id, name: row.requester_name },
    reviewer,
    effectiveAccess: row.effective_access,
    effectiveExpiresAt: instant(row.effective_end),
    requestReason: row.request_reason,
    createdAt: instant(row.created_at),
    requestedExpiresAt: instant(row.requested_expires_at),
    priorGrantId: row.prior_grant_id,
    priorExpiresAt: instant(row.prior_expires_at),
    state: row.state,
    canDecide: row.state === 'pending' && row.reviewer_active && row.reviewer_id === actor.userId,
    decision: row.signed_by
      ? {
          by: reviewer,
          at: instant(row.signed_at),
          reason: row.decision_reason,
          note: row.note,
          grantId: row.grant_id,
        }
      : null,
  };
}

export async function getAccessReview(c: PoolClient, actor: Actor, id: string) {
  const result = await c.query(
    `${summaryRows} WHERE r.id=$1 AND $2 IN (r.requester_id,r.reviewer_id)`,
    [id, actor.userId],
  );
  if (!result.rowCount) fail(404, 'not_found', 'Access review not found.');
  return view(result.rows[0], actor);
}
export async function accessReviewPage(
  c: PoolClient,
  actor: Actor,
  limit: number,
  cursor: { time: string; id: string } | null,
) {
  const result = await c.query(
    `SELECT t.*,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time FROM (
    ${summaryRows} WHERE $1 IN (r.requester_id,r.reviewer_id) AND
    ($2::timestamptz IS NULL OR (r.created_at,r.id)<($2::timestamptz,$3::uuid))
   ) t ORDER BY created_at DESC,id DESC LIMIT $4`,
    [actor.userId, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
  );
  return result.rows.map((row) => ({
    id: row.id as string,
    cursor_time: row.cursor_time as string,
    data: view(row, actor),
  }));
}

async function currentGrant(c: PoolClient, userId: string, scope: AccessScope) {
  return (
    await c.query(
      `SELECT id,expires_at,latest_review_id FROM app.ops_access_grants
    WHERE user_id=$1 AND scope=$2 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp())
    ORDER BY created_at DESC,id DESC LIMIT 1 FOR SHARE`,
      [userId, scope],
    )
  ).rows[0];
}
export async function accessOptions(c: PoolClient, actor: Actor): Promise<Body> {
  const me = (
    await c.query(`SELECT is_superadmin FROM app.users WHERE id=$1 AND ${activeStaff}`, [
      actor.userId,
    ])
  ).rows[0];
  if (!me) fail(403, 'forbidden', 'An active staff account is required.');
  const grant = await currentGrant(c, actor.userId, financeScope);
  const grants = (
    await c.query(
      `SELECT DISTINCT ON (scope) scope,id,expires_at FROM app.ops_access_grants WHERE user_id=$1
     AND scope=ANY($2::text[]) AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp())
     ORDER BY scope,created_at DESC,id DESC`,
      [actor.userId, routeScopes],
    )
  ).rows;
  const reviewers = (
    await c.query(
      `SELECT id,display_name AS name FROM app.users WHERE id<>$1 AND is_superadmin AND ${activeStaff}
    ORDER BY display_name NULLS LAST,id`,
      [actor.userId],
    )
  ).rows;
  const pending = (
    await c.query(
      "SELECT count(*)::int AS count FROM app.ops_access_reviews WHERE state='pending' AND $1 IN (requester_id,reviewer_id)",
      [actor.userId],
    )
  ).rows[0].count;
  return {
    scope: financeScope,
    routePermissions: routeScopes.map((scope) => {
      const grant = me.is_superadmin ? undefined : grants.find((row) => row.scope === scope);
      return {
        scope,
        currentAccess: me.is_superadmin || grant ? 'granted' : 'none',
        grantId: grant?.id ?? null,
        expiresAt: instant(grant?.expires_at ?? null),
      };
    }),
    visiblePendingCount: pending,
    reviewers,
    currentAccess: me.is_superadmin ? 'superadmin' : grant ? 'granted' : 'none',
    grantId: grant?.id ?? null,
    expiresAt: instant(grant?.expires_at ?? null),
  };
}

export async function createAccessReview(
  c: PoolClient,
  actor: Actor,
  input: Body,
): Promise<Outcome> {
  const reviewer = input.reviewerId as string;
  if (reviewer === actor.userId)
    fail(409, 'independent_reviewer_required', 'Select an independent reviewer.');
  const scope = input.scope as AccessScope;
  await scopeLocks(c, actor.userId, scope);
  const me = (
    await c.query(`SELECT is_superadmin FROM app.users WHERE id=$1 AND ${activeStaff} FOR SHARE`, [
      actor.userId,
    ])
  ).rows[0];
  if (!me) fail(403, 'forbidden', 'An active staff account is required.');
  if (me.is_superadmin)
    fail(409, 'already_authorized', 'Your superadmin role already includes this permission.');
  const reviewerRow = await c.query(
    `SELECT id FROM app.users WHERE id=$1 AND is_superadmin AND ${activeStaff} FOR SHARE`,
    [reviewer],
  );
  if (!reviewerRow.rowCount)
    fail(409, 'reviewer_ineligible', 'Choose a current superadmin reviewer.');
  const grant = await currentGrant(c, actor.userId, scope);
  if (
    input.kind === 'request'
      ? grant || input.priorGrantId !== null
      : !grant || input.priorGrantId !== grant.id
  )
    fail(409, 'access_changed', 'Refresh the existing grant before requesting access.');
  const reason = (input.reason as string).trim();
  if (!reason) fail(400, 'reason_required', 'Give a reason for this request.');
  const end = input.expiresAt as string | null;
  if (
    end &&
    !(await c.query('SELECT $1::timestamptz>clock_timestamp() AS future', [end])).rows[0].future
  )
    fail(409, 'expiry_passed', 'The requested expiry has passed.');
  if (input.kind === 'renewal' && end && (!grant.expires_at || new Date(end) < grant.expires_at))
    fail(409, 'shorter_renewal', 'The renewal must retain or extend the current expiry.');
  const saved = await c.query(
    `INSERT INTO app.ops_access_reviews(requester_id,reviewer_id,kind,scope,request_reason,
    requested_expires_at,prior_grant_id,prior_expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (requester_id,scope) WHERE state='pending' DO NOTHING RETURNING id`,
    [
      actor.userId,
      reviewer,
      input.kind,
      scope,
      reason,
      end,
      grant?.id ?? null,
      grant?.expires_at ?? null,
    ],
  );
  if (!saved.rowCount)
    fail(409, 'pending_access_review', 'A review for this permission is already pending.');
  return {
    status: 201,
    headers: { 'Cache-Control': 'no-store' },
    body: { data: await getAccessReview(c, actor, saved.rows[0].id) },
  };
}

export async function lockAccessDecision(c: PoolClient, actor: Actor, id: string) {
  const row = (
    await c.query(
      'SELECT * FROM app.ops_access_reviews WHERE id=$1 AND reviewer_id=$2 FOR UPDATE',
      [id, actor.userId],
    )
  ).rows[0];
  if (!row) fail(404, 'not_found', 'Assigned access review not found.');
  await requireSuperadmin(c, actor);
  await requireRecentPasskey(c, actor, { existingCredential: true });
  return row;
}
export async function decideAccessReview(
  c: PoolClient,
  actor: Actor,
  r: Record<string, any>,
  body: Body,
): Promise<Outcome> {
  if (r.state !== 'pending') fail(409, 'review_decided', 'This review already has a decision.');
  const approve = body.decision === 'approve';
  const reasons = approve
    ? ['job_responsibility', 'temporary_cover', 'scheduled_renewal']
    : ['unnecessary_access', 'insufficient_justification', 'duplicate_request'];
  if (!reasons.includes(body.reason as string))
    fail(400, 'invalid_decision_reason', 'Choose a reason for the selected decision.');
  const note = typeof body.note === 'string' ? body.note.trim() : null;
  if (body.note !== undefined && !note) fail(400, 'invalid_note', 'Enter a note or omit it.');
  await scopeLocks(c, r.requester_id, r.scope);
  let grantId: string | null = null;
  if (approve) {
    const subject = (
      await c.query(
        `SELECT is_superadmin FROM app.users WHERE id=$1 AND ${activeStaff} FOR SHARE`,
        [r.requester_id],
      )
    ).rows[0];
    if (!subject || subject.is_superadmin)
      fail(409, 'access_changed', 'The requested access is no longer applicable.');
    const grant = await currentGrant(c, r.requester_id, r.scope);
    if (
      r.kind === 'request'
        ? !!grant
        : !grant ||
          grant.id !== r.prior_grant_id ||
          instant(grant.expires_at) !== instant(r.prior_expires_at)
    )
      fail(409, 'access_changed', 'The prior grant has changed or expired.');
    const stillFuture = (
      await c.query(
        'SELECT $1::timestamptz IS NULL OR $1::timestamptz>clock_timestamp() AS future',
        [r.requested_expires_at],
      )
    ).rows[0].future;
    if (!stillFuture) fail(409, 'expiry_passed', 'The requested expiry has passed.');
    if (grant) {
      await c.query(
        'UPDATE app.ops_access_grants SET expires_at=$2,latest_review_id=$3 WHERE id=$1',
        [grant.id, r.requested_expires_at, r.id],
      );
      grantId = grant.id;
    } else {
      grantId = (
        await c.query(
          'INSERT INTO app.ops_access_grants(user_id,scope,latest_review_id,expires_at) VALUES ($1,$2,$3,$4) RETURNING id',
          [r.requester_id, r.scope, r.id, r.requested_expires_at],
        )
      ).rows[0].id;
    }
  }
  await c.query(
    'INSERT INTO app.ops_access_decisions(review_id,reviewer_id,decision,reason,note,grant_id) VALUES($1,$2,$3,$4,$5,$6)',
    [r.id, actor.userId, body.decision, body.reason, note, grantId],
  );
  await c.query('UPDATE app.ops_access_reviews SET state=$2 WHERE id=$1', [
    r.id,
    approve ? 'approved' : 'declined',
  ]);
  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: { data: await getAccessReview(c, actor, r.id) },
  };
}

export async function requirePaymentExport(c: PoolClient, actor: Actor) {
  const me = (
    await c.query(`SELECT is_superadmin FROM app.users WHERE id=$1 AND ${activeStaff} FOR SHARE`, [
      actor.userId,
    ])
  ).rows[0];
  if (!me || (!me.is_superadmin && !(await currentGrant(c, actor.userId, financeScope))))
    fail(403, 'export_access_required', 'Payment summary export access is required.');
}

type RouteAction = CatalogCommand | 'addSchedulePeriod';
const routePermissions = {
  createRoute: 'edit_route_drafts',
  createStop: 'edit_route_drafts',
  createPattern: 'edit_route_drafts',
  saveRouteDraftCheckpoint: 'edit_route_drafts',
  createPatternVersion: 'edit_route_drafts',
  updateRoute: 'publish_routes',
  updateStop: 'publish_routes',
  publishPatternVersion: 'publish_routes',
  addSchedulePeriod: 'publish_routes',
} as const satisfies Record<RouteAction, RouteScope>;

export async function requireRoutePermission(c: PoolClient, actor: Actor, operation: RouteAction) {
  // Recheck under lock on every command, including idempotent retries.
  const staff = (
    await c.query(`SELECT is_superadmin FROM app.users WHERE id=$1 AND ${activeStaff} FOR SHARE`, [
      actor.userId,
    ])
  ).rows[0];
  if (staff?.is_superadmin) return 'superadmin' as const;
  const scope = routePermissions[operation];
  if (!staff || !(await currentGrant(c, actor.userId, scope)))
    fail(
      403,
      'route_permission_required',
      scope === 'edit_route_drafts'
        ? 'Permission to edit route drafts is required.'
        : 'Permission to publish route changes is required.',
    );
  return 'grant' as const;
}
