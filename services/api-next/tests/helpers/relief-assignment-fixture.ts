import { randomBytes } from 'node:crypto';
import { createReplacementApp } from '../../src/http/replacement.js';
import { accessTokens } from '../../src/auth/credentials.js';
import { ConfigService } from '../../src/config/service.js';
import { MembershipService } from '../../src/membership/service.js';
import type { TestContext } from 'node:test';
import { routePartnerFixture } from './route-partner-fixture.js';

export async function reliefAssignmentFixture(t: TestContext) {
  const f = await routePartnerFixture(t);
  const {
    rows: [candidate],
  } = await f.owner.query(
    `WITH account AS (INSERT INTO app.users(role) VALUES ('driver') RETURNING id)
     INSERT INTO app.drivers(user_id,name,license_number,available_from,available_until,fleet_operator_id)
     SELECT account.id,'Review relief captain','TEST-LICENCE',t.scheduled_at-interval '2 hours',
       t.scheduled_at+interval '3 hours',$2 FROM account CROSS JOIN app.trips t WHERE t.id=$1
     RETURNING id,name`,
    [f.tripId, f.north.id],
  );
  await f.owner.query(
    "INSERT INTO app.driver_credentials(driver_id,driver_code,pin_hash,must_change_pin) VALUES ($1,'DR-AAAA',repeat('a',64),false)",
    [candidate.id],
  );
  const {
    rows: [trip],
  } = await f.owner.query(
    'UPDATE app.trips SET vehicle_id=$2 WHERE id=$1 RETURNING service_date::text AS date,version',
    [f.tripId, f.northVan.id],
  );
  const {
    rows: [driver],
  } = await f.owner.query('SELECT id,name FROM app.drivers WHERE id=$1', [f.driver.id]);
  const access = {
    secret: randomBytes(32),
    issuer: 'isolated-dispatch',
    audience: 'review',
    ttlSeconds: 900,
  };
  const cursorSecret = randomBytes(32),
    pool = f.runtime;
  const fallbackBuilds = { driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } };
  let membership: MembershipService;
  const app = await createReplacementApp({
    pool,
    cursorSecret,
    minimumBuilds: { ops: 1, ...fallbackBuilds },
    credentialReplayKey: randomBytes(32),
    boarding: { proofKey: randomBytes(32), avatarUrl: async () => null },
    identity: {
      access,
      pinSecret: randomBytes(32).toString('hex'),
      refreshTtlDays: 1,
      shiftTtlHours: 1,
    },
    compose: ({ authorizeSession }) => {
      membership = new MembershipService({ pool, cursorSecret, authorizeSession });
      return {
        membership,
        config: new ConfigService({
          pool,
          cursorSecret,
          authorizeSession,
          fallbackBuilds,
          mapTiles: {
            url: null,
            styleUrl: null,
            darkStyleUrl: null,
            attribution: 'Isolated review map',
          },
          build: { service: 'dispatch-review', version: '1', commit: 'isolated' },
        }),
      };
    },
    coordinateReservations: (client, change) => membership.coordinateReservations(client, change),
  });
  t.after(() => app.close());
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const {
    rows: [session],
  } = await f.owner.query(
    "INSERT INTO app.auth_sessions(user_id,expires_at,admin_verified_at,admin_passkey_authenticated_at) VALUES ($1,now()+interval '1 hour',now(),now()) RETURNING id",
    [f.adminId],
  );
  const staffToken = await accessTokens(access).sign(
    { userId: f.adminId, sessionId: session.id },
    'admin',
    new Date(),
    new Date(Date.now() + 900000),
  );
  return { ...f, app, staffToken, driver, candidate, date: trip.date as string };
}
