import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { fail } from '../transport/errors.js';

export type ComparisonKind = 'charge' | 'refund';
export type ComparisonDecision = {
  kind: ComparisonKind;
  decision: 'matched' | 'flagged';
  reason: string;
};
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const from = `FROM app.payment_comparison_sources s
  LEFT JOIN app.payment_comparison_decisions d ON (d.kind,d.source_id,d.evidence_hash)=(s.kind,s.id,s.evidence_hash)
  JOIN app.users u ON u.id=s.user_id`;
const select = `SELECT s.*,u.display_name,coalesce(d.decision,'open') AS status,d.reason,
  to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time ${from}`;
const amount = (value: number | null) =>
  value === null ? null : { currency: 'GHS' as const, amountMinor: value };
function view(r: Record<string, any>) {
  return {
    id: r.id,
    kind: r.kind,
    purchaseId: r.purchase_id,
    riderId: r.user_id,
    riderName: r.display_name,
    recordedAmount: amount(r.app_amount),
    providerAmount: amount(r.provider_amount),
    differenceMinor:
      r.app_amount === null || r.provider_amount === null ? null : r.app_amount - r.provider_amount,
    paymentReference: r.payment_reference,
    providerReference: r.provider_reference,
    paymentStatus: r.payment_status,
    environment: r.environment,
    status: r.status,
    reason: r.reason,
    createdAt: r.created_at.toISOString(),
    editToken: '"' + r.evidence_hash + ':' + r.status + '"',
  };
}
export async function comparisonPage(
  c: PoolClient,
  status: string,
  oldest: boolean,
  limit: number,
  after: { time: string; id: string } | null,
  riderId?: string,
) {
  if (riderId && !uuid.test(riderId)) fail(400, 'invalid_query', 'Invalid account.');
  const op = oldest ? '>' : '<',
    order = oldest ? 'ASC' : 'DESC';
  const result = await c.query(
    `${select}
    WHERE coalesce(d.decision,'open')=$1 AND ($2::timestamptz IS NULL OR (s.created_at,s.id)${op}($2::timestamptz,$3::uuid))
    AND ($5::uuid IS NULL OR s.user_id=$5)
    ORDER BY s.created_at ${order},s.id ${order} LIMIT $4`,
    [status, after?.time ?? null, after?.id ?? null, limit + 1, riderId ?? null],
  );
  const page = result.rows.slice(0, limit);
  return { items: page.map(view), last: result.rows.length > limit ? page.at(-1) : null };
}
export async function getComparison(c: PoolClient, id: string, kind: string) {
  if (!uuid.test(id) || !['charge', 'refund'].includes(kind))
    fail(404, 'not_found', 'Payment comparison not found.');
  const row = (await c.query(`${select} WHERE s.id=$1 AND s.kind=$2`, [id, kind])).rows[0];
  if (!row) fail(404, 'not_found', 'Payment comparison not found.');
  return view(row);
}
export async function recordComparison(
  c: PoolClient,
  actor: string,
  id: string,
  body: ComparisonDecision,
  key: string,
  token?: string,
) {
  const reason = body.reason?.trim();
  if (
    !reason ||
    reason.length > 500 ||
    !key ||
    key.length > 128 ||
    !['matched', 'flagged'].includes(body.decision)
  )
    fail(400, 'invalid_request', 'Choose a decision and give a reason.');
  if (!token) fail(428, 'precondition_required', 'An edit token is required.');
  if (!uuid.test(id) || !['charge', 'refund'].includes(body.kind))
    fail(404, 'not_found', 'Payment comparison not found.');
  const keyHash = hash(key),
    inputHash = hash(JSON.stringify([body.kind, id.toLowerCase(), body.decision, reason, token]));
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [actor + keyHash]);
  const old = (
    await c.query(
      'SELECT input_hash, decision, reason FROM app.payment_comparison_decisions WHERE actor_id=$1 AND key_hash=$2',
      [actor, keyHash],
    )
  ).rows[0];
  if (old) {
    if (old.input_hash !== inputHash)
      fail(409, 'idempotency_conflict', 'This request key was used for another decision.');
    return { id, kind: body.kind, decision: old.decision, reason: old.reason };
  }
  // Recovery locks this same attempt before processing collection and refund receipts.
  const attempt = (
    await c.query('SELECT attempt_id FROM app.payment_comparison_sources WHERE kind=$1 AND id=$2', [
      body.kind,
      id,
    ])
  ).rows[0];
  if (!attempt) fail(404, 'not_found', 'Payment comparison not found.');
  await c.query('SELECT id FROM app.payment_attempts WHERE id=$1 FOR UPDATE', [attempt.attempt_id]);
  if (body.kind === 'refund')
    await c.query('SELECT id FROM app.refund_initiations WHERE id=$1 FOR SHARE', [id]);
  const row = await getComparison(c, id, body.kind);
  if (row.editToken !== token || row.status !== 'open')
    fail(412, 'precondition_failed', 'The payment evidence changed. Reload the comparison.');
  if (body.decision === 'matched' && (row.differenceMinor !== 0 || !row.providerReference))
    fail(
      409,
      'evidence_mismatch',
      'Matching requires a verified provider reference and equal recorded amounts.',
    );
  await c
    .query(
      `INSERT INTO app.payment_comparison_decisions
    (kind,source_id,attempt_id,evidence_hash,decision,reason,actor_id,key_hash,input_hash)
    SELECT kind,id,attempt_id,evidence_hash,$3,$4,$5,$6,$7 FROM app.payment_comparison_sources WHERE kind=$1 AND id=$2 AND evidence_hash=$8`,
      [body.kind, id, body.decision, reason, actor, keyHash, inputHash, token.slice(1, 65)],
    )
    .then((result) => {
      if (result.rowCount !== 1)
        fail(412, 'precondition_failed', 'The payment evidence changed. Reload the comparison.');
    });
  return { id, kind: body.kind, decision: body.decision, reason };
}
