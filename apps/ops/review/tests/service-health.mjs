import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { reliefAssignmentFixture } from '../../../../services/api-next/tests/helpers/relief-assignment-fixture.ts';

test('OPS-DISPATCH-GPS-01 observed service health through selected departures', async (t) => {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME,
    headless: true,
  });
  t.after(() => browser.close());
  const out = process.env.OPS_EVIDENCE_DIR,
    report = [];
  if (out) mkdirSync(out, { recursive: true });
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      const f = await reliefAssignmentFixture(t),
        ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1200 });
      try {
        await ctx.addInitScript((theme) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'isolated-review');
          localStorage.setItem('trotxi-ops-appearance', theme);
        }, theme);
        let refuseOverview = false;
        await ctx.route('**/*', async (route) => {
          const req = route.request(),
            url = new URL(req.url());
          if (url.origin === origin) return route.continue();
          if (url.origin !== 'http://127.0.0.1:4186') return route.abort();
          if (url.pathname === '/v1/auth/refresh')
            return route.fulfill({
              json: {
                data: {
                  accessToken: f.staffToken,
                  refreshToken: 'isolated-review',
                  account: { id: f.adminId, role: 'admin', displayName: 'Review dispatcher' },
                },
              },
            });
          if (url.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          if (refuseOverview && url.pathname === '/v1/ops/overview')
            return route.fulfill({
              status: 503,
              json: { error: { message: 'Review read interrupted' } },
            });
          assert.equal(req.method(), 'GET');
          const res = await f.app.inject({
            method: req.method(),
            url: url.pathname + url.search,
            headers: req.headers(),
            ...(req.postData() ? { payload: req.postData() } : {}),
          });
          if (res.statusCode >= 400)
            console.log(
              req.method(),
              url.pathname + url.search,
              res.statusCode,
              res.json().error?.message,
            );
          return route.fulfill({
            status: res.statusCode,
            contentType: 'application/json',
            body: res.body,
          });
        });
        const page = await ctx.newPage();
        const url = origin + '/trips?date=' + f.date + '&trip=' + f.tripId;
        const metric = page.getByRole('group', { name: 'Service health' });
        const label = metric.locator('strong');
        const observations = [];
        async function measure(expected) {
          await page.goto(url);
          await metric.getByText(expected, { exact: true }).waitFor({ timeout: 15000 });
          const geometry = await metric.evaluate((e) => ({
            width: e.clientWidth,
            overflow: e.scrollWidth - e.clientWidth,
            pageOverflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
          }));
          assert.equal(geometry.overflow, 0);
          assert.equal(geometry.pageOverflow, 0);
          observations.push({ value: await label.innerText(), ...geometry });
        }
        await measure('Not started');
        await f.owner.query("UPDATE app.trips SET status='active',started_at=now() WHERE id=$1", [
          f.tripId,
        ]);
        await measure('No GPS fix');
        await f.owner.query(
          `WITH event AS (
          INSERT INTO app.trip_positions(trip_id,client_fix_id,captured_at,effective_captured_at,received_at,location,payload_digest)
          VALUES ($1,gen_random_uuid(),now()-interval '7 minutes',now()-interval '7 minutes',now(),ST_SetSRID(ST_MakePoint(-0.2,5.6),4326),repeat('a',64))
          RETURNING *)
          INSERT INTO app.trip_live_positions(trip_id,position_id,effective_captured_at,received_at,location)
          SELECT trip_id,id,effective_captured_at,received_at,location FROM event`,
          [f.tripId],
        );
        await measure('GPS stale · 7 min old');
        refuseOverview = true;
        await page.reload();
        await metric.getByText('Tracking unavailable', { exact: true }).first().waitFor();
        assert.equal(await label.innerText(), '—');
        refuseOverview = false;
        await measure('GPS stale · 7 min old');
        await metric.screenshot({ path: out + '/' + width + '-' + theme + '.png' });
        report.push({
          width,
          height,
          theme,
          observations,
          failedRead: '—',
          retry: 'restored',
          fixtureTrip: f.tripId,
        });
        writeFileSync(out + '/sessions.json', JSON.stringify(report, null, 2));
      } finally {
        await ctx.close();
      }
    }
});
