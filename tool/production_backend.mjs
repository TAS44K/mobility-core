/** Offline configuration check and explicitly invoked protected DB installer.
 * Run from services/api-next with: node --import tsx ../../tool/production_backend.mjs
 * Does not provision hosting, send messages, charge, seed routes or start jobs.
 */
import { createRequire } from 'node:module';
import { createPrivateKey } from 'node:crypto';
import { readFile, open, unlink, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { isAbsolute, resolve, relative, dirname, sep } from 'node:path';
import { readConfiguration } from '../services/api-next/src/runtime/config.ts';
import {
  migrate,
  grantRuntime,
  readMigrations,
  assertMigrationsCurrent,
} from '../services/api-next/src/db/migrate.ts';
import { assertMaintenanceIdentity } from '../services/api-next/scripts/maintenance-safety.ts';
import { createFirstOperator, completeFirstOperator } from './production_operator.mjs';
import { ErasureJournal } from '../services/api-next/src/account/erasure-journal.ts';
import {
  ErasureRecovery,
  assertErasureRuntime,
} from '../services/api-next/src/account/erasure-recovery.ts';
import { R2ErasureJournalStore } from '../services/api-next/src/runtime/erasure-journal-store.ts';
import { assertRuntimeRole } from '../services/api-next/src/runtime/compose.ts';

const require = createRequire(new URL('../services/api-next/package.json', import.meta.url));
const { Pool } = require('pg');
const root = fileURLToPath(new URL('../', import.meta.url));
const fail = (condition) => {
  if (!condition) throw new Error('production_preflight_refused');
};
const outside = (path) => {
  const location = relative(root, path);
  return location === '..' || location.startsWith('..' + sep);
};

export async function privateEnvironment(path) {
  fail(isAbsolute(path) && outside(await realpath(path)));
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    fail(
      stat.isFile() &&
        stat.size < 131_072 &&
        (stat.mode & 0o077) === 0 &&
        stat.uid === process.getuid(),
    );
    const values = JSON.parse(await handle.readFile('utf8'));
    fail(values && typeof values === 'object' && !Array.isArray(values));
    fail(Object.values(values).every((value) => typeof value === 'string'));
    fail(!Object.keys(values).some((key) => key.startsWith('REPLACEMENT_')));
    fail(
      ![
        'MIGRATION_DATABASE_URL',
        'DATABASE_URL',
        'JWT_SECRET',
        'PRODUCTION_WORKER_DATABASE_URL',
      ].some((key) => key in values),
    );
    return values;
  } finally {
    await handle.close();
  }
}

/** Only the API may use a separately pinned private name for this same database. */
export function databaseConnection(raw, manifest, role) {
  const url = new URL(raw);
  const { host, runtimeHost, runtimeRole } = manifest.database;
  if (runtimeHost !== undefined) {
    fail(
      typeof runtimeHost === 'string' &&
        /^dpg-[a-z0-9]{16,32}-[a-z]$/.test(runtimeHost) &&
        host === `${runtimeHost}.${manifest.render.region}-postgres.render.com`,
    );
  }
  const pinnedHost = role === runtimeRole && runtimeHost ? runtimeHost : host;
  fail(
    ['postgres:', 'postgresql:'].includes(url.protocol) &&
      url.hostname === pinnedHost &&
      decodeURIComponent(url.pathname.slice(1)) === manifest.database.name &&
      decodeURIComponent(url.username) === role &&
      url.password &&
      (!url.port || url.port === '5432') &&
      !url.hash &&
      url.searchParams.size === 1 &&
      url.searchParams.get('sslmode') === 'verify-full',
  );
  url.search = '';
  return {
    connectionString: url.href,
    ssl: { rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 120_000,
    query_timeout: 125_000,
  };
}

// Execute only on explicit request inside the deployment network. No fallback,
// migrations, journal access, or application queries.
export async function checkRuntimeHost(
  manifest,
  raw,
  createPool = (settings) => new Pool(settings),
) {
  const settings = databaseConnection(raw, manifest, manifest.database.runtimeRole);
  const pool = createPool(settings);
  try {
    const start = performance.now();
    const {
      rows: [identity],
    } = await pool.query(
      'SELECT current_database() AS name, current_user AS login, ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()',
    );
    fail(
      identity?.ssl === true &&
        identity.name === manifest.database.name &&
        identity.login === manifest.database.runtimeRole,
    );
    return {
      status: 'runtime_host_verified',
      networkUsed: true,
      privateHost: manifest.database.runtimeHost !== undefined,
      connectAndReadMs: Math.round(performance.now() - start),
    };
  } finally {
    await pool.end();
  }
}

export function checkRuntime(manifest, values, { activeProduction = false } = {}) {
  fail(values.NODE_ENV === 'production' && values.DEPLOYMENT_ENVIRONMENT === 'production');
  if (!activeProduction)
    fail(values.SCHEDULER_ENABLED === 'false' && values.ALLOW_LIVE_PAYMENTS === 'no');
  else
    fail(
      ['true', 'false'].includes(values.SCHEDULER_ENABLED) &&
        ['yes', 'no'].includes(values.ALLOW_LIVE_PAYMENTS),
    );
  fail(values.AUTH_PROVIDERS === 'google');
  fail(
    values.GOOGLE_CLIENT_ID === manifest.googleClientId && values.OPS_ORIGIN === manifest.opsOrigin,
  );
  fail(values.ACCESS_ISSUER === manifest.realm && values.ACCESS_AUDIENCE === 'trotxi-clients');
  fail(!values.RENDER_SERVICE_ID || values.RENDER_SERVICE_ID === manifest.render.apiServiceId);
  if (!activeProduction) fail(values.PAYSTACK_SECRET_KEY?.startsWith('sk_test_'));
  fail(values.RESEND_API_KEY?.startsWith('re_') && values.MNOTIFY_API_KEY?.trim());
  const config = readConfiguration(values); // Reuse the API's actual key/config checks.
  fail(!config.existingStaging && config.apiDocumentation === 'disabled' && config.erasureJournal);
  fail(config.maintenanceUserId && config.poolSize >= 4);
  databaseConnection(values.RUNTIME_DATABASE_URL, manifest, manifest.database.runtimeRole);
  const account = JSON.parse(values.FIREBASE_SERVICE_ACCOUNT);
  fail(
    account.type === 'service_account' &&
      account.project_id === manifest.firebase.projectId &&
      /^[a-z0-9-]+@/.test(account.client_email) &&
      account.client_email.endsWith(`@${account.project_id}.iam.gserviceaccount.com`),
  );
  fail(createPrivateKey(account.private_key).asymmetricKeyType === 'rsa');
  fail(/^[a-f0-9]{32}$/.test(config.avatars.accountId));
  fail(
    [config.avatars.bucket, config.erasureJournal.bucket].every(
      (bucket) => /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) && !bucket.includes('staging'),
    ),
  );
  fail(config.avatars.accessKeyId !== config.erasureJournal.accessKeyId);
  fail(values.OTEL_EXPORTER_OTLP_ENDPOINT && values.OTEL_EXPORTER_OTLP_HEADERS?.trim());
  const otlp = new URL(values.OTEL_EXPORTER_OTLP_ENDPOINT);
  fail(
    otlp.protocol === 'https:' &&
      otlp.hostname.endsWith('.grafana.net') &&
      !otlp.username &&
      !otlp.password &&
      !otlp.search &&
      !otlp.hash,
  );
  return config;
}

/** All connection targets are validated before the first DB write. No role/password creation. */
export async function installDatabase(manifest, config, values, installerEnv, dependencies = {}) {
  const owner = databaseConnection(
    installerEnv.MIGRATION_DATABASE_URL,
    manifest,
    manifest.database.ownerRole,
  );
  const runtime = databaseConnection(
    values.RUNTIME_DATABASE_URL,
    manifest,
    manifest.database.runtimeRole,
  );
  const worker = databaseConnection(
    installerEnv.PRODUCTION_WORKER_DATABASE_URL,
    manifest,
    manifest.database.workerRole,
  );
  const createPool = dependencies.createPool ?? ((settings) => new Pool(settings));
  const pools = [owner, runtime, worker].map(createPool);
  try {
    // Logins must already exist. Refuse a mistyped password before applying migrations.
    for (let i = 0; i < pools.length; i++) {
      const identity = (
        await pools[i].query('SELECT current_database() AS name, current_user AS login')
      ).rows[0];
      fail(
        identity.name === manifest.database.name &&
          identity.login ===
            [
              manifest.database.ownerRole,
              manifest.database.runtimeRole,
              manifest.database.workerRole,
            ][i],
      );
    }
    // A credential that connects is not necessarily restricted. Inspect the
    // roles before DDL, including a role that inherited owner capabilities.
    for (const role of [manifest.database.runtimeRole, manifest.database.workerRole]) {
      const row = (
        await pools[0].query(
          `SELECT r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
        OR r.rolreplication OR r.rolbypassrls OR NOT r.rolcanlogin
        OR has_database_privilege(r.oid,d.oid,'CREATE')
        OR has_schema_privilege(r.oid,'public','CREATE')
        OR CASE WHEN to_regnamespace('app') IS NULL THEN false ELSE has_schema_privilege(r.oid,'app','CREATE') END
        OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='app' AND c.relkind='r' AND
          (pg_has_role(r.oid,c.relowner,'MEMBER') OR has_table_privilege(r.oid,c.oid,'TRUNCATE')))
        OR EXISTS(SELECT 1 FROM pg_roles p WHERE p.oid<>r.oid AND pg_has_role(r.oid,p.oid,'MEMBER')) AS unsafe
        FROM pg_roles r JOIN pg_database d ON d.datname=current_database() WHERE r.rolname=$1`,
          [role],
        )
      ).rows[0];
      fail(row && row.unsafe === false);
    }
    if (
      (await pools[0].query("SELECT to_regclass('app.users') AS name")).rows[0].name &&
      (await pools[0].query('SELECT 1 FROM app.users WHERE id=$1', [config.maintenanceUserId]))
        .rowCount
    )
      await assertMaintenanceIdentity(pools[0], config.maintenanceUserId);
    const files = await readMigrations(resolve(root, 'services/api-next/migrations'));
    // Existing histories are checksum-verified by migrate; unknown databases are refused.
    const installed = await migrate(pools[0], files);
    for (const role of [manifest.database.runtimeRole, manifest.database.workerRole])
      await grantRuntime(pools[0], role);
    await pools[0].query(
      `INSERT INTO app.users(id,role,display_name)
      VALUES($1,'admin','Production maintenance') ON CONFLICT (id) DO NOTHING`,
      [config.maintenanceUserId],
    );
    await assertMaintenanceIdentity(pools[0], config.maintenanceUserId);
    for (const pool of pools.slice(1)) await assertMigrationsCurrent(pool, files);
    return { installedMigrations: installed.length, inventoryMigrations: files.length };
  } finally {
    await Promise.all(pools.map((pool) => pool.end()));
  }
}

export function productionJournal(config, store) {
  fail(config.erasureJournal);
  const settings = config.erasureJournal;
  return new ErasureJournal(
    store ?? new R2ErasureJournalStore(settings),
    settings.namespace,
    settings.key,
  );
}

export async function checkDatabase(pool, config, journal = productionJournal(config)) {
  await assertMigrationsCurrent(
    pool,
    await readMigrations(resolve(root, 'services/api-next/migrations')),
  );
  await assertRuntimeRole(pool);
  await assertErasureRuntime(pool, journal, config.keys.device);
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      manifest: { type: 'string' },
      'runtime-file': { type: 'string' },
      'install-database': { type: 'boolean', default: false },
      'confirm-database': { type: 'string' },
      'create-first-operator': { type: 'boolean', default: false },
      'reissue-first-operator': { type: 'boolean', default: false },
      'complete-first-operator': { type: 'boolean', default: false },
      'operator-file': { type: 'string' },
      'invitation-file': { type: 'string' },
      'initialize-erasure-journal': { type: 'boolean', default: false },
      'check-runtime-host': { type: 'boolean', default: false },
      'check-database': { type: 'boolean', default: false },
      mode: { type: 'string', default: 'prepare' },
    },
  });
  fail(args.manifest && (args['runtime-file'] || args['check-runtime-host']));
  fail(['prepare', 'active'].includes(args.mode));
  fail(
    [
      args['install-database'],
      args['create-first-operator'],
      args['reissue-first-operator'],
      args['complete-first-operator'],
      args['initialize-erasure-journal'],
      args['check-runtime-host'],
      args['check-database'],
    ].filter(Boolean).length <= 1,
  );
  // Shared public manifest validator accepts no extra credential fields.
  const validation = spawnSync(
    'python3',
    [resolve(root, 'tool/production_launch.py'), 'validate', '--manifest', args.manifest],
    { stdio: 'pipe', timeout: 10_000 },
  );
  fail(validation.status === 0);
  const manifest = JSON.parse(await readFile(args.manifest, 'utf8'));
  if (args['check-runtime-host']) {
    fail(!args['runtime-file'] && process.env.RUNTIME_DATABASE_URL);
    console.log(JSON.stringify(await checkRuntimeHost(manifest, process.env.RUNTIME_DATABASE_URL)));
    return;
  }
  const values = await privateEnvironment(args['runtime-file']);
  const config = checkRuntime(manifest, values, { activeProduction: args.mode === 'active' });
  const result = {
    status: 'configuration_checked',
    networkUsed: false,
    scheduler: config.schedulerEnabled ? 'enabled' : 'disabled',
    payments: config.paystack.secretKey.startsWith('sk_live_') ? 'live' : 'test',
  };
  if (args['install-database']) {
    fail(args['confirm-database'] === manifest.database.name);
    Object.assign(result, await installDatabase(manifest, config, values, process.env), {
      status: 'database_installed',
      networkUsed: true,
    });
  }
  if (
    args['create-first-operator'] ||
    args['reissue-first-operator'] ||
    args['complete-first-operator']
  ) {
    fail(args['confirm-database'] === manifest.database.name && args['operator-file']);
    const operator = await privateEnvironment(args['operator-file']);
    fail(Object.keys(operator).sort().join(',') === 'email,name');
    const pool = new Pool(
      databaseConnection(process.env.MIGRATION_DATABASE_URL, manifest, manifest.database.ownerRole),
    );
    try {
      if (args['create-first-operator'] || args['reissue-first-operator']) {
        const path = args['invitation-file'];
        fail(
          path &&
            isAbsolute(path) &&
            outside(resolve(await realpath(dirname(path)), path.split(sep).at(-1))),
        );
        const invitation = await open(
          path,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
          0o600,
        );
        try {
          await createFirstOperator(
            pool,
            config.maintenanceUserId,
            operator,
            manifest.opsOrigin,
            (value) => invitation.writeFile(JSON.stringify(value, null, 2)),
            { reissue: args['reissue-first-operator'] },
          );
        } catch (error) {
          await unlink(path);
          throw error;
        } finally {
          await invitation.close();
        }
        result.status = 'private_invitation_created';
      } else {
        await completeFirstOperator(pool, operator, manifest.database.name);
        result.status = 'first_operator_completed';
      }
      result.networkUsed = true;
    } finally {
      await pool.end();
    }
  }
  if (args['initialize-erasure-journal']) {
    fail(args['confirm-database'] === manifest.database.name);
    const pool = new Pool(
      databaseConnection(process.env.MIGRATION_DATABASE_URL, manifest, manifest.database.ownerRole),
    );
    try {
      const identity = (
        await pool.query('SELECT current_database() AS name, current_user AS login')
      ).rows[0];
      fail(
        identity.name === manifest.database.name && identity.login === manifest.database.ownerRole,
      );
      await new ErasureRecovery(pool, productionJournal(config), config.keys.device).initialize();
      result.status = 'erasure_journal_initialized';
      result.networkUsed = true;
    } finally {
      await pool.end();
    }
  }
  if (args['check-database']) {
    const pool = new Pool(
      databaseConnection(values.RUNTIME_DATABASE_URL, manifest, manifest.database.runtimeRole),
    );
    try {
      await checkDatabase(pool, config);
      result.status = 'database_and_journal_checked';
      result.networkUsed = true;
    } finally {
      await pool.end();
    }
  }
  console.log(JSON.stringify(result));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error(
      'Production preparation refused. Check the approved manifest, private inputs and installer permissions. No provider details are logged.',
    );
    process.exitCode = 1;
  });
}
