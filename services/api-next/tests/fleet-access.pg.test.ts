import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fleetAccessFixture } from './helpers/fleet-access-fixture.js';

test('Fleet accounts sign in, monitor only their company, refresh and lose access immediately on revocation', async (t) => {
  const f = await fleetAccessFixture(t);
  const ok = async (r: Awaited<ReturnType<typeof f.read>>) => {
    assert.equal(r.statusCode, 200, r.body);
    return r.json().data;
  };
  assert.equal((await f.login(f.stranger)).statusCode, 403);
  await ok(await f.grant(f.north.id, f.first));
  await ok(await f.grant(f.south.id, f.second));
  assert.equal((await f.grant(f.south.id, f.first)).statusCode, 409);
  const first = await ok(await f.login(f.first)),
    second = await ok(await f.login(f.second));
  assert.equal(first.account.role, 'commuter');
  assert.equal(first.account.fleetMonitoring, true);
  const own = '/v1/ops/my-fleet';
  assert.equal((await ok(await f.read(own, first.accessToken))).ownedVehicles, 1);
  const south = await ok(await f.read(own, second.accessToken));
  assert.deepEqual(
    [south.id, south.ownedVehicles, south.operatedRoutes, south.activeTrips],
    [f.south.id, 2, 1, 0],
  );
  assert.deepEqual(
    (await ok(await f.read(own + '/vehicles', first.accessToken))).map(
      (r: { name: string }) => r.name,
    ),
    [f.northVan.plate],
  );
  const southPage = await f.read(own + '/vehicles?limit=1', second.accessToken);
  await ok(southPage);
  const next = southPage.json().page.nextCursor;
  assert.ok(next);
  assert.equal(
    (await f.read(own + '/vehicles?cursor=' + encodeURIComponent(next), first.accessToken))
      .statusCode,
    400,
  );
  const secondPage = await ok(
    await f.read(own + '/vehicles?cursor=' + encodeURIComponent(next), second.accessToken),
  );
  assert.deepEqual(
    [southPage.json().data[0].name, secondPage[0].name].sort(),
    [f.southVan.plate, f.busy.plate].sort(),
  );
  assert.deepEqual(
    (await ok(await f.read(own + '/routes', first.accessToken))).map((r: { id: string }) => r.id),
    [f.routeId],
  );
  assert.deepEqual(
    (await ok(await f.read(own + '/routes', second.accessToken))).map((r: { id: string }) => r.id),
    [f.southRoute],
  );
  assert.equal((await f.read(own + '?companyId=' + f.south.id, first.accessToken)).statusCode, 400);
  for (const url of [
    '/v1/ops/fleet-companies/' + f.south.id,
    '/v1/ops/fleet-companies',
    '/v1/ops/trips',
    '/v1/ops/audit-events',
    '/v1/ops/fleet-companies/' + f.north.id + '/members',
  ])
    assert.equal((await f.read(url, first.accessToken)).statusCode, 403, url);
  assert.equal(
    (
      await f.api.inject({
        method: 'PUT',
        url: '/v1/ops/fleet-companies/' + f.south.id + '/access',
        headers: {
          ...f.headers,
          authorization: 'Bearer ' + first.accessToken,
          'idempotency-key': 'fixture-denied',
          'if-match': '"fixture"',
        },
        payload: { accountId: f.first, decision: 'grant' },
      })
    ).statusCode,
    403,
  );
  const refresh = async (token: string) =>
    f.api.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      headers: f.headers,
      payload: { refreshToken: token },
    });
  const rotated = await ok(await refresh(first.refreshToken));
  assert.equal((await f.read('/v1/ops/trips', rotated.accessToken)).statusCode, 403);
  await ok(await f.grant(f.north.id, f.first, 'revoke'));
  assert.equal((await f.read(own, rotated.accessToken)).statusCode, 401);
  assert.equal((await refresh(rotated.refreshToken)).statusCode, 401);
  assert.equal((await f.login(f.first)).statusCode, 403);
  await ok(await f.read(own, second.accessToken));
  await f.owner.query(
    "UPDATE app.auth_sessions SET admin_passkey_authenticated_at=now()-interval '6 minutes' WHERE id=$1",
    [f.adminSession],
  );
  const expired = await f.grant(f.north.id, f.first);
  assert.equal(expired.statusCode, 403);
  assert.equal(expired.json().error.code, 'passkey_required');
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.fleet_operator_access_events')).rows[0]
      .n,
    3,
  );
});
