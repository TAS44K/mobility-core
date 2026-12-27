import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { preview } from 'vite';

// Run against the regular Ops build. All API responses, including offer writes,
// are intercepted in the browser. Neither test needs a staff account.
const legs = ['outbound', 'return'].map((direction) => ({
  direction,
  scheduleId: direction,
  patternVersionId: direction,
  pickupOccurrenceId: direction + '-a',
  dropoffOccurrenceId: direction + '-b',
}));
const application = {
  id: 'request',
  riderName: 'Test Rider',
  routeName: 'Test Route',
  state: 'submitted',
  travelDays: [1, 3, 5],
  selection: { routeId: 'route', plan: 'monthly', legs },
  createdAt: '2026-01-01T00:00:00Z',
  offer: null,
};
const responses = {
  '/v1/auth/refresh': {
    account: { id: 'staff', displayName: 'Operator', role: 'admin' },
    accessToken: 'test',
    refreshToken: 'test',
  },
  '/v1/auth/passkeys': { registered: true, verified: true, passkeyCount: 1 },
  '/v1/ops/overview': { trips: [] },
  '/v1/ops/riders/summary': { waitingRiders: 1 },
  '/v1/ops/standby': [application],
  '/v1/ops/service-schedules': legs.map((leg) => ({
    id: leg.scheduleId,
    weekdays: [1, 2, 3, 4, 5],
    effectiveFrom: '2020-01-01',
    effectiveTo: null,
  })),
  '/v1/ops/routes/route/fares': legs.map((leg) => ({
    ...leg,
    amount: { amountMinor: 500, currency: 'GHS' },
    effectiveFrom: '2020-01-01',
    effectiveTo: null,
  })),
};

for (const engine of [webkit, chromium]) {
  test(
    engine.name() + ' keeps offer input focused and retries a stalled send with the same terms',
    async (t) => {
      const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
      t.after(() => server.close());
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      const browser = await engine.launch({
        executablePath:
          engine === chromium ? process.env.OPS_TEST_CHROME : process.env.OPS_TEST_WEBKIT,
      });
      t.after(() => browser.close());
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
      await page.addInitScript(() =>
        sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only'),
      );
      const sends = [];
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/v1/ops/standby/request/offers') {
          sends.push({
            key: route.request().headers()['idempotency-key'],
            body: route.request().postDataJSON(),
          });
          // The stalled request will be aborted by the application's own timeout.
          if (sends.length === 1) return;
          return route.fulfill({ status: 201, json: { data: {} } });
        }
        if (Object.hasOwn(responses, url.pathname)) {
          return route.fulfill({
            json: { data: responses[url.pathname], page: { nextCursor: null } },
          });
        }
        if (url.origin === origin && !url.pathname.startsWith('/v1/')) return route.continue();
        return route.abort();
      });
      await page.goto(origin + '/standby');
      await page.getByRole('button', { name: 'Send offer', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Prepare subscription offer' });
      for (const [label, value] of [
        ['Agreed package price (GHS)', '75.20'],
        ['Credit per unused outbound ride (GHS)', '1.25'],
        ['Credit per unused return ride (GHS)', '1.50'],
        ['Reason', 'Rider offer test'],
      ]) {
        const field = dialog.getByRole('textbox', { name: label, exact: true });
        await field.click();
        // Type at human speed: WebKit previously moved focus on a delayed timer.
        await page.keyboard.type(value, { delay: 110 });
        assert.equal(await field.inputValue(), value);
        assert.ok(await field.evaluate((el) => document.activeElement === el));
      }
      await dialog.getByRole('button', { name: 'Send offer' }).click();
      await dialog
        .getByText('No confirmation after 30 seconds. Retry with the saved terms.')
        .waitFor({ timeout: 45_000 });
      assert.ok(await dialog.getByRole('button', { name: 'Cancel' }).isEnabled());
      await dialog.getByRole('button', { name: 'Retry offer' }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(sends.length, 2);
      assert.ok(sends[0].key);
      assert.equal(sends[0].body.reason, 'Rider offer test');
      assert.equal(sends[0].body.price.amountMinor, 7520);
      assert.deepEqual(sends[1], sends[0]);
    },
  );
}
