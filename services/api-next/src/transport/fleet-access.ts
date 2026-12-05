import type { PoolClient } from 'pg';
import type { Actor, Body, Outcome } from './service.js';
import { fail } from './errors.js';

export const operatorAssetReads = [
  'getMyFleetSummary',
  'listMyFleetVehicles',
  'listMyFleetRoutes',
] as const;
export function isOperatorAssetRead(operation?: string) {
  return (operatorAssetReads as readonly string[]).includes(operation ?? '');
}
export async function activeCompany(c: PoolClient, userId: string): Promise<string | null> {
  const result = await c.query(
    'SELECT company_id FROM app.fleet_operator_memberships WHERE user_id=$1 AND revoked_at IS NULL FOR SHARE',
    [userId],
  );
  return result.rows[0]?.company_id ?? null;
}
export async function setFleetAccess(
  c: PoolClient,
  actor: Actor,
  company: string,
  body: Body,
  commandId: string,
): Promise<Outcome> {
  const user = (
    await c.query(
      `SELECT u.id,u.role,EXISTS (SELECT 1 FROM app.auth_identities i WHERE i.user_id=u.id AND i.provider='google') AS linked
    FROM app.users u WHERE u.id=$1 AND u.deleted_at IS NULL FOR UPDATE`,
      [body.accountId],
    )
  ).rows[0];
  if (!user || (body.decision === 'grant' && (user.role !== 'commuter' || !user.linked)))
    fail(404, 'account_unavailable', 'Choose an existing account with a linked Google sign-in.');
  const member = (
    await c.query(
      'SELECT company_id,revoked_at FROM app.fleet_operator_memberships WHERE user_id=$1 FOR UPDATE',
      [user.id],
    )
  ).rows[0];
  const active = member && !member.revoked_at;
  if (active && member.company_id !== company)
    fail(409, 'other_company', 'This account already belongs to another company.');
  const granted = body.decision === 'grant';
  const previous = Boolean(active && member.company_id === company);
  if (previous !== granted) {
    if (granted)
      await c.query(
        `INSERT INTO app.fleet_operator_memberships(user_id,company_id) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET company_id=excluded.company_id,granted_at=clock_timestamp(),revoked_at=NULL`,
        [user.id, company],
      );
    else
      await c.query(
        'UPDATE app.fleet_operator_memberships SET revoked_at=clock_timestamp() WHERE user_id=$1 AND company_id=$2',
        [user.id, company],
      );
    await c.query(
      "UPDATE app.auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND issued_for='fleet_operator' AND revoked_at IS NULL",
      [user.id],
    );
    await c.query(
      'INSERT INTO app.fleet_operator_access_events(actor_user_id,subject_id,company_id,decision,command_id) VALUES($1,$2,$3,$4,$5)',
      [actor.userId, user.id, company, body.decision, commandId],
    );
    await c.query('UPDATE app.fleet_operators SET version=version+1 WHERE id=$1', [company]);
  }
  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: { data: { accountId: user.id, companyId: company, granted } },
  };
}

export async function myFleetSummary(c: PoolClient, id: string) {
  const row = (
    await c.query(
      `SELECT f.id,f.name,
    (SELECT count(*)::int FROM app.vehicles v WHERE v.owner_operator_id=f.id AND v.archived_at IS NULL) AS owned,
    (SELECT count(*)::int FROM app.routes r WHERE r.fleet_operator_id=f.id AND r.archived_at IS NULL) AS routes,
    (SELECT count(*)::int FROM app.trips t JOIN app.vehicles v ON v.id=t.vehicle_id WHERE v.owner_operator_id=f.id AND t.status='active') AS running
    FROM app.fleet_operators f WHERE f.id=$1`,
      [id],
    )
  ).rows[0];
  return {
    id: row.id,
    name: row.name,
    ownedVehicles: row.owned,
    operatedRoutes: row.routes,
    activeTrips: row.running,
  };
}
export async function myFleetAssets(
  c: PoolClient,
  company: string,
  vehicles: boolean,
  limit: number,
  cursor: { time: string; id: string } | null,
) {
  const query = vehicles
    ? `SELECT v.id,v.plate AS name,v.label,v.capacity,
    EXISTS(SELECT 1 FROM app.trips t WHERE t.vehicle_id=v.id AND t.status='active') AS running,
    (SELECT min(t.scheduled_at) FROM app.trips t WHERE t.vehicle_id=v.id AND t.status='scheduled' AND t.scheduled_at>now()) AS next,
    v.created_at FROM app.vehicles v WHERE v.owner_operator_id=$1 AND v.archived_at IS NULL`
    : `SELECT r.id,r.name,NULL::text AS label,NULL::int AS capacity,
    EXISTS(SELECT 1 FROM app.trips t JOIN app.route_pattern_versions v ON v.id=t.pattern_version_id JOIN app.route_patterns p ON p.id=v.pattern_id
      WHERE p.route_id=r.id AND t.status='active') AS running,
    (SELECT min(t.scheduled_at) FROM app.trips t JOIN app.route_pattern_versions v ON v.id=t.pattern_version_id JOIN app.route_patterns p ON p.id=v.pattern_id
      WHERE p.route_id=r.id AND t.status='scheduled' AND t.scheduled_at>now()) AS next,
    r.created_at FROM app.routes r WHERE r.fleet_operator_id=$1 AND r.archived_at IS NULL`;
  const rows = (
    await c.query(
      `SELECT a.*,to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time FROM (${query}) a
    WHERE ($2::timestamptz IS NULL OR (a.created_at,a.id)<($2::timestamptz,$3::uuid)) ORDER BY a.created_at DESC,a.id DESC LIMIT $4`,
      [company, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
    )
  ).rows;
  if (vehicles || !rows.length) return rows;
  // Load only this page of the partner's routes. Each occurrence comes from the effective
  // snapshot, so later edits to the shared stop record cannot alter the published sequence.
  const directions = (
    await c.query(
      `SELECT p.route_id,p.direction,
        jsonb_agg(jsonb_build_object('name',s.name,'location',jsonb_build_object(
          'latitude',s.latitude,'longitude',s.longitude)) ORDER BY s.ordinal) AS stops
     FROM app.route_patterns p JOIN app.routes r ON r.id=p.route_id
     JOIN app.route_pattern_versions v ON v.pattern_id=p.id
     JOIN app.route_pattern_stops s ON s.pattern_version_id=v.id
     WHERE p.route_id=ANY($1::uuid[]) AND r.fleet_operator_id=$2 AND r.archived_at IS NULL
       AND v.state<>'draft' AND v.effective_from<=transaction_timestamp()
       AND (v.effective_to IS NULL OR v.effective_to>transaction_timestamp())
     GROUP BY p.route_id,p.id,p.direction ORDER BY p.route_id,p.direction,p.id`,
      [rows.map((row) => row.id), company],
    )
  ).rows;
  return rows.map((row) => ({
    ...row,
    publishedDirections: directions
      .filter((d) => d.route_id === row.id)
      .map((d) => ({ direction: d.direction, stops: d.stops })),
  }));
}
