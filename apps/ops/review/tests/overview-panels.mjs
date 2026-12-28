import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { preview } from 'vite';

// Use a production build with local responses only. No staff session is needed.
const day = '2026-12-28';
const trip = {
  tripId: 'unassigned',
  scheduledAt: day + 'T09:30:00Z',
  status: 'scheduled',
  badge: 'unassigned',
  routeName: 'Madina – Circle',
  driverName: null,
  driverId: null,
  vehiclePlate: null,
  capacity: 18,
  confirmed: 0,
  boarded: 0,
  reserved: 0,
  lastPosition: null,
  fixAgeSeconds: null,
};
const riders = Array.from({ length: 24 }, (_, i) => ({
  id: 'rider-' + i,
  displayName: 'Example rider ' + i,
  role: 'commuter',
  status: 'none',
  routeName: null,
  availableCredit: { amountMinor: 0, currency: 'GHS' },
  ridesLeft: 0,
  email: 'rider@example.test',
  phone: null,
}));
const fixtures = {
  '/v1/auth/refresh': {
    account: { id: 'staff', role: 'admin', displayName: 'Test' },
    accessToken: 'fixture',
    refreshToken: 'fixture',
  },
  '/v1/auth/passkeys': { registered: true, verified: true, passkeyCount: 1 },
  '/v1/ops/overview': {
    generatedAt: day + 'T08:30:00Z',
    serviceDate: day,
    window: 'morning',
    trips: [trip],
    tiles: {
      trips: 1,
      inProgress: 0,
      completed: 0,
      cancelled: 0,
      seatCapacity: 18,
      seatsConfirmed: 0,
      boarded: 0,
      noShows: 0,
      awaitingResolution: 0,
      staleGps: 0,
      unassigned: 1,
    },
  },
  '/v1/ops/riders/summary': { enabledAccounts: 24, active: 0, waitingRiders: 0 },
  '/v1/ops/trips': [],
  '/v1/ops/routes': [],
  '/v1/ops/riders': riders,
  '/v1/ops/vehicles': [],
  '/v1/ops/drivers': [
    {
      id: 'driver',
      name: 'Example driver',
      licenseNumber: 'TEST',
      fleetOperator: { name: 'Example operator' },
      phone: '0000000000',
      email: 'driver@example.test',
    },
  ],
  '/v1/ops/trips/unassigned/manifest': {
    complete: true,
    riders: riders.map((r) => ({ ...r, reservationId: r.id, status: 'reserved' })),
  },
  '/v1/ops/incidents': [],
};

async function inspect(tile) {
  return tile.evaluate((el) => {
    const bounds = el.getBoundingClientRect();
    const tabs = el.querySelector('[role="group"]');
    const actions = el.querySelector('footer,.rk-actions');
    const dot = el.querySelector('strong img');
    return {
      width: bounds.width,
      height: bounds.height,
      overflow: el.scrollHeight - el.clientHeight,
      across: el.scrollWidth - el.clientWidth,
      tabHeight: tabs.clientHeight,
      buttonHeight: tabs.querySelector('button').offsetHeight,
      dot: dot?.offsetWidth,
      bottomGap: bounds.bottom - actions.getBoundingClientRect().bottom,
      mapHeight: el.previousElementSibling.getBoundingClientRect().height,
      board: el.parentElement.scrollHeight - el.parentElement.clientHeight,
      main: el.closest('main').scrollHeight - el.closest('main').clientHeight,
    };
  });
}
for (const engine of [chromium, webkit])
  test(engine.name() + ' keeps short dashboard summaries visible', async (t) => {
    const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
    t.after(() => server.close());
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    const browser = await engine.launch({
      executablePath:
        engine === chromium ? process.env.OPS_TEST_CHROME : process.env.OPS_TEST_WEBKIT,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1920, height: 887 },
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      localStorage.setItem('trotxi-ops-appearance', 'dark');
      sessionStorage.setItem('trotxi.ops.refresh', 'fixture');
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && !url.pathname.startsWith('/v1/')) return route.continue();
      if (Object.hasOwn(fixtures, url.pathname))
        return route.fulfill({
          json: { data: fixtures[url.pathname], page: { nextCursor: null } },
        });
      return route.abort();
    });
    for (const [path, label] of [
      ['/', 'Selected trip'],
      ['/riders', 'Example rider 0'],
      ['/drivers', 'Example driver'],
    ]) {
      await page.goto(origin + path);
      const tile = page.getByRole('region', { name: label, exact: true });
      await tile.locator('footer,.rk-actions').waitFor();
      await tile.evaluate(async (el) => {
        await document.fonts.ready;
        await Promise.all([...el.querySelectorAll('img')].map((i) => i.decode()));
      });
      for (const [width, height] of [
        [1920, 887],
        [1440, 1024],
        [1366, 768],
        [1280, 720],
        [1024, 768],
        [851, 700],
        [768, 1024],
        [390, 844],
        [320, 568],
      ]) {
        await page.setViewportSize({ width, height });
        const m = await inspect(tile);

        const context = JSON.stringify({ path, width, height, m });
        assert.equal(m.overflow, 0, context);
        assert.equal(m.across, 0, context);
        assert.ok(m.tabHeight >= m.buttonHeight && m.buttonHeight >= 24, context);
        assert.ok(m.bottomGap >= 10, context);
        if (path === '/') assert.equal(m.dot, 8, context);
        if (width >= 851) assert.ok(m.board <= 1 && m.main <= 1, context);
        if (width === 1440) {
          assert.ok(Math.abs(m.width - 904) <= 2 && Math.abs(m.height - 268) <= 2, context);
          assert.ok(Math.abs(m.mapHeight - 480) <= 2, context);
        }
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      const selectTab = (name) => tile.getByRole('button', { name, exact: true }).click();
      if (path === '/') {
        await selectTab('Riders');
        const records = tile.locator('.rk-trip-records');
        await records.getByText('Example rider 23', { exact: true }).waitFor();
        assert.ok(
          await records.evaluate(
            (el) =>
              el.scrollHeight > el.clientHeight &&
              el.clientHeight > 30 &&
              getComputedStyle(el).overflowY === 'auto',
          ),
        );
        await selectTab('Timeline');
        await tile.getByText('Scheduled departure').waitFor();
        await selectTab('Comms');
        await tile.getByText('No driver phone number is available for this trip.').waitFor();
      } else if (path === '/riders') {
        await selectTab('Contact');
        await tile.getByText('rider@example.test').waitFor();
        const directory = page.getByRole('region', { name: 'Rider directory', exact: true });
        assert.ok(
          await directory.evaluate(
            (el) => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto',
          ),
        );
        await directory.getByText('Example rider 23', { exact: true }).click();
        await page.getByRole('region', { name: 'Example rider 23', exact: true }).waitFor();

        // The Riders tooltip used to cover the Drivers icon on short screens.
        // Click once at the icon's centre. Locator retries could mask a blocked click.
        const rail = page.getByRole('navigation', { name: 'Operations', exact: true });
        const drivers = rail.getByRole('link', { name: 'Drivers', exact: true });
        await rail.getByRole('link', { name: 'Riders', exact: true }).hover();
        await page.getByRole('tooltip', { name: 'Riders', exact: true }).waitFor();
        const box = await drivers.boundingBox();
        assert.ok(box);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForURL(origin + '/drivers');
        await page.getByRole('region', { name: 'Example driver', exact: true }).waitFor();
      } else {
        await selectTab('Compliance');
        await tile.getByText('Licence on file').waitFor();
      }
    }
  });
