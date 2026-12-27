/** Read-only reconciliation for a controlled test offer. Never creates a checkout. */
import { pathToFileURL } from 'node:url';
import pg, { type Pool } from 'pg';
import { readMigrations, assertMigrationsCurrent } from '../src/db/migrate.js';
import { assertRuntimeRole } from '../src/runtime/compose.js';
import { stagingDatabase } from '../src/runtime/staging-database.js';

const api = 'https://trotxi-api-staging.onrender.com';
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function input(env: NodeJS.ProcessEnv) {
  const phase = env.VERIFY_PHASE;
  const purchase = env.TEST_PURCHASE_ID ?? '';
  if (phase !== 'preflight' && phase !== 'verify-payment' && phase !== 'verify-payment-and-push')
    throw new Error('Invalid phase');
  if (phase === 'preflight' ? purchase !== '' : !uuid.test(purchase))
    throw new Error('Invalid test purchase selection');
  if (
    env.GITHUB_REF !== 'refs/heads/main' ||
    env.STAGING_URL !== api ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '')
  )
    throw new Error('Invalid staging target');
  return { phase, purchase, commit: env.GITHUB_SHA! };
}

export async function checkDeployment(commit: string, request = fetch) {
  const options = { redirect: 'error' as const, signal: AbortSignal.timeout(90000) };
  const version = await request(api + '/version', options);
  if (!version.ok) throw new Error('Version check failed');
  const body = (await version.json()) as { service?: string; commit?: string };
  if (body.service !== 'trotxi-api-staging' || body.commit !== commit)
    throw new Error('Unexpected deployment');
  const ready = await request(api + '/readyz', options);
  if (!ready.ok || ((await ready.json()) as { status?: string }).status !== 'ok')
    throw new Error('API is not ready');
}

// Only booleans leave PostgreSQL. A verification poll may settle the purchase
// first. It cannot stand in for a collection attributed to a signed webhook.
export async function inspectPurchase(pool: Pool, purchase: string, since: Date) {
  if (!uuid.test(purchase) || !Number.isFinite(since.getTime()))
    throw new Error('Invalid test selection');
  const result = await pool.query<{
    offer: boolean;
    webhook: boolean;
    coverage: boolean;
    push: boolean;
  }>(
    `
    WITH selected AS (
      SELECT p.id,p.state,p.currency,p.price_pesewas,p.cash_due_pesewas,p.offer_terms,p.rides_granted,
             p.user_id,p.offer_id,p.membership_id,o.expires_at,a.id AS application_id,
             a.state AS application_state
        FROM app.purchases p
        JOIN app.standby_offers o ON o.id=p.offer_id AND o.purchase_id=p.id AND o.terms=p.offer_terms
        JOIN app.standby_applications a ON a.id=o.application_id AND a.user_id=p.user_id AND a.route_id=p.route_id
        JOIN app.payment_attempts t ON t.purchase_id=p.id AND t.user_id=p.user_id
       WHERE p.id=$1 AND o.created_at >= $2 AND t.environment='test' AND t.provider='paystack'
         AND (SELECT count(*) FROM app.payment_attempts WHERE purchase_id=p.id)=1
    )
    SELECT
      p.state='fulfilled' AND p.application_state='completed' AND p.currency='GHS'
      AND p.price_pesewas=(p.offer_terms->'price'->>'amountMinor')::int
      AND p.offer_terms->'price'->>'currency'='GHS'
      AND p.rides_granted=(SELECT sum((leg->>'ridesGranted')::int)
        FROM jsonb_array_elements(p.offer_terms->'legs') leg)
      AND EXISTS (SELECT 1 FROM app.rider_notifications n WHERE n.user_id=p.user_id
        AND n.kind='standby_offered' AND n.source_id=p.offer_id
        AND n.target_type='standby' AND n.target_id=p.application_id) AS offer,
      EXISTS (
        SELECT 1 FROM app.payment_attempts t
          JOIN app.payment_collections c ON c.attempt_id=t.id AND c.purchase_id=p.id
            AND c.user_id=p.user_id AND c.provider_transaction_id=t.provider_transaction_id
          JOIN app.payment_events e ON e.id=c.event_id AND e.purchase_id=p.id
         WHERE t.purchase_id=p.id AND t.state='successful' AND t.environment='test'
           AND c.environment='test' AND e.environment='test'
           AND c.amount_pesewas=p.cash_due_pesewas AND t.amount_pesewas=c.amount_pesewas
           AND t.currency='GHS' AND c.currency='GHS' AND t.paid_at=c.paid_at
           AND e.source='webhook' AND e.state='processed' AND e.processed_at IS NOT NULL
      ) AS webhook,
      EXISTS (
        SELECT 1 FROM app.billing_periods b
          JOIN app.memberships m ON m.id=b.membership_id AND m.user_id=p.user_id AND m.lifecycle='open'
          JOIN app.payment_attempts t ON t.purchase_id=p.id
          JOIN app.ride_entries r ON r.period_id=b.id AND r.user_id=p.user_id AND r.reason='allocation'
         WHERE b.purchase_id=p.id AND b.user_id=p.user_id AND b.membership_id=p.membership_id AND b.state='open'
           AND r.delta_rides=p.rides_granted
           AND (SELECT count(*) FROM app.ride_entries WHERE period_id=b.id AND reason='allocation')=1
           AND t.state='successful' AND t.paid_at<p.expires_at
           AND b.starts_at=GREATEST(t.paid_at,(p.offer_terms->>'coverageStart')::date::timestamp AT TIME ZONE 'Africa/Accra')
           AND b.original_ends_at=((p.offer_terms->>'coverageEnd')::date::timestamp AT TIME ZONE 'Africa/Accra')
      ) AS coverage,
      (SELECT count(*)>0 AND bool_and(d.state='accepted' AND d.provider_id IS NOT NULL AND d.attempts>0)
         FROM app.rider_notifications n
         JOIN app.push_deliveries d ON d.rider_notification_id=n.id AND d.user_id=n.user_id
        WHERE n.user_id=p.user_id AND n.kind='standby_offered' AND n.source_id=p.offer_id
          AND n.target_type='standby' AND n.target_id=p.application_id) AS push
    FROM selected p`,
    [purchase, since],
  );
  if (result.rowCount !== 1) throw new Error('No matching test offer');
  return result.rows[0]!;
}

export function passed(row: Awaited<ReturnType<typeof inspectPurchase>>, requirePush: boolean) {
  return (
    row.offer === true &&
    row.webhook === true &&
    row.coverage === true &&
    (!requirePush || row.push === true)
  );
}

async function main() {
  const { phase, purchase, commit } = input(process.env);
  const config = stagingDatabase(
    process.env.RUNTIME_DATABASE_URL,
    process.env.STAGING_DATABASE_CA_CERT,
  );
  const since = new Date(process.env.REVISION_TIME ?? '');
  if (!Number.isFinite(since.getTime())) throw new Error('Revision time required');
  await checkDeployment(commit);
  const pool = new pg.Pool({
    ...config,
    max: 1,
    connectionTimeoutMillis: 10000,
    options: '-c default_transaction_read_only=on -c statement_timeout=15000',
  });
  try {
    const readOnly = await pool.query('SHOW transaction_read_only');
    if (readOnly.rows[0]?.transaction_read_only !== 'on')
      throw new Error('Read-only session required');
    await assertRuntimeRole(pool);
    await assertMigrationsCurrent(pool, await readMigrations('migrations'));
    if (phase === 'preflight') {
      console.log(
        'Staging API revision, readiness, database role and migration inventory confirmed. No payment or push tested.',
      );
      return;
    }
    const evidence = await inspectPurchase(pool, purchase, since);
    await checkDeployment(commit);
    console.log(
      JSON.stringify({
        offer: evidence.offer,
        webhookCollection: evidence.webhook,
        coverage: evidence.coverage,
        pushProviderAccepted: evidence.push,
      }),
    );
    if (!passed(evidence, phase === 'verify-payment-and-push')) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error(
      'Verification incomplete. Check the staging revision, restricted database configuration and test purchase selection.',
    );
    process.exitCode = 1;
  });
}
