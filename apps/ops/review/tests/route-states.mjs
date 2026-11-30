import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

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
    const patterns = ['outbound', 'return'].map((direction) => ({
      id: direction,
      direction,
      routeId: 'one',
      publishedVersionId: direction + '-v1',
    }));
    const schedules = ['06:00', '06:15', '06:45'].map((localDeparture) => ({
      patternId: 'outbound',
      patternVersionId: 'outbound-v1',
      serviceWindow: 'morning',
      weekdays: [1, 2, 3, 4, 5],
      localDeparture,
      effectiveFrom: '2020-01-01',
      effectiveTo: null,
    }));
    let returnAvailable = false;
    let incidentsAvailable = false;
    let boardAvailable = true;
    let description = 'Original description';
    let patchCount = 0;
    const trips = [
      { tripId: 'active-a', vehicleId: 'first', capacity: 24, confirmed: 17, status: 'active' },
      { tripId: 'active-b', vehicleId: 'second', capacity: 32, confirmed: 32, status: 'active' },
      { tripId: 'later', vehicleId: 'first', capacity: 24, confirmed: 25, status: 'scheduled' },
      {
        tripId: 'cancelled',
        vehicleId: 'excluded',
        capacity: 80,
        confirmed: 0,
        status: 'cancelled',
      },
    ].map((run) => ({ ...run, patternId: 'outbound', driverId: 'assigned' }));
    await page.addInitScript((appearance) => {
      sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only');
      localStorage.setItem('trotxi-ops-appearance', appearance);
    }, theme);
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.origin !== api) return route.abort();
      if (url.pathname === '/v1/ops/routes/one' && route.request().method() === 'PATCH') {
        assert.equal(route.request().headers()['if-match'], 'fixture-version-1');
        assert.ok(route.request().headers()['idempotency-key']);
        description = route.request().postDataJSON().description;
        patchCount++;
        return route.fulfill({ json: { data: { id: 'one' } } });
      }
      if (url.pathname === '/v1/ops/incidents' && incidentsAvailable) {
        const next = url.searchParams.get('cursor');
        const open = url.searchParams.get('status') === 'open';
        const data = open
          ? next
            ? [{ id: 'another-route', tripId: 'elsewhere', status: 'open' }]
            : [{ id: 'first-case', tripId: 'active-a', status: 'open' }]
          : [{ id: 'second-case', tripId: 'active-a', status: 'acknowledged' }];
        return route.fulfill({
          json: { data, page: { nextCursor: open && !next ? 'next-page' : null } },
        });
      }
      const responses = {
        '/v1/auth/refresh': {
          account: { id: 'fixture', role: 'admin', name: 'Test operator' },
          accessToken: 'test',
          refreshToken: 'test',
        },
        '/v1/auth/passkeys': { registered: true, verified: true },
        '/v1/ops/routes': [
          {
            id: 'one',
            name: 'Test corridor',
            description,
            archived: false,
            acceptsDriverRequests: false,
            editToken: 'fixture-version-1',
          },
          { id: 'two', name: 'Unscheduled route' },
        ],
        '/v1/ops/route-patterns': patterns,
        '/v1/ops/service-schedules': [
          ...schedules,
          { ...schedules[0], localDeparture: '03:00', effectiveTo: '2020-01-02' },
          { ...schedules[0], patternVersionId: 'retired', localDeparture: '23:00' },
        ],
        '/v1/ops/stops': [],
        '/v1/ops/commute-slots': [],
        '/v1/ops/network/service-day': {
          date: new Date().toISOString().slice(0, 10),
          routes: [
            { routeId: 'one', stopIds: [], completed: 3, measuredArrivals: 2, onTimeArrivals: 1 },
          ],
        },
        ...(boardAvailable ? { '/v1/ops/overview': { trips } } : {}),
        '/v1/ops/route-patterns/outbound/versions/outbound-v1': {
          id: 'outbound-v1',
          patternId: 'outbound',
          stops: [
            { ordinal: 2, name: 'Terminus' },
            { ordinal: 1, name: 'Midpoint' },
            { ordinal: 0, name: 'Origin station' },
          ],
        },
        ...(returnAvailable
          ? {
              '/v1/ops/route-patterns/return/versions/return-v1': {
                id: 'return-v1',
                patternId: 'return',
                stops: [],
              },
            }
          : {}),
      };
      if (!Object.hasOwn(responses, url.pathname))
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Unavailable in fixture' } },
        });
      return route.fulfill({ json: { data: responses[url.pathname] } });
    });
    await page.goto(origin + '/network');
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
    const inspector = region('Test corridor');
    const selectTab = (name) => inspector.getByRole('button', { name, exact: true }).click();
    const checkCards = async (tab, values) => {
      for (const [index, value] of values.entries()) {
        await inspector.locator('dd').nth(index).filter({ hasText: value }).waitFor();
      }
      assert.deepEqual(await inspector.locator('dd').allTextContents(), values);
      await box(inspector, [509, 724, 904, 268], tab + ' inspector');
      for (let i = 0; i < 3; i++)
        await box(
          inspector.locator('dl > div').nth(i),
          [527 + i * 204, 838, 190, 78],
          tab + ' card ' + i,
        );
      await box(
        inspector.getByRole('link', { name: 'Open route console' }),
        [1271, 938, 125, 30],
        tab + ' route console',
      );
      if (process.env.OPS_EVIDENCE_DIR)
        await inspector.screenshot({
          path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-' + tab + '.png',
        });
    };
    await selectTab('Stops');
    await checkCards('stops', ['3', 'Origin station', 'Terminus']);
    await inspector.getByLabel('Direction').selectOption('return');
    await button('Retry stop details').waitFor();
    assert.deepEqual(await inspector.locator('dd').allTextContents(), ['—', '—', '—']);
    returnAvailable = true;
    await button('Retry stop details').click();
    await inspector.getByText('0', { exact: true }).waitFor();
    assert.deepEqual(await inspector.locator('dd').allTextContents(), ['0', '—', '—']);
    await inspector.getByRole('link', { name: 'View stops' }).click();
    await page.waitForURL('**/network?step=patterns&route=one&pattern=return');
    await page.getByRole('heading', { name: 'return versions' }).waitFor();
    await page.goBack();
    await selectTab('Schedule');
    await checkCards('schedule', ['Weekdays', '06:00–06:45', '22.5 min']);
    await selectTab('Vehicles');
    await checkCards('vehicles', ['—', '2', '28 seats']);
    await inspector.getByText('Live', { exact: true }).waitFor();
    await inspector.getByRole('button', { name: 'Edit route' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit route' });
    await editor.getByLabel('Description').fill('Updated in isolated fixture');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: /Test corridor Updated in isolated fixture/ }).waitFor();
    assert.equal(patchCount, 1);
    await selectTab('Alerts');
    await button('Retry incident count').waitFor();
    assert.deepEqual(await inspector.locator('dd').allTextContents(), [
      '—',
      'Late arrival recorded',
      'Over capacity',
    ]);
    incidentsAvailable = true;
    await button('Retry incident count').click();
    await checkCards('alerts', ['2', 'Late arrival recorded', 'Over capacity']);
    await page.getByRole('button', { name: /Unscheduled route/ }).click();
    const noRuns = region('Unscheduled route');
    await noRuns.getByText('No active service', { exact: true }).waitFor();
    assert.deepEqual(await noRuns.locator('dd').allTextContents(), ['0', '—', '—']);
    await noRuns.getByRole('button', { name: 'Vehicles', exact: true }).click();
    assert.deepEqual(await noRuns.locator('dd').allTextContents(), ['—', '0', '—']);
    await noRuns.getByRole('button', { name: 'Schedule', exact: true }).click();
    const other = region('Unscheduled route');
    await other.getByText('None scheduled', { exact: true }).waitFor();
    assert.deepEqual(await other.locator('dd').allTextContents(), ['None scheduled', '—', '—']);
    await other.getByRole('link', { name: 'Schedule', exact: true }).click();
    await page.waitForURL('**/network?step=schedules&route=two');
    await page.getByRole('heading', { name: 'Recurring departures' }).waitFor();
    boardAvailable = false;
    await page.goto(origin + '/network');
    await selectTab('Vehicles');
    assert.deepEqual(await inspector.locator('dd').allTextContents(), ['—', '—', '—']);
    await page.close();
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
