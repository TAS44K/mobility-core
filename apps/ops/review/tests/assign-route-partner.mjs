import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { routePartnerFixture } from '../../../../services/api-next/tests/helpers/route-partner-fixture.ts';
const root = fileURLToPath(new URL('../..', import.meta.url));
const out = process.env.OPS_EVIDENCE_DIR;
test('OPS-ROUTE-PARTNER-ASSIGN selects, cancels, confirms and reopens in the route console', async (t) => {
  const server = await preview({
    configFile: false,
    root,
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const b = await chromium.launch({ executablePath: process.env.OPS_TEST_CHROME, headless: true });
  t.after(() => b.close());
  const results = [];
  if (out) mkdirSync(out, { recursive: true });
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      const f = await routePartnerFixture(t);
      const c = await b.newContext({ viewport: { width, height }, hasTouch: width < 1200 });
      await c.addInitScript((theme) => {
        sessionStorage.setItem('trotxi.ops.refresh', 'local-review');
        localStorage.setItem('trotxi-ops-appearance', theme);
      }, theme);
      await c.route('**/*', async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (url.origin === origin) return route.continue();
        if (url.origin !== 'http://127.0.0.1:4186') return route.abort();
        if (url.pathname === '/v1/auth/refresh')
          return route.fulfill({
            json: {
              data: {
                accessToken: 'review-admin',
                refreshToken: 'local-review',
                account: { id: f.adminId, role: 'admin', displayName: 'Review operator' },
              },
            },
          });
        if (url.pathname === '/v1/auth/passkeys')
          return route.fulfill({ json: { data: { registered: true, verified: true } } });
        if (req.method() !== 'GET')
          assert.equal(url.pathname, '/v1/ops/trips/' + f.tripId + '/assignment');
        const reply = await f.app.inject({
          method: req.method(),
          url: url.pathname + url.search,
          headers: req.headers(),
          ...(req.postData() ? { payload: req.postData() } : {}),
        });
        if (reply.statusCode >= 400)
          console.log(req.method(), url.pathname, reply.statusCode, reply.json().error?.code);
        return route.fulfill({
          status: reply.statusCode,
          contentType: 'application/json',
          body: reply.body,
        });
      });
      const page = await c.newPage();
      page.setDefaultTimeout(7000);
      const address = origin + '/network?step=routes&route=' + f.routeId;
      await page.goto(address);
      const launch = page.getByRole('button', { name: 'Assign partner', exact: true });
      await launch.click().catch(async (e) => {
        console.log((await page.locator('body').innerText()).slice(-850));
        throw e;
      });
      const modal = page.getByRole('dialog', { name: 'Assign vehicle & operator' });
      await modal.waitFor();
      await modal.getByRole('button', { name: /Coastal Review Fleet/ }).click();
      await modal.getByText('No owned vehicles recorded.').waitFor();
      assert.equal(
        await modal.getByRole('button', { name: 'Confirm assignment' }).isEnabled(),
        false,
      );
      await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
      await launch.click();
      const search = modal.getByRole('searchbox');
      await modal.getByRole('button', { name: 'Focus operator search' }).click();
      assert.equal(await search.evaluate((e) => document.activeElement === e), true);
      await search.fill('TEST-S24');
      await modal.getByRole('button', { name: /Southern Review Fleet/ }).click();
      await modal.getByText('This vehicle has an overlapping trip.').waitFor();
      assert.equal(
        await modal.getByRole('button', { name: 'Confirm assignment' }).isEnabled(),
        false,
      );
      await search.fill('TEST-S20');
      await modal.getByRole('button', { name: /Southern Review Fleet/ }).click();
      await modal.getByText('Ready to assign', { exact: true }).waitFor();
      await search.fill('');
      const rect = await modal.boundingBox();
      const header = await modal.locator('header').boundingBox(),
        footer = await modal.locator('footer').boundingBox();
      const overflow = await modal.evaluate((e) => Math.max(0, e.scrollWidth - e.clientWidth));
      const outside = await page.evaluate(() =>
        Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      );
      assert.equal(overflow, 0);
      assert.equal(outside, 0);
      assert.ok(
        rect.x >= 0 &&
          rect.x + rect.width <= width &&
          footer.y + footer.height <= height &&
          header.y >= 0,
      );
      if (width === 1440) {
        assert.deepEqual(rect, { x: 400, y: 152, width: 700, height: 720 });
        const ready = await modal.locator('.partner-readiness').boundingBox();
        assert.ok(
          ready.y + ready.height <= footer.y,
          'Readiness must be visible above the buttons',
        );
      }
      if (out) await page.screenshot({ path: resolve(out, `assign-${width}-${theme}.png`) });
      const before = (
        await f.owner.query('SELECT count(*)::int AS n FROM app.route_partner_assignment_events')
      ).rows[0].n;
      await modal.getByRole('button', { name: 'Confirm assignment' }).click();
      await page.getByText(/Assigned Southern Review Fleet · TEST-S20/).waitFor();
      await modal.waitFor({ state: 'hidden' });
      await launch.waitFor();
      await page.waitForFunction(
        () => document.activeElement?.textContent?.trim() === 'Assign partner',
      );
      await launch.click();
      await modal.getByRole('button', { name: 'Cancel' }).click();
      await launch.waitFor();
      await page.reload();
      await launch.click();
      await modal.getByText('Ready to assign', { exact: true }).waitFor();
      assert.match(await modal.locator('.partner-selection').innerText(), /TEST-S20/);
      const after = (
        await f.owner.query('SELECT count(*)::int AS n FROM app.route_partner_assignment_events')
      ).rows[0].n;
      assert.equal(after, before + 1);
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden' });
      results.push({
        width,
        height,
        theme,
        dialog: rect,
        header: header.height,
        footer: footer.height,
        dialogHorizontalOverflow: overflow,
        pageHorizontalOverflow: outside,
        auditEvents: after - before,
        accessibleReturnAfterConfirm: true,
      });
      await c.close();
    }
  if (out)
    writeFileSync(resolve(out, 'assign-measurements.json'), JSON.stringify(results, null, 2));
});
