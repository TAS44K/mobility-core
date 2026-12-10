import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const api = 'http://127.0.0.1:4186';
process.env.VITE_API_BASE_URL = api;
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.OPS_TEST_CHROME, headless: true });
  for (const appearance of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
    const partner = {
      id: 'fixture-north',
      name: 'Fixture Transport',
      fleetDesk: 'North desk',
      phone: null,
      email: null,
    };
    let unavailable = false;
    await page.addInitScript((theme) => {
      sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only');
      localStorage.setItem('trotxi-ops-appearance', theme);
    }, appearance);
    await page.route('**/*', async (route) => {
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
        '/v1/ops/routes': ['West', 'North'].map((name) => ({
          id: name,
          name,
          archived: false,
          patternIds: [],
        })),
        '/v1/ops/stops': [],
        '/v1/ops/route-patterns': [],
        '/v1/ops/service-schedules': [],
        '/v1/ops/commute-slots': [],
        '/v1/ops/overview': { trips: [] },
        '/v1/ops/network/service-day': { date: new Date().toISOString().slice(0, 10), routes: [] },
        '/v1/ops/routes/West/partner': { routeId: 'West', operator: null },
        ...(!unavailable && {
          '/v1/ops/routes/North/partner': { routeId: 'North', operator: partner },
        }),
        '/v1/ops/fleet-companies/fixture-north': {
          operator: partner,
          region: null,
          recordedVehicles: 0,
        },
      };
      if (!(url.pathname in responses))
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Unavailable in fixture' } },
        });
      return route.fulfill({ json: { data: responses[url.pathname] } });
    });
    await page.goto(origin + '/network');
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const modal = page.getByRole('dialog', { name: 'Contact operator' });
    await btn('Vehicles').click();
    await btn('Contact operator').click();
    await modal.getByText('Unknown company').waitFor();
    assert.equal(await btn('Open operator profile').isDisabled(), true);
    await page.keyboard.press('Escape');
    await page
      .getByRole('region', { name: 'Service routes' })
      .getByRole('button', { name: /North/ })
      .click();
    await btn('Contact operator').click();
    await modal.getByText('Contact details not added').waitFor();
    await modal.getByText('North desk').waitFor();
    const fields = modal.locator('dl > div');
    const regions = [
      modal,
      fields.nth(0),
      fields.nth(1),
      fields.nth(2),
      btn('Back to route'),
      btn('Open operator profile'),
    ];
    const figma = [
      [380, 243.5, 680, 537],
      [408, 353.5, 610, 75],
      [408, 442.5, 610, 75],
      [408, 531.5, 610, 75],
      [408, 710.5, 208, 42],
      [628, 710.5, 404, 42],
    ];
    for (const [i, region] of regions.entries()) {
      const box = await region.boundingBox();
      const actual = ['x', 'y', 'width', 'height'].map((k) => box[k]);
      console.log(appearance, i, JSON.stringify(actual));
      assert.ok(actual.every((n, index) => Math.abs(n - figma[i][index]) <= 2));
    }
    if (process.env.OPS_EVIDENCE_DIR)
      await page.screenshot({
        path: process.env.OPS_EVIDENCE_DIR + '/' + appearance + '-contact.png',
      });
    await btn('Open operator profile').click();
    await page.waitForURL('**/fleet?operator=fixture-north&route=North');
    await page.getByRole('heading', { name: /Fleet owner$/ }).waitFor();
    assert.equal(
      await page
        .getByRole('group', { name: 'Owned vehicles', exact: true })
        .locator('strong')
        .innerText(),
      '0',
    );
    assert.equal(
      await page.getByRole('textbox', { name: 'Fleet desk', exact: true }).inputValue(),
      'North desk',
    );
    if (process.env.OPS_EVIDENCE_DIR)
      await page.screenshot({
        path: process.env.OPS_EVIDENCE_DIR + '/' + appearance + '-profile.png',
      });
    await page.goBack();
    const north = page.getByRole('region', { name: 'North', exact: true });
    await north.getByRole('button', { name: 'Contact operator' }).waitFor({ timeout: 5000 });
    await page.reload();
    await north.getByRole('button', { name: 'Contact operator' }).waitFor();
    await page.goForward();
    await page.getByRole('textbox', { name: 'Fleet desk', exact: true }).waitFor();
    assert.equal(
      await page.getByRole('textbox', { name: 'Fleet desk', exact: true }).inputValue(),
      'North desk',
    );
    unavailable = true;
    await page.getByRole('link', { name: 'Back to route' }).click();
    await page
      .getByRole('region', { name: 'North', exact: true })
      .getByRole('button', { name: 'Contact operator' })
      .click();
    await modal.getByText('Operator details could not be loaded.').waitFor();
    unavailable = false;
    partner.email = 'north@example.invalid';
    await btn('Retry operator details').click();
    await modal.getByText('north@example.invalid').waitFor();
    await btn('Back to route').click();
    assert.equal(await modal.count(), 0);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
