import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// Serve the real Ops build. All API writes are intercepted inside this test.
const api = 'http://127.0.0.1:4186';
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
    page.setDefaultTimeout(10000);
    const stops = [],
      loads = [],
      errors = [];
    page.on('pageerror', (err) => {
      errors.push(String(err));
      console.error(err.message);
    });
    await page.addInitScript((mode) => {
      localStorage.setItem('trotxi-ops-appearance', mode);
      sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only');
    }, theme);
    await page.route('**/*', (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (url.origin === origin && req.method() === 'GET') {
        if (path.endsWith('.bin')) loads.push(path);
        return route.continue();
      }
      if (url.origin !== api) return route.abort();
      if (path === '/bootstrap') return route.fulfill({ json: {} });
      if (path === '/v1/ops/stops' && req.method() === 'POST') {
        assert.ok(req.headers()['idempotency-key']);
        const stop = {
          ...req.postDataJSON(),
          id: 's' + stops.length,
          archived: false,
          editToken: 'test',
        };
        stops.push(stop);
        return route.fulfill({ status: 201, json: { data: stop } });
      }
      if (path === '/v1/ops/stops/s0' && req.method() === 'PATCH') {
        assert.ok(req.headers()['idempotency-key']);
        assert.equal(req.headers()['if-match'], 'test');
        stops[0] = { ...stops[0], ...req.postDataJSON(), editToken: 'changed' };
        return route.fulfill({ json: { data: stops[0] } });
      }
      if (req.method() !== 'GET' && path !== '/v1/auth/refresh')
        errors.push(req.method() + ' ' + path);
      const records = {
        '/v1/auth/refresh': {
          account: { id: 'fixture', role: 'admin', name: 'Test operator' },
          accessToken: 'test',
          refreshToken: 'test',
        },
        '/v1/auth/passkeys': { registered: true, verified: true },
        '/v1/ops/audit/access-options': {
          routePermissions: [
            { scope: 'edit_route_drafts', currentAccess: 'granted' },
            { scope: 'publish_routes', currentAccess: 'granted' },
          ],
        },
        '/v1/ops/overview': { trips: [] },
        '/v1/ops/routes': [
          { id: 'one', name: 'Madina – Circle', archived: false, patternIds: ['outbound'] },
        ],
        '/v1/ops/stops': stops,
        '/v1/ops/route-patterns': [{ id: 'outbound', direction: 'outbound', routeId: 'one' }],
        '/v1/ops/route-patterns/outbound/working-draft': {
          patternId: 'outbound',
          revision: 0,
          savedAt: null,
          draft: null,
        },
      };
      return route.fulfill({ json: { data: records[path] ?? [], page: { nextCursor: null } } });
    });
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const snap = async (state) => {
      if (!process.env.OPS_EVIDENCE_DIR) return;
      await page.waitForTimeout(600);
      await page.screenshot({
        path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-' + state + '.png',
      });
    };
    try {
      await page.goto(origin + '/network?step=patterns&route=one&pattern=outbound');
      await btn('New version').click();
      await btn('Place new stop').click();
      const map = page.locator('.rk-stop-map canvas');
      await map.waitFor();
      const lat = page.getByLabel('Latitude', { exact: true }),
        lon = page.getByLabel('Longitude', { exact: true });
      assert.equal(await lat.inputValue(), '');
      assert.ok(await btn('Create and add').isDisabled());
      assert.deepEqual(loads, []);
      await map.click({ position: { x: 105, y: 144 } });
      const pin = page.locator('.rk-stop-pin');
      await pin.waitFor();
      const before = await lon.inputValue();
      assert.ok(before);
      const b = await pin.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 3);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2 + 50, b.y + b.height / 3 + 30, { steps: 10 });
      await page.mouse.up();
      const dragged = await lon.inputValue();
      assert.ok(Number(dragged) > Number(before));
      await pin.press('Shift+ArrowRight');
      assert.ok(Number(await lon.inputValue()) > Number(dragged));
      await btn('Cancel').click();
      assert.equal(stops.length, 0);
      const search = page.getByRole('combobox', { name: 'Find a place in Greater Accra' });
      for (const [i, term] of ['Madina Station', 'Circle Post Office'].entries()) {
        await btn('Place new stop').click();
        await search.fill(term);
        const result = page.getByRole('option', { name: new RegExp('^' + term, 'i') }).first();
        await result.waitFor();
        if (i === 0) {
          await snap('search');
          await search.press('ArrowDown');
          await search.press('Enter');
        } else await result.click();
        await pin.waitFor();
        assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), term);
        const location = {
          latitude: Number(await lat.inputValue()),
          longitude: Number(await lon.inputValue()),
        };
        assert.equal(stops.length, i);
        if (i === 0) {
          for (const [width, height] of [
            [1440, 1024],
            [768, 1024],
            [390, 844],
            [320, 568],
            [1440, 1024],
          ]) {
            await page.setViewportSize({ width, height });
            await page.waitForTimeout(245);
            assert.ok(
              await page
                .locator('.rk-stop-fields')
                .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            );
            await snap('pin-' + width);
          }
        }
        await btn('Create and add').click();
        await btn('Return to draft').click();
        assert.deepEqual(stops[i].location, location);
        assert.equal(stops[i].name, term);
      }
      await btn('Use suggested road').waitFor();
      assert.ok(await btn('Confirm this leg follows the planned road').isDisabled());
      assert.equal(loads.filter((url) => url.includes('accra-places')).length, 1);
      assert.equal(loads.filter((url) => url.includes('accra-roads')).length, 1);
      await btn('Use suggested road').scrollIntoViewIfNeeded();
      await page.getByText(/Suggested road · About \d+\.\d km/).waitFor();
      await snap('suggestion');
      if (theme === 'dark') {
        await page.setViewportSize({ width: 390, height: 844 });
        await btn('Expand map').click();
        await btn('Show controls').waitFor();
        await snap('mobile-road');
        await btn('Show controls').click();
        await page.setViewportSize({ width: 1440, height: 1024 });
      }
      await btn('Use suggested road').click();
      await btn('Clear leg').waitFor();
      await page.getByText('0 of 1 leg reviewed', { exact: true }).waitFor();
      await btn('Confirm this leg follows the planned road').click();
      await page.getByText('1 of 1 leg reviewed', { exact: true }).waitFor();
      await snap('reviewed');
      await btn('Cancel').click();
      await btn('Discard changes').click();
      await page.goto(origin + '/network?step=stops&route=one');
      await btn('New stop').click();
      await search.fill('12 Oxford Street, Osu');
      await page
        .getByRole('option', { name: /Number unverified/i })
        .first()
        .waitFor();
      await search.press('Escape');
      await btn('Cancel').click();
      const row = page.getByRole('row').filter({ hasText: 'Madina Station' });
      await row.getByRole('button', { name: 'Select' }).click();
      await btn('Edit stop').click();
      await pin.waitFor();
      await lat.fill('5.6761');
      await btn('Centre map on coordinates').click();
      await btn('Save').click();
      await row.getByText(/5.67610/).waitFor();
      assert.equal(stops.length, 2);
      assert.equal(stops[0].editToken, 'changed');
      assert.deepEqual(errors, []);
      console.log(theme, 'completed');
    } catch (err) {
      await snap('failure');
      console.error((await page.locator('body').innerText()).slice(-780));
      throw err;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
