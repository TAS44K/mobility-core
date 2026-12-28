import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright-core';
import { preview } from 'vite';
import { randomUUID } from 'node:crypto';

const schedule = {
  id: randomUUID(),
  departureId: randomUUID(),
  patternId: randomUUID(),
  patternVersionId: randomUUID(),
  serviceWindow: 'morning',
  localDeparture: '09:30',
  timeZone: 'Africa/Accra',
  weekdays: [1, 2, 3, 4, 5],
  effectiveFrom: '2026-12-22',
  effectiveTo: '2027-01-03',
  createdAt: '2026-12-22T00:00:00Z',
  updatedAt: '2026-12-22T00:00:00Z',
  version: 1,
};
const routeId = randomUUID();
const responses = {
  '/v1/auth/refresh': {
    account: { id: 'worker', displayName: 'Fixture', role: 'admin' },
    accessToken: 'test',
    refreshToken: 'test',
  },
  '/v1/auth/passkeys': { registered: true, verified: true, passkeyCount: 1 },
  '/v1/ops/overview': { trips: [] },
  '/v1/ops/riders/summary': { waitingRiders: 0 },
  '/v1/ops/service-schedules': [schedule],
  '/v1/ops/routes': [{ id: routeId, name: 'Central Business District to North Ridge' }],
  '/v1/ops/route-patterns': [{ id: schedule.patternId, routeId, direction: 'outbound' }],
  '/v1/ops/drivers': [],
  '/v1/ops/vehicles': [],
};

const trip = (fields) => ({
  id: randomUUID(),
  routeId,
  scheduleId: schedule.id,
  departureId: schedule.departureId,
  serviceDate: '2026-12-30',
  scheduledAt: '2026-12-30T09:30:00.000Z',
  direction: 'outbound',
  status: 'scheduled',
  vehiclePlate: null,
  vehicleId: null,
  assignedDriverId: null,
  runNumber: 1,
  stops: [],
  ...fields,
});

// Exercise the real build with synthetic staff, schedules and writes only.
for (const engine of [chromium, webkit]) {
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ])
    test(engine.name() + ' repeat trips ' + width + 'x' + height, async (t) => {
      const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
      t.after(() => server.close());
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      const browser = await engine.launch({
        executablePath:
          engine === webkit ? process.env.OPS_TEST_WEBKIT : process.env.OPS_TEST_CHROME,
      });
      t.after(() => browser.close());
      const phone = width < 700;
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch: phone,
        isMobile: phone,
        serviceWorkers: 'block',
      });
      page.setDefaultTimeout(12000);
      const activate = async (el) => (phone ? el.tap() : el.click());
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const writes = [],
        trips = [trip({})];
      await page.addInitScript(() => {
        if (location.pathname === '/trips')
          sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only');
      });
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === origin && !url.pathname.startsWith('/v1/') && request.method() === 'GET')
          return route.continue();
        if (request.method() === 'POST' && url.pathname === '/v1/ops/trips') {
          const body = request.postDataJSON();
          writes.push(body);
          const row = trip(body);
          trips.push(row);
          return route.fulfill({ status: 201, json: { data: row } });
        }
        if (url.pathname === '/v1/ops/trips' && request.method() === 'GET') {
          return route.fulfill({ json: { data: trips, page: { nextCursor: null } } });
        }
        if (Object.hasOwn(responses, url.pathname))
          return route.fulfill({
            json: { data: responses[url.pathname], page: { nextCursor: null } },
          });
        return route.abort();
      });
      await page.goto(origin + '/trips?from=2026-12-28&to=2027-01-01&window=evening');
      const dialog = page.getByRole('dialog', { name: 'Create trip' });
      await activate(page.getByRole('button', { name: 'New trip', exact: true }));
      const select = dialog.getByRole('combobox');
      await select.selectOption(schedule.id);
      await activate(dialog.getByRole('button', { name: 'Create', exact: true }));
      await dialog.getByRole('alert').waitFor();
      assert.equal(writes.length, 0);
      const before = await dialog.getByRole('alert').innerText();
      assert.match(before, /Departure time/);

      await activate(dialog.getByLabel('Repeat across selected days'));
      await dialog.getByLabel('End date (inclusive)').waitFor();
      await dialog.getByRole('alert').waitFor({ state: 'hidden' });
      const form = dialog.locator('form');
      const layout = await form.evaluate((form) => {
        const box = form.getBoundingClientRect();
        const controls = [...form.querySelectorAll('input,select,label,fieldset')];
        return {
          overflow: form.scrollWidth - form.clientWidth,
          clipped: controls.some((el) => {
            const bounds = el.getBoundingClientRect();
            return (
              bounds.left < box.left - 1 ||
              bounds.right > box.right + 1 ||
              bounds.right > innerWidth ||
              bounds.left < 0
            );
          }),
          weekdays: form.querySelectorAll('fieldset input[type=checkbox]').length,
        };
      });
      assert.deepEqual(layout, { overflow: 0, clipped: false, weekdays: 7 });
      if (process.env.OPS_EVIDENCE_DIR)
        await page.screenshot({
          path: process.env.OPS_EVIDENCE_DIR + '/' + engine.name() + '-' + width + '.png',
        });
      assert.equal(await dialog.getByLabel('Start date').inputValue(), '2026-12-28');
      assert.equal(await dialog.getByLabel('End date (inclusive)').inputValue(), '2027-01-01');
      assert.equal(await dialog.getByLabel('Sat', { exact: true }).isEnabled(), false);
      await activate(dialog.getByLabel('Tue', { exact: true }));
      await activate(dialog.getByLabel('Thu', { exact: true }));
      await activate(dialog.getByRole('button', { name: 'Create', exact: true }));
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual(
        writes.map((w) => w.serviceDate),
        ['2026-12-28', '2027-01-01'],
      );
      assert.equal(trips.length, 3);
      assert.ok(writes.every((w) => w.runNumber === 1 && w.scheduleId === schedule.id));
      // Wait for the dialog to release its accessibility focus trap.
      const receipt = page
        .getByRole('status')
        .filter({ hasText: '2 trips created. 1 existing trip retained.' });
      await receipt.waitFor({ state: 'visible' });
      await activate(page.getByRole('button', { name: 'Clear board filters' }));
      await page.getByText(/Showing 3 departures on page 1/).waitFor();
      await activate(page.getByRole('button', { name: 'Dismiss', exact: true }));
      await receipt.waitFor({ state: 'hidden' });
      assert.equal(writes.length, 2);
      assert.deepEqual(errors, []);
    });
}
