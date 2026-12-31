/** Disposable loopback-only rehearsal of the real installer and grant code. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { installDatabase, productionJournal, checkDatabase } from './production_backend.mjs';
import { releaseDatabase } from './render-release/workflow.mjs';
import { ErasureRecovery } from '../services/api-next/src/account/erasure-recovery.ts';
import { createFirstOperator, completeFirstOperator } from './production_operator.mjs';

const require = createRequire(new URL('../services/api-next/package.json', import.meta.url));
const { Pool } = require('pg');
const adminUrl = new URL(process.env.HARNESS_ADMIN_DATABASE_URL ?? '');
if (
  process.env.HARNESS_ALLOW_CREATE_DATABASES !== '1' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(adminUrl.hostname) ||
  !['postgres:', 'postgresql:'].includes(adminUrl.protocol) ||
  adminUrl.pathname !== '/postgres' ||
  adminUrl.search ||
  adminUrl.hash
)
  throw new Error('Explicit disposable loopback database required; never use a shared database.');

test('fresh production install, restricted grants and repeat install preserve data', async () => {
  const suffix = randomBytes(6).toString('hex');
  const database = `trotxi_launch_${suffix}`;
  const apiRole = `trotxi_runtime_launch_api_${suffix}`;
  const workerRole = `trotxi_runtime_launch_worker_${suffix}`;
  const password = randomBytes(32).toString('hex');
  const admin = new Pool({ connectionString: adminUrl.href, max: 1 });
  const local = new URL(adminUrl);
  local.pathname = '/' + database;
  const roleUrl = (role) => {
    const url = new URL(local);
    url.username = role;
    if (role !== decodeURIComponent(adminUrl.username)) url.password = password;
    return url.href;
  };
  const ownerRole = decodeURIComponent(adminUrl.username);
  const manifest = {
    database: {
      host: 'production-database.render.com',
      name: database,
      ownerRole,
      runtimeRole: apiRole,
      workerRole,
    },
  };
  const remote = (role) =>
    `postgres://${role}:synthetic@production-database.render.com/${database}?sslmode=verify-full`;
  const values = { RUNTIME_DATABASE_URL: remote(apiRole) };
  const installer = {
    MIGRATION_DATABASE_URL: remote(ownerRole),
    PRODUCTION_WORKER_DATABASE_URL: remote(workerRole),
  };
  const config = {
    maintenanceUserId: randomUUID(),
    keys: { device: randomBytes(32) },
    erasureJournal: { namespace: randomUUID(), key: randomBytes(32) },
  };
  // Only this loopback-guarded test maps approved remote settings to local DBs.
  // The real CLI has no TLS or target override option.
  const createPool = (settings) =>
    new Pool({ connectionString: roleUrl(new URL(settings.connectionString).username), max: 1 });
  let owner;
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    for (const role of [apiRole, workerRole])
      await admin.query(
        `CREATE ROLE "${role}" LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
      );
    owner = new Pool({ connectionString: local.href, max: 1 });
    // Unsafe logins must be refused while the database is still empty.
    await admin.query(`ALTER ROLE "${workerRole}" CREATEDB`);
    await assert.rejects(installDatabase(manifest, config, values, installer, { createPool }));
    assert.equal((await owner.query("SELECT to_regclass('app.users') AS name")).rows[0].name, null);
    await admin.query(`ALTER ROLE "${workerRole}" NOCREATEDB`);
    const installed = await installDatabase(manifest, config, values, installer, { createPool });
    assert.ok(installed.inventoryMigrations > 0);
    assert.equal(installed.installedMigrations, installed.inventoryMigrations);
    let stored = null,
      writes = 0;
    const journal = productionJournal(config, {
      read: async () => stored,
      replace: async (bytes, etag) => {
        assert.equal(etag, stored?.etag ?? null);
        stored = { bytes, etag: `"${++writes}"` };
      },
    });
    const readiness = new Pool({ connectionString: roleUrl(apiRole), max: 1 });
    try {
      await assert.rejects(
        checkDatabase(readiness, config, journal),
        /erasure_journal_configuration_required/,
      );
      assert.equal(writes, 0);
      await new ErasureRecovery(owner, journal, config.keys.device).initialize();
      await checkDatabase(readiness, config, journal);
      assert.equal(writes, 1);
    } finally {
      await readiness.end();
    }
    // Repeat through the Render entry point. Replace only the GitHub handshake,
    // network endpoints and object store with disposable local equivalents.
    const receipt = await releaseDatabase(
      { taskRunId: 'tr-rehearsal' },
      { sha: 'a'.repeat(40), runId: '1', mode: 'prepare', initialize: false },
      {
        ...values,
        ...installer,
        PRODUCTION_DATABASE_JSON: JSON.stringify(manifest.database),
        MAINTENANCE_USER_ID: config.maintenanceUserId,
        DEVICE_KEY: config.keys.device.toString('hex'),
        ERASURE_JOURNAL_ACCOUNT_ID: 'local',
        ERASURE_JOURNAL_ACCESS_KEY_ID: 'local',
        ERASURE_JOURNAL_SECRET_ACCESS_KEY: randomBytes(32).toString('hex'),
        ERASURE_JOURNAL_BUCKET: 'local',
        ERASURE_JOURNAL_NAMESPACE: config.erasureJournal.namespace,
        ERASURE_JOURNAL_KEY: config.erasureJournal.key.toString('base64'),
      },
      {
        requireApproval: async () => {},
        installDatabase: async (...args) => {
          assert.deepEqual(await installDatabase(...args, { createPool }), {
            installedMigrations: 0,
            inventoryMigrations: installed.inventoryMigrations,
          });
        },
        initializeJournal: () => assert.fail('repeat release must not reinitialize the journal'),
        verifyDatabase: async (target, settings, runtime) => {
          const pool = createPool({ connectionString: runtime.RUNTIME_DATABASE_URL });
          try {
            await checkDatabase(pool, settings, journal);
          } finally {
            await pool.end();
          }
        },
      },
    );
    assert.match(receipt, /^database-approval-[0-9a-f]{64}$/);
    assert.equal(writes, 1);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 1);
    for (const table of ['routes', 'trips', 'drivers', 'vehicles', 'route_patterns', 'stops'])
      assert.equal((await owner.query(`SELECT count(*)::int AS n FROM app.${table}`)).rows[0].n, 0);
    for (const role of [apiRole, workerRole]) {
      const pool = new Pool({ connectionString: roleUrl(role), max: 1 });
      try {
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 1);
        for (const sql of [
          'CREATE TABLE app.forbidden(id int)',
          'TRUNCATE app.users',
          'UPDATE app.trip_events SET id=id WHERE false',
          'UPDATE public._replacement_migrations SET name=name WHERE false',
          'INSERT INTO app.ops_bootstrap(user_id) SELECT id FROM app.users',
        ])
          await assert.rejects(pool.query(sql), (error) => error.code === '42501');
      } finally {
        await pool.end();
      }
    }
    let invitation;
    const operator = { email: 'owner@example.invalid', name: 'Test owner' };
    await createFirstOperator(
      owner,
      config.maintenanceUserId,
      operator,
      'https://ops.production.trotxi.com',
      async (value) => {
        invitation = value;
      },
    );
    assert.match(invitation.invitationUrl, /\/#invite=[A-Za-z0-9_-]{43}$/);
    assert.equal(
      (await owner.query('SELECT count(*)::int AS n FROM app.ops_invitations')).rows[0].n,
      1,
    );
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 1);
    await assert.rejects(
      createFirstOperator(
        owner,
        config.maintenanceUserId,
        operator,
        'https://ops.production.trotxi.com',
        async () => {},
      ),
    );
    await assert.rejects(completeFirstOperator(owner, operator, database));
    const original = invitation;
    await owner.query(
      "UPDATE app.ops_invitations SET created_at=clock_timestamp()-interval '3 days', expires_at=clock_timestamp()-interval '1 day'",
    );
    await createFirstOperator(
      owner,
      config.maintenanceUserId,
      operator,
      'https://ops.production.trotxi.com',
      async (value) => {
        invitation = value;
      },
      { reissue: true },
    );
    assert.equal(invitation.invitationId, original.invitationId);
    assert.notEqual(invitation.invitationUrl, original.invitationUrl);
    assert.equal(
      (await owner.query('SELECT count(*)::int AS n FROM app.ops_invitations')).rows[0].n,
      1,
    );
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 1);
    await assert.rejects(
      createFirstOperator(
        owner,
        config.maintenanceUserId,
        { ...operator, email: 'another@example.invalid' },
        'https://ops.production.trotxi.com',
        async () => {},
        { reissue: true },
      ),
    );
    const pending = (
      await owner.query(
        `INSERT INTO app.users(role,email,display_name,ops_invite_pending)
      VALUES('admin',$1,'Pending owner',true) RETURNING id`,
        [operator.email],
      )
    ).rows[0].id;
    await owner.query("UPDATE app.ops_invitations SET user_id=$1,state='claimed'", [pending]);
    const session = (
      await owner.query(
        `INSERT INTO app.auth_sessions(user_id,expires_at)
      VALUES($1,clock_timestamp()+interval '1 hour') RETURNING id`,
        [pending],
      )
    ).rows[0].id;
    await owner.query(
      `INSERT INTO app.admin_passkey_challenges(session_id,user_id,purpose,challenge,expires_at)
      VALUES($1,$2,'registration',$3,clock_timestamp()+interval '4 minutes')`,
      [session, pending, randomBytes(32).toString('hex')],
    );
    await createFirstOperator(
      owner,
      config.maintenanceUserId,
      operator,
      'https://ops.production.trotxi.com',
      async (value) => {
        invitation = value;
      },
      { reissue: true },
    );
    assert.equal(
      (await owner.query('SELECT user_id FROM app.ops_invitations')).rows[0].user_id,
      pending,
    );
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 2);
    assert.equal(
      (
        await owner.query(
          'SELECT revoked_at IS NOT NULL AS revoked FROM app.auth_sessions WHERE id=$1',
          [session],
        )
      ).rows[0].revoked,
      true,
    );
    assert.equal(
      (
        await owner.query(
          'SELECT consumed_at IS NOT NULL AS consumed FROM app.admin_passkey_challenges WHERE session_id=$1',
          [session],
        )
      ).rows[0].consumed,
      true,
    );
    await owner.query(
      "INSERT INTO app.users(role,display_name) VALUES('admin','Existing unrelated admin')",
    );
    await assert.rejects(
      createFirstOperator(
        owner,
        config.maintenanceUserId,
        operator,
        'https://ops.production.trotxi.com',
        async () => {},
        { reissue: true },
      ),
    );
  } finally {
    if (owner) await owner.end();
    try {
      await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
      for (const role of [apiRole, workerRole]) await admin.query(`DROP ROLE IF EXISTS "${role}"`);
    } finally {
      await admin.end();
    }
  }
});
