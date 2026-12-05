import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { fleetAccessFixture } from '../../../../services/api-next/tests/helpers/fleet-access-fixture.ts';
import { hashToken, newRefresh } from '../../../../services/api-next/src/auth/credentials.ts';

test('Staff draft and publish independently and an operating partner sees only effective stops', async (t) => {
  const f = await fleetAccessFixture(t);
  const options = '/v1/ops/audit/access-options';
  const reviews = '/v1/ops/audit/access-reviews';
  const capture = process.env.OPS_EVIDENCE_DIR;
  if (capture) await mkdir(capture, { recursive: true });
  const stages = [];
  const response = (r, status = 200) => {
    assert.equal(r.statusCode, status, r.body);
    return r.json().data;
  };
  async function staff(name) {
    // Local sessions have a seeded passkey timestamp. All access requests, decisions,
    // catalog changes, partner logins and refreshes use the application's HTTP handlers.
    const userId = (
      await f.owner.query(
        "INSERT INTO app.users(role,display_name) VALUES ('admin',$1) RETURNING id",
        [name],
      )
    ).rows[0].id;
    const sessionId = (
      await f.owner.query(
        "INSERT INTO app.auth_sessions(user_id,expires_at,admin_verified_at,admin_passkey_authenticated_at) VALUES ($1,now()+interval '1 hour',now(),now()) RETURNING id",
        [userId],
      )
    ).rows[0].id;
    const refreshToken = newRefresh();
    await f.owner.query(
      "INSERT INTO app.refresh_credentials(token_hash,session_id,created_at,expires_at) VALUES($1,$2,now(),now()+interval '1 hour')",
      [hashToken(refreshToken), sessionId],
    );
    return {
      userId,
      refreshToken,
      accessToken: await f.auth.tokens.sign(
        { userId, sessionId },
        'admin',
        new Date(),
        new Date(Date.now() + 900000),
      ),
    };
  }
  const editor = await staff('Review Routekeeper');
  const publisher = await staff('Review Lead Routekeeper');
  const command = (token, method, url, payload, match, key = randomUUID()) =>
    f.api.inject({
      method,
      url,
      payload,
      headers: {
        ...f.headers,
        authorization: 'Bearer ' + token,
        'idempotency-key': key,
        ...(match ? { 'if-match': match } : {}),
      },
    });
  async function approve(person, scope) {
    const request = response(
      await command(person.accessToken, 'POST', reviews, {
        scope,
        kind: 'request',
        reviewerId: f.adminId,
        reason: 'Assigned route responsibilities',
        expiresAt: null,
        priorGrantId: null,
      }),
      201,
    );
    assert.equal(request.scope, scope);
    response(
      await command(f.staffToken, 'POST', reviews + '/' + request.id + '/decision', {
        decision: 'approve',
        reason: 'job_responsibility',
      }),
    );
    return request;
  }
  const noGrant = await command(editor.accessToken, 'POST', '/v1/ops/routes', {
    name: 'No grant yet',
  });
  assert.equal(noGrant.statusCode, 403, noGrant.body);
  await approve(editor, 'edit_route_drafts');
  await approve(publisher, 'publish_routes');
  assert.deepEqual(
    response(await f.read(options, editor.accessToken)).routePermissions.map((p) => [
      p.scope,
      p.currentAccess,
    ]),
    [
      ['edit_route_drafts', 'granted'],
      ['publish_routes', 'none'],
    ],
  );
  const route = response(
    await command(editor.accessToken, 'POST', '/v1/ops/routes', {
      name: 'Observer verification corridor',
    }),
    201,
  );
  // Assign this otherwise empty test route to the first fleet before creating any stop versions.
  await f.owner.query('UPDATE app.routes SET fleet_operator_id=$2 WHERE id=$1', [
    route.id,
    f.north.id,
  ]);
  const point = { latitude: 5.6, longitude: -0.2 };
  const end = { latitude: 5.6, longitude: -0.19 };
  const stop = response(
    await command(editor.accessToken, 'POST', '/v1/ops/stops', {
      name: 'Old station',
      location: point,
    }),
    201,
  );
  const terminal = response(
    await command(editor.accessToken, 'POST', '/v1/ops/stops', { name: 'Terminus', location: end }),
    201,
  );
  const pattern = response(
    await command(editor.accessToken, 'POST', '/v1/ops/route-patterns', {
      routeId: route.id,
      direction: 'outbound',
    }),
    201,
  );
  const versions = '/v1/ops/route-patterns/' + pattern.id + '/versions';
  const checkpoint = '/v1/ops/route-patterns/' + pattern.id + '/working-draft';
  const version = (name) => ({
    stops: [
      { stopId: stop.id, name, location: point },
      { stopId: terminal.id, name: 'Terminus', location: end },
    ],
    geometry: { points: [point, end], stopDistancesMeters: [0, 1000] },
  });
  const publish = (token, draft, when) =>
    command(
      token,
      'POST',
      versions + '/' + draft.id + '/publish',
      { reason: 'Approved route change', effectiveFrom: when },
      draft.editToken,
    );
  const iso = (offset) => new Date(Date.now() + offset).toISOString();
  const firstVersion = response(
    await command(editor.accessToken, 'POST', versions, version('Old station')),
    201,
  );
  response(await publish(publisher.accessToken, firstVersion, iso(-86400000)));
  response(await f.grant(f.north.id, f.first));
  response(await f.grant(f.south.id, f.second));
  const partner = response(await f.login(f.first));
  const other = response(await f.login(f.second));
  const myRoutes = '/v1/ops/my-fleet/routes';
  const partnerRoute = async () =>
    response(await f.read(myRoutes, partner.accessToken)).find((r) => r.id === route.id);
  const otherRoutes = async () => response(await f.read(myRoutes, other.accessToken));
  const apiOrigin = await f.api.listen({ host: '127.0.0.1', port: 0 });
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: {
      host: '127.0.0.1',
      port: 4186,
      strictPort: true,
      proxy: { '/v1': { target: apiOrigin } },
    },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const b = await chromium.launch({ executablePath: process.env.OPS_TEST_CHROME, headless: true });
  t.after(() => b.close());
  const observed = new Map();
  async function openUser(tokens, path) {
    const context = await b.newContext({ viewport: { width: 1440, height: 1024 } });
    await context.addInitScript((token) => {
      if (!sessionStorage.getItem('test-session-started')) {
        sessionStorage.setItem('trotxi.ops.refresh', token);
        sessionStorage.setItem('test-session-started', '1');
      }
    }, tokens.refreshToken);
    const page = await context.newPage();
    page.on('response', (res) => {
      const url = new URL(res.url());
      if (url.origin === origin && url.pathname.startsWith('/v1/') && res.ok()) {
        const methods = observed.get(page);
        methods.add(res.request().method() + ' ' + url.pathname);
      }
    });
    observed.set(page, new Set());
    page.setDefaultTimeout(20000);
    await page.goto(origin + path);
    return page;
  }
  const observerPage = await openUser(partner, '/fleet');
  async function seeStops(stage, expected) {
    const data = await partnerRoute();
    assert.deepEqual(data.publishedDirections, [
      {
        direction: 'outbound',
        stops: [
          { name: expected, location: point },
          { name: 'Terminus', location: end },
        ],
      },
    ]);
    assert.ok(!(await otherRoutes()).some((r) => r.id === route.id));
    if (stages.length) await observerPage.reload();
    await observerPage.getByRole('button', { name: 'Routes', exact: true }).click();
    const record = observerPage
      .locator('section[aria-label="Routes"] > ul > li')
      .filter({ hasText: route.name });
    await record.getByText('Published stops', { exact: true }).click();
    await record.getByText(expected, { exact: true }).waitFor();
    const visible = await record.locator('ol li').allTextContents();
    assert.deepEqual(visible, [expected, 'Terminus']);
    if (capture) await observerPage.screenshot({ path: resolve(capture, stage + '.png') });
    stages.push({ stage, visibleStops: visible });
  }
  await seeStops('01-published-baseline', 'Old station');
  const workingState = {
    stopIds: [stop.id, terminal.id],
    stopNames: ['Old station', null],
    activeLeg: 0,
    legs: [{ waypoints: [], reviewed: true }],
    selectedStopId: null,
    waypointLatitude: '',
    waypointLongitude: '',
    camera: null,
  };
  response(
    await command(editor.accessToken, 'POST', checkpoint, {
      expectedRevision: 0,
      draft: workingState,
    }),
  );
  const staffPath = '/network?step=patterns&route=' + route.id + '&pattern=' + pattern.id;
  const editorPage = await openUser(editor, staffPath);
  await editorPage.getByRole('button', { name: 'Resume draft' }).click();
  const form = editorPage.getByRole('dialog', { name: 'Create pattern version' });
  const occurrence = form.locator('.route-draft-stops > li').first();
  await occurrence.getByText('Rename stop', { exact: true }).click();
  await occurrence.getByLabel('Stop 1 name for this route').fill('East gate');
  if (capture) await form.screenshot({ path: resolve(capture, 'staff-draft.png') });
  await form.getByRole('button', { name: 'Save draft', exact: true }).click();
  const receipt = editorPage.getByRole('button', { name: 'Close draft receipt' });
  await receipt.click();
  assert.deepEqual(response(await f.read(checkpoint, editor.accessToken)).draft.stopNames, [
    'East gate',
    null,
  ]);
  await seeStops('02-working-draft', 'Old station');
  await form.getByRole('button', { name: 'Save version', exact: true }).click();
  const confirmSave = editorPage.getByRole('dialog', { name: 'Save a route version?' });
  await confirmSave.getByRole('button', { name: 'Save version', exact: true }).click();
  await editorPage.getByRole('dialog', { name: 'Route version saved' }).waitFor();
  const next = response(await f.read(versions, editor.accessToken)).find(
    (v) => v.state === 'draft',
  );
  assert.equal(next.stops[0].name, 'East gate');
  assert.equal((await publish(editor.accessToken, next, iso(-2000))).statusCode, 403);
  assert.equal(
    (
      await command(
        editor.accessToken,
        'PATCH',
        '/v1/ops/stops/' + stop.id,
        { name: 'East gate' },
        stop.editToken,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await command(publisher.accessToken, 'POST', versions, version('Other name'))).statusCode,
    403,
  );
  assert.equal((await f.read(versions, partner.accessToken)).statusCode, 403);
  assert.equal((await publish(partner.accessToken, next, iso(-2000))).statusCode, 403);
  await seeStops('03-version-awaiting-publication', 'Old station');
  // An explicitly dual-authorised member still needs someone else to release their draft.
  await approve(editor, 'publish_routes');
  const self = await publish(editor.accessToken, next, iso(-1000));
  assert.equal(self.statusCode, 403, self.body);
  assert.equal(self.json().error.code, 'independent_publisher_required');
  const publisherPage = await openUser(publisher, staffPath);
  await publisherPage.getByRole('button', { name: /Revision 2/ }).click();
  assert.equal(
    await publisherPage.getByRole('button', { name: 'New version', exact: true }).count(),
    0,
  );
  await publisherPage.getByRole('button', { name: 'Publish revision' }).click();
  const release = publisherPage.getByRole('dialog', { name: 'Publish pattern version' });
  await release.getByLabel('Effective from (Accra time, GMT)').fill(iso(-60000).slice(0, 16));
  await release.getByLabel('Reason').fill('Verified the new stop name');
  await release.getByRole('button', { name: 'Publish', exact: true }).click();
  const confirmation = publisherPage.getByRole('dialog', { name: 'Publish this route?' });
  if (capture) await confirmation.screenshot({ path: resolve(capture, 'staff-publication.png') });
  await confirmation.getByRole('button', { name: 'Publish route' }).click();
  await publisherPage.getByRole('dialog', { name: 'Route published' }).waitFor();
  await seeStops('04-published-change', 'East gate');
  const future = response(
    await command(editor.accessToken, 'POST', versions, version('Future platform')),
    201,
  );
  response(await publish(publisher.accessToken, future, iso(86400000)));
  await seeStops('05-future-publication', 'East gate');
  const sent = (page, method, suffix) =>
    [...observed.get(page)].some(
      (entry) => entry.startsWith(method + ' ') && entry.endsWith(suffix),
    );
  const wireChecks = {
    observerReadOwnFleet: sent(observerPage, 'GET', '/my-fleet/routes'),
    editorSavedDraft: sent(editorPage, 'POST', '/working-draft'),
    publisherPublishedVersion: sent(publisherPage, 'POST', '/publish'),
  };
  for (const [action, passed] of Object.entries(wireChecks)) {
    assert.ok(passed, 'Browser must complete an HTTP request for ' + action);
  }
  if (capture) {
    await writeFile(resolve(capture, 'results.json'), JSON.stringify(stages, null, 2) + '\n');
    await writeFile(
      resolve(capture, 'http-checks.json'),
      JSON.stringify(wireChecks, null, 2) + '\n',
    );
  }
});
