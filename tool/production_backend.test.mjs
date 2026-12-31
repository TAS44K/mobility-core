import assert from 'node:assert/strict';
import { randomBytes, randomUUID, generateKeyPairSync } from 'node:crypto';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  databaseConnection,
  checkRuntime,
  privateEnvironment,
  installDatabase,
} from './production_backend.mjs';

const manifest = {
  apiOrigin: 'https://api.production.trotxi.com',
  opsOrigin: 'https://ops.production.trotxi.com',
  realm: 'production-1',
  googleClientId: '123456789012-reviewed.apps.googleusercontent.com',
  render: { apiServiceId: 'srv-' + 'a'.repeat(20) },
  firebase: { projectId: 'trotxi-production' },
  database: {
    host: 'production-database.render.com',
    name: 'trotxi',
    ownerRole: 'trotxi',
    runtimeRole: 'trotxi_runtime_production_api',
    workerRole: 'trotxi_runtime_production_worker',
  },
};
const connection = (role) =>
  `postgres://${role}:synthetic@${manifest.database.host}/trotxi?sslmode=verify-full`;
const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
});
function environment() {
  const values = {
    NODE_ENV: 'production',
    DEPLOYMENT_ENVIRONMENT: 'production',
    AUTH_PROVIDERS: 'google',
    SCHEDULER_ENABLED: 'false',
    ALLOW_LIVE_PAYMENTS: 'no',
    GOOGLE_CLIENT_ID: manifest.googleClientId,
    OPS_ORIGIN: manifest.opsOrigin,
    ACCESS_ISSUER: manifest.realm,
    ACCESS_AUDIENCE: 'trotxi-clients',
    RUNTIME_DATABASE_URL: connection(manifest.database.runtimeRole),
    MAINTENANCE_USER_ID: randomUUID(),
    PAYSTACK_SECRET_KEY: ['sk', 'test', randomBytes(16).toString('hex')].join('_'),
    RESEND_API_KEY: ['re', randomBytes(16).toString('hex')].join('_'),
    MNOTIFY_API_KEY: 'synthetic-provider',
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
      type: 'service_account',
      project_id: manifest.firebase.projectId,
      client_email: `notifications@${manifest.firebase.projectId}.iam.gserviceaccount.com`,
      private_key: privateKey,
    }),
    R2_ACCOUNT_ID: 'a'.repeat(32),
    R2_ACCESS_KEY_ID: 'synthetic-avatar',
    R2_SECRET_ACCESS_KEY: 'synthetic-avatar-secret',
    R2_BUCKET_NAME: 'trotxi-production-avatars',
    ERASURE_JOURNAL_ACCOUNT_ID: 'a'.repeat(32),
    ERASURE_JOURNAL_ACCESS_KEY_ID: 'synthetic-journal',
    ERASURE_JOURNAL_SECRET_ACCESS_KEY: 'synthetic-journal-secret',
    ERASURE_JOURNAL_BUCKET: 'trotxi-production-erasure',
    ERASURE_JOURNAL_NAMESPACE: randomUUID(),
    OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp-test.grafana.net/otlp',
    OTEL_EXPORTER_OTLP_HEADERS: 'synthetic-configured',
  };
  for (const key of [
    'ACCESS_SECRET',
    'CURSOR_SECRET',
    'PIN_SECRET',
    'CREDENTIAL_REPLAY_KEY',
    'PROVIDER_ENCRYPTION_KEY',
    'BOARDING_PROOF_KEY',
    'DEVICE_KEY',
    'PAYSTACK_EVIDENCE_KEY',
    'ERASURE_JOURNAL_KEY',
  ])
    values[key] = randomBytes(32).toString('base64');
  return values;
}

test('production preflight uses actual backend validation without contacting providers', () => {
  const config = checkRuntime(manifest, environment());
  assert.equal(config.schedulerEnabled, false);
  assert.equal(config.apiDocumentation, 'disabled');
  assert.equal(config.existingStaging, false);
});

test('routine active-production validation is explicit and preserves live-money consent checks', () => {
  const values = {
    ...environment(),
    SCHEDULER_ENABLED: 'true',
    ALLOW_LIVE_PAYMENTS: 'yes',
    PAYSTACK_SECRET_KEY: ['sk', 'live', randomBytes(16).toString('hex')].join('_'),
  };
  assert.throws(() => checkRuntime(manifest, values));
  const config = checkRuntime(manifest, values, { activeProduction: true });
  assert.equal(config.schedulerEnabled, true);
  assert.equal(config.paystack.secretKey, values.PAYSTACK_SECRET_KEY);
  assert.throws(() =>
    checkRuntime(manifest, { ...values, ALLOW_LIVE_PAYMENTS: 'no' }, { activeProduction: true }),
  );
});

test('preparation refuses live money, active jobs, mismatched providers and owner runtime', () => {
  const valid = environment();
  for (const change of [
    { PAYSTACK_SECRET_KEY: ['sk', 'live', randomBytes(16).toString('hex')].join('_') },
    { SCHEDULER_ENABLED: 'true' },
    { ALLOW_LIVE_PAYMENTS: 'yes' },
    { DEPLOYMENT_ENVIRONMENT: 'staging' },
    { RENDER_SERVICE_ID: 'srv-d8suhkn7f7vs73bigd40' },
    { GOOGLE_CLIENT_ID: 'staging' },
    { RUNTIME_DATABASE_URL: connection(manifest.database.ownerRole) },
    { OPS_ORIGIN: 'https://staging.trotxi.com' },
    { ACCESS_ISSUER: 'staging-1' },
    { R2_BUCKET_NAME: 'avatars-staging' },
    { MNOTIFY_API_KEY: '' },
    { ERASURE_JOURNAL_ACCESS_KEY_ID: valid.R2_ACCESS_KEY_ID },
    { ERASURE_JOURNAL_KEY: valid.ACCESS_SECRET },
    { FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'trotxi-501218' }) },
  ])
    assert.throws(() => checkRuntime(manifest, { ...valid, ...change }));
});

test('database TLS and exact target cannot be changed through URL options', () => {
  const valid = connection(manifest.database.runtimeRole);
  assert.equal(
    databaseConnection(valid, manifest, manifest.database.runtimeRole).ssl.rejectUnauthorized,
    true,
  );
  for (const value of [
    valid.replace('verify-full', 'require'),
    valid + '&sslmode=no-verify',
    valid + '&sslcert=/tmp/cert',
    valid.replace('/trotxi?', '/another?'),
    valid.replace('production-database', 'other-database'),
    valid + '#fragment',
  ])
    assert.throws(() => databaseConnection(value, manifest, manifest.database.runtimeRole));
});

test('private runtime inputs refuse broad permissions, symlinks and owner credentials', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'trotxi-private-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'runtime.json');
  await writeFile(file, JSON.stringify(environment()), { mode: 0o600 });
  assert.equal((await privateEnvironment(file)).NODE_ENV, 'production');
  await writeFile(join(directory, 'public.json'), '{}', { mode: 0o644 });
  await symlink(file, join(directory, 'link.json'));
  await assert.rejects(privateEnvironment(join(directory, 'public.json')));
  await assert.rejects(privateEnvironment(join(directory, 'link.json')));
  for (const key of [
    'MIGRATION_DATABASE_URL',
    'PRODUCTION_WORKER_DATABASE_URL',
    'PRODUCTION_DATABASE_JSON',
    'RELEASE_ACTIONS_READ_TOKEN',
  ]) {
    await writeFile(file, JSON.stringify({ ...environment(), [key]: 'installer' }));
    await assert.rejects(privateEnvironment(file));
  }
});

test('unsafe restricted roles are rejected before migrations or any data mutation', async () => {
  const queries = [];
  const createPool = (settings) => ({
    query: async (sql) => {
      queries.push(sql);
      if (sql.includes('current_database() AS name'))
        return {
          rows: [
            { name: manifest.database.name, login: new URL(settings.connectionString).username },
          ],
        };
      return { rows: [{ unsafe: true }] };
    },
    end: async () => {},
  });
  const values = environment();
  await assert.rejects(
    installDatabase(
      manifest,
      checkRuntime(manifest, values),
      values,
      {
        MIGRATION_DATABASE_URL: connection(manifest.database.ownerRole),
        PRODUCTION_WORKER_DATABASE_URL: connection(manifest.database.workerRole),
      },
      { createPool },
    ),
  );
  assert.ok(queries.length > 3);
  assert.ok(queries.every((sql) => sql.startsWith('SELECT')));
});
