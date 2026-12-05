import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { fleetAccessFixture } from '../../../../services/api-next/tests/helpers/fleet-access-fixture.ts';
const ops = fileURLToPath(new URL('../..', import.meta.url));
const out = process.env.OPS_EVIDENCE_DIR;
test('OPS-FLEET-ACCESS-02 two Google-linked operators monitor only their assets on all three layouts', async (t) => {
  const server = await preview({
    configFile: false,
    root: ops,
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const b = await chromium.launch({ headless: true, executablePath: process.env.OPS_TEST_CHROME });
  t.after(() => b.close());
  const evidence = [];
  if (out) mkdirSync(out, { recursive: true });
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      const f = await fleetAccessFixture(t);
      assert.equal((await f.grant(f.north.id, f.first)).statusCode, 200);
      assert.equal((await f.grant(f.south.id, f.second)).statusCode, 200);
      for (const [id, company, own, other, ownRoute, foreignRoute] of [
        [
          f.first,
          f.north,
          f.northVan.plate,
          f.southVan.plate,
          'Northern Review Corridor',
          'Southern Review Corridor',
        ],
        [
          f.second,
          f.south,
          f.southVan.plate,
          f.northVan.plate,
          'Southern Review Corridor',
          'Northern Review Corridor',
        ],
      ]) {
        const c = await b.newContext({ viewport: { width, height }, hasTouch: width < 1100 });
        await c.addInitScript(
          (theme) => localStorage.setItem('trotxi-ops-appearance', theme),
          theme,
        );
        const requested = [];
        await c.route('**/*', async (route) => {
          const req = route.request(),
            url = new URL(req.url());
          if (url.origin === origin) return route.continue();
          if (url.href === 'https://accounts.google.com/gsi/client') {
            const token = f.identities.get(id);
            return route.fulfill({
              contentType: 'text/javascript',
              body: `let complete;window.google={accounts:{id:{initialize(o){complete=o.callback},renderButton(host){const b=document.createElement('button');b.textContent='Continue with Google';b.onclick=()=>complete({credential:${JSON.stringify(token)}});host.append(b)}}}}`,
            });
          }
          if (url.origin !== 'http://127.0.0.1:4186') return route.abort();
          requested.push(url.pathname);
          const res = await f.api.inject({
            method: req.method(),
            url: url.pathname + url.search,
            headers: req.headers(),
            ...(req.postData() ? { payload: req.postData() } : {}),
          });
          return route.fulfill({
            status: res.statusCode,
            contentType: 'application/json',
            body: res.body,
          });
        });
        const page = await c.newPage();
        page.setDefaultTimeout(8500);
        await page.goto(origin + '/fleet?operator=' + (id === f.first ? f.south.id : f.north.id));
        await page.getByText(/Operating partner staff have read-only Observer access/).waitFor();
        await page.getByRole('button', { name: 'Continue with Google' }).click();
        await page.getByRole('heading', { name: company.name, exact: true }).waitFor();
        await page.getByText('Operating partner · Observer', { exact: true }).waitFor();
        await page.getByText(own, { exact: true }).waitFor();
        assert.equal(await page.getByText(other, { exact: true }).count(), 0);
        assert.equal(
          await page.getByText('No active trip', { exact: true }).count(),
          id === f.first ? 1 : 2,
        );
        assert.equal(await page.getByRole('link', { name: 'Dispatch' }).count(), 0);
        assert.equal(await page.getByRole('button', { name: 'Edit route' }).count(), 0);
        await page.getByRole('button', { name: 'Routes', exact: true }).click();
        await page.getByText(ownRoute, { exact: true }).waitFor();
        assert.equal(await page.getByText(foreignRoute, { exact: true }).count(), 0);
        await page.reload();
        await page.getByText(own, { exact: true }).waitFor();
        assert.equal(await page.getByRole('heading', { name: company.name }).count(), 1);
        const dx = await page.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        );
        assert.equal(dx, 0);
        if (out && id === f.first)
          await page.screenshot({ path: resolve(out, `operator-${width}-${theme}.png`) });
        if (id === f.first) {
          assert.equal((await f.grant(f.north.id, f.first, 'revoke')).statusCode, 200);
          await page.reload();
          await page.getByRole('button', { name: 'Continue with Google' }).waitFor();
          assert.equal(await page.getByText(own, { exact: true }).count(), 0);
          await page.getByRole('button', { name: 'Continue with Google' }).click();
          await page.getByText('This account has not been invited to Trotxi Operations.').waitFor();
        } else {
          await page.getByRole('button', { name: 'Sign out' }).click();
          await page.getByRole('button', { name: 'Continue with Google' }).waitFor();
        }
        assert.ok(
          requested.includes('/v1/auth/ops/google') && requested.includes('/v1/auth/refresh'),
        );
        assert.equal(
          requested.some((p) => p.startsWith('/v1/ops/') && !p.startsWith('/v1/ops/my-fleet')),
          false,
        );
        evidence.push({
          width,
          height,
          theme,
          company: company.name,
          ownVehicleVisible: true,
          foreignVehicleVisible: false,
          ownRouteVisible: true,
          foreignRouteVisible: false,
          reloadVerified: true,
          endedBy: id === f.first ? 'revocation' : 'sign out',
          horizontalOverflow: dx,
        });
        await c.close();
      }
    }
  if (out)
    writeFileSync(resolve(out, 'operator-measurements.json'), JSON.stringify(evidence, null, 2));
});
