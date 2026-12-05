import type { PoolClient } from 'pg';
import type { Actor, Body, Outcome } from './service.js';
import { fail } from './errors.js';

const fields = {
  name: 'name',
  operatingPool: 'operating_pool',
  depot: 'depot',
  recordResponsibility: 'record_responsibility',
  fleetDesk: 'fleet_desk',
  phone: 'contact_phone',
  email: 'contact_email',
  region: 'region',
} as const;
type Field = keyof typeof fields;

export const companyToken = (id: string, version: number) => `"company:${id}:${version}"`;

export async function readFleetCompany(client: PoolClient, id: string): Promise<Outcome> {
  const row = (
    await client.query(
      `SELECT c.*,(SELECT count(*)::int FROM app.vehicles v WHERE v.owner_operator_id=c.id AND v.archived_at IS NULL) AS owned
     FROM app.fleet_operators c WHERE c.id=$1`,
      [id],
    )
  ).rows[0];
  if (!row) fail(404, 'not_found', 'Fleet company not found.');
  const token = companyToken(id, row.version);
  return {
    status: 200,
    headers: { etag: token, 'Cache-Control': 'no-store' },
    body: {
      data: {
        operator: {
          id: row.id,
          name: row.name,
          fleetDesk: row.fleet_desk,
          phone: row.contact_phone,
          email: row.contact_email,
        },
        region: row.region,
        operatingPool: row.operating_pool,
        depot: row.depot,
        recordResponsibility: row.record_responsibility,
        recordedVehicles: row.owned,
        editToken: token,
      },
    },
  };
}

export function normalizeCompanyEdit(body: Body): Body {
  const result: Body = {};
  if (Object.keys(body).some((key) => !Object.hasOwn(fields, key)))
    fail(400, 'invalid_field', 'Unknown company detail.');
  for (const key of Object.keys(fields) as Field[]) {
    if (!Object.hasOwn(body, key)) continue;
    const value = body[key];
    const limit =
      key === 'recordResponsibility' ? 500 : key === 'email' ? 254 : key === 'phone' ? 64 : 200;
    if (value === null && key !== 'name') {
      result[key] = null;
      continue;
    }
    if (typeof value !== 'string' || !value.trim() || value.trim().length > limit)
      fail(400, 'invalid_field', 'Supply a valid ' + key + ' value.');
    result[key] = value.trim();
  }
  if (!Object.keys(result).length) fail(400, 'empty_edit', 'Change at least one company detail.');
  return result;
}

export async function updateFleetCompany(
  client: PoolClient,
  actor: Actor,
  id: string,
  body: Body,
  commandId: string,
): Promise<Outcome> {
  const row = (await client.query('SELECT * FROM app.fleet_operators WHERE id=$1 FOR UPDATE', [id]))
    .rows[0];
  if (!row) fail(404, 'not_found', 'Fleet company not found.');
  const changed = (Object.keys(body) as Field[]).filter((k) => row[fields[k]] !== body[k]);
  if (changed.length) {
    // Column names come only from the fixed field map. Ownership and dispatch have separate write paths.
    const assignments = changed.map((key, i) => fields[key] + '=$' + (i + 2));
    const saved = await client.query(
      `UPDATE app.fleet_operators SET ${assignments.join(',')},version=version+1 WHERE id=$1 RETURNING version`,
      [id, ...changed.map((key) => body[key])],
    );
    await client.query(
      'INSERT INTO app.fleet_company_events(company_id,actor_user_id,command_id,changed_fields,version) VALUES ($1,$2,$3,$4,$5)',
      [id, actor.userId, commandId, changed, saved.rows[0].version],
    );
  }
  return readFleetCompany(client, id);
}
