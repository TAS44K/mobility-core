import pg from 'pg';
import { migrate, type Migration } from '../../src/db/migrate.js';

/**
 * Every PostgreSQL suite gives each test its own database so one test can never
 * see another's rows. Building that database by replaying all migrations costs
 * about as long as the test it is setting up: on CI each of the 497 suite tests
 * spends roughly a second before its own assertions start, and the figure barely
 * moves between shards that do very different work, because it is the install,
 * not the test, that dominates.
 *
 * `CREATE DATABASE ... TEMPLATE` copies an existing database's files instead.
 * Replaying the migrations once per process and cloning it per test keeps the
 * isolation and drops the per-test cost to a file copy.
 *
 * This is for the tests that merely need the schema. A test that asserts on
 * migration behaviour itself (a clean install, an upgrade across one migration,
 * the applied-hash drift check) must keep replaying them, because a clone has
 * already been installed and would assert nothing. Those call sites still use
 * `CREATE DATABASE` and `migrate` directly, and should stay that way.
 */
export interface MigratedTemplates {
  /**
   * Create `name` as a clone of the template for `through` migrations, building
   * that template first if this process has not needed it yet.
   */
  clone(name: string, through?: number): Promise<void>;
}

export function migratedTemplates(
  admin: pg.Pool,
  adminUrl: URL,
  files: readonly Migration[],
  run: string,
  /** Called with each template database's name so the suite drops it too. */
  track: (name: string) => void,
): MigratedTemplates {
  // Keyed by migration count: a suite that installs a prefix to test an upgrade
  // path gets its own template rather than silently reusing the full schema.
  // The promise is cached, not the name, so two tests asking at once still
  // build one template.
  const templates = new Map<number, Promise<string>>();

  const build = async (through: number) => {
    const name = `trotxi_template_${run}_${through}`;
    await admin.query(`CREATE DATABASE "${name}"`);
    track(name);
    const db = new URL(adminUrl);
    db.pathname = `/${name}`;
    const pool = new pg.Pool({ connectionString: db.href, max: 1 });
    try {
      await migrate(pool, files.slice(0, through));
    } finally {
      // CREATE DATABASE refuses a template that any session is connected to,
      // so the builder's connection has to be gone before the first clone.
      await pool.end();
    }
    return name;
  };

  return {
    async clone(name, through = files.length) {
      let pending = templates.get(through);
      if (!pending) {
        pending = build(through);
        templates.set(through, pending);
      }
      await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${await pending}"`);
      await restampIdentity(adminUrl, name);
    },
  };
}

/**
 * Migration 039 records the database's own name and a generated id in
 * `app.erasure_recovery_control`, and the erasure paths refuse to run when the
 * recorded name is not `current_database()`. That check exists to notice a
 * database that was copied or restored somewhere else, and a clone is exactly
 * that, so without this the fence trips and every erasure test gets a 503.
 *
 * Re-stamping leaves the clone holding what `INSERT INTO
 * app.erasure_recovery_control(singleton) VALUES (true)` would have produced
 * had the migration run here: a fresh id and this database's name, with mode
 * and the source columns untouched. The guard itself is not altered, and
 * transport.pg.test.ts CLONE-01 asserts both that a clone is re-stamped and
 * that 039 is still the only migration recording an identity this way.
 */
async function restampIdentity(adminUrl: URL, name: string) {
  const db = new URL(adminUrl);
  db.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: db.href, max: 1 });
  try {
    await pool.query(`UPDATE app.erasure_recovery_control
      SET database_id = gen_random_uuid(), database_name = current_database()
      WHERE singleton`);
  } catch (error) {
    // A clone of a prefix older than 039 has no control table yet. Any other
    // failure is real and has to surface.
    if ((error as { code?: string }).code !== '42P01') throw error;
  } finally {
    await pool.end();
  }
}
