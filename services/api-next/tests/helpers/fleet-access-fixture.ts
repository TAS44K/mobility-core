import type { TestContext } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { generateKeyPair, createLocalJWKSet, exportJWK, SignJWT } from 'jose';
import { routePartnerFixture } from './route-partner-fixture.js';
import { webAuthnRelyingParty } from '../../src/auth/passkeys.js';
import { AuthService } from '../../src/auth/service.js';
import { GoogleIdTokenVerifier } from '../../src/auth/id-token-verifier.google.js';
import { MembershipService } from '../../src/membership/service.js';
import { createTransportApp } from '../../src/http/app.js';

export async function fleetAccessFixture(t: TestContext) {
  const f = await routePartnerFixture(t);
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), kid: 'isolated-review' }],
  });
  const auth = new AuthService({
    pool: f.runtime,
    access: {
      secret: randomBytes(32),
      issuer: 'review-auth',
      audience: 'review-console',
      ttlSeconds: 900,
    },
    pinSecret: randomBytes(32).toString('hex'),
    cursorSecret: randomBytes(32),
    refreshTtlDays: 1,
    shiftTtlHours: 1,
    passkeys: webAuthnRelyingParty('http://127.0.0.1'),
    google: new GoogleIdTokenVerifier('local-operator-review', keys),
  });
  const options = {
    pool: f.runtime,
    cursorSecret: randomBytes(32),
    authorizeSession: auth.authorizeActor,
  };
  const membership = new MembershipService({ ...options, authorizeSession: auth.authorizeSession });
  const api = await createTransportApp({
    ...options,
    auth,
    verifyAccess: auth.tokens.verify,
    membership,
    coordinateReservations: membership.coordinateReservations,
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
  });
  t.after(() => api.close());
  const [first, second, stranger] = [f.actor.userId, f.other.userId, randomUUID()];
  await f.owner.query(
    "INSERT INTO app.users(id,role,display_name) VALUES($1,'commuter','Unassigned operator')",
    [stranger],
  );
  const identities = new Map<string, string>();
  for (const [id, name] of [
    [first, 'Northern Reviewer'],
    [second, 'Southern Reviewer'],
    [stranger, 'Unassigned Reviewer'],
  ] as const) {
    const subject = randomUUID();
    await f.owner.query(
      "INSERT INTO app.auth_identities(user_id,provider,subject) VALUES($1,'google',$2)",
      [id, subject],
    );
    await f.owner.query('UPDATE app.users SET display_name=$2 WHERE id=$1', [id, name]);
    identities.set(
      id,
      await new SignJWT({ email_verified: true, name })
        .setProtectedHeader({ alg: 'RS256', kid: 'isolated-review' })
        .setSubject(subject)
        .setIssuer('https://accounts.google.com')
        .setAudience('local-operator-review')
        .setIssuedAt()
        .setExpirationTime('15m')
        .sign(privateKey),
    );
  }
  await f.owner.query('UPDATE app.routes SET fleet_operator_id=$2 WHERE id=$1', [
    f.routeId,
    f.north.id,
  ]);
  const southRoute = (
    await f.owner.query(
      "INSERT INTO app.routes(name,fleet_operator_id) VALUES('Southern Review Corridor',$1) RETURNING id",
      [f.south.id],
    )
  ).rows[0].id;
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.adminId]);
  const adminSession = (
    await f.owner.query(
      `INSERT INTO app.auth_sessions(user_id,expires_at,admin_verified_at,admin_passkey_authenticated_at)
    VALUES ($1,now()+interval '1 hour',now(),now()) RETURNING id`,
      [f.adminId],
    )
  ).rows[0].id;
  // Only the staff passkey timestamp is seeded. External operators sign in through the Google HTTP route and rotate real credentials.
  const staffToken = await auth.tokens.sign(
    { userId: f.adminId, sessionId: adminSession },
    'admin',
    new Date(),
    new Date(Date.now() + 900000),
  );
  const headers = { 'x-trotxi-client': 'ops', 'x-trotxi-build': '1' };
  async function grant(
    companyId: string,
    accountId: string,
    decision: 'grant' | 'revoke' = 'grant',
    key = randomUUID(),
  ) {
    const url = '/v1/ops/fleet-companies/' + companyId;
    const h = { ...headers, authorization: 'Bearer ' + staffToken };
    const profile = await api.inject({ method: 'GET', url, headers: h });
    return api.inject({
      method: 'PUT',
      url: url + '/access',
      headers: { ...h, 'if-match': profile.json().data.editToken, 'idempotency-key': key },
      payload: { accountId, decision },
    });
  }
  const login = (id: string) =>
    api.inject({
      method: 'POST',
      url: '/v1/auth/ops/google',
      headers,
      payload: { idToken: identities.get(id)! },
    });
  const read = (url: string, token: string) =>
    api.inject({ method: 'GET', url, headers: { ...headers, authorization: 'Bearer ' + token } });
  return {
    ...f,
    api,
    headers,
    auth,
    first,
    second,
    stranger,
    identities,
    login,
    read,
    grant,
    staffToken,
    adminSession,
    southRoute,
  };
}
