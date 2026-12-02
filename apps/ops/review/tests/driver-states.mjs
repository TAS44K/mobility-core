import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { checkCompanionDriverSearch } from './companion-search.mjs';

// Use the regular Ops build pointed at this loopback fixture origin.
const api = 'http://127.0.0.1:4186';
process.env.VITE_API_BASE_URL = api;
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.OPS_TEST_CHROME, headless: true });
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
    const driver = {
      id: 'fixture-driver',
      name: 'Fixture Driver',
      fleetOperator: {
        id: 'a40d1843-69f7-4383-a489-709347b45540',
        name: 'Fixture Transport Company',
      },
      archived: false,
      availableNow: false,
    };
    let complete = false;
    const restoreSession = (appearance) => {
      sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only');
      localStorage.setItem('trotxi-ops-appearance', appearance);
    };
    const fixtureResponse = async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.origin !== api) return route.abort();
      const responses = {
        '/v1/auth/refresh': {
          account: { id: 'fixture', role: 'admin', name: 'Test operator' },
          accessToken: 'test',
          refreshToken: 'test',
        },
        '/v1/auth/passkeys': { registered: true, verified: true },
        '/v1/ops/drivers': [
          driver,
          {
            ...driver,
            id: 'other',
            fleetOperator: null,
            name: 'Second driver',
            availableNow: complete ? false : null,
          },
        ],
        '/v1/ops/vehicles': [],
        '/v1/ops/overview': {
          trips: [driver.id, 'other'].map((driverId, index) => ({
            tripId: 'trip-' + driverId,
            driverId,
            status: 'active',
            vehiclePlate: 'Test ' + index,
            lastPosition: { latitude: 5.6 + index * 0.01, longitude: -0.19 },
          })),
        },
      };
      if (!Object.hasOwn(responses, url.pathname))
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Unavailable in fixture' } },
        });
      return route.fulfill({ json: { data: responses[url.pathname] } });
    };
    await page.addInitScript(restoreSession, theme);
    await page.route('**/*', fixtureResponse);
    await page.goto(origin + '/drivers');
    const region = (name) => page.getByRole('region', { name, exact: true });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const box = async (target, expected, label) => {
      await target.waitFor();
      const actual = await target.boundingBox();
      assert.ok(actual, label);
      console.log(theme, label, JSON.stringify(actual));
      for (const [i, key] of ['x', 'y', 'width', 'height'].entries()) {
        assert.ok(Math.abs(actual[key] - expected[i]) <= 2, label + ' ' + key);
      }
    };
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    const available = page
      .getByRole('group', { name: 'Available now', exact: true })
      .locator('strong');
    assert.equal(await available.innerText(), '—');
    await button('Expand map').click();
    await box(region('Driver coverage · live'), [114, 228, 1299, 764], 'expanded coverage');
    assert.equal(await region('Driver roster').isVisible(), false);
    await page.getByText('2 reported trip positions', { exact: true }).waitFor();
    await button('Map layers').click();
    const locations = page.getByRole('checkbox', { name: 'Locations' });
    await locations.uncheck();
    assert.equal(await locations.isChecked(), false);
    await locations.check();
    await button('Map layers').click();
    if (process.env.OPS_EVIDENCE_DIR)
      await page.screenshot({ path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-expanded.png' });
    await box(button('Back to driver roster'), [1165, 928, 220, 42], 'return to roster');
    await button('Back to driver roster').click();
    const search = page.getByRole('searchbox', { name: 'Find a driver' });
    await search.fill('tRaNsPoRt CoMp');
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Second driver/i }).count(), 0);
    await page.getByText('Fixture Transport Company', { exact: true }).waitFor();
    await search.fill('unmatched test query');
    const empty = region('Driver search results');
    await page.getByText('0 matching drivers', { exact: true }).waitFor();
    await box(empty, [509, 228, 904, 764], 'no results');
    await box(empty.locator('h2'), [549, 529, 824, 36], 'empty heading');
    await box(empty.locator('p'), [549, 585, 824, 44], 'empty description');
    await box(button('Clear search'), [871, 649, 180, 42], 'clear search');
    if (process.env.OPS_EVIDENCE_DIR)
      await page.screenshot({ path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-empty.png' });
    await button('Clear search').click();
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    assert.equal(await search.inputValue(), '');
    complete = true;
    await page.reload();
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    assert.equal(await available.innerText(), '0');
    await page.close();
    const touch = await browser.newContext({ isMobile: true, hasTouch: true, colorScheme: theme });
    try {
      await touch.addInitScript(restoreSession, theme);
      await touch.route('**/*', fixtureResponse);
      await checkCompanionDriverSearch(await touch.newPage(), origin, theme);
    } finally {
      await touch.close();
    }
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
