import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { preview } from 'vite';

// Run against the regular Ops build. All API responses, including offer writes,
// are intercepted in the browser. No test needs a staff account.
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

async function openWaitlist(t, engine, paged = false) {
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await engine.launch({
    executablePath: engine === chromium ? process.env.OPS_TEST_CHROME : process.env.OPS_TEST_WEBKIT,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await page.addInitScript(() => {
    if (location.pathname === '/standby')
      sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only');
  });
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
      return route.fulfill({
        status: 201,
        json: {
          data: {
            ...application,
            state: 'offered',
            offer: { id: 'mock-offer', state: 'offered' },
          },
        },
      });
    }
    if (paged && url.pathname === '/v1/ops/standby') {
      const next = url.searchParams.has('cursor');
      const data = Array.from({ length: 30 }, (_, i) => {
        const n = (next ? 31 : 1) + i;
        return { ...application, id: 'request-' + n, riderName: 'Rider ' + n };
      });
      return route.fulfill({ json: { data, page: { nextCursor: next ? null : 'more' } } });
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
  return { page, sends };
}

for (const engine of [webkit, chromium]) {
  test(
    engine.name() + ' resets both waitlist pages on phones and preserves a selected row on desktop',
    async (t) => {
      const { page, sends } = await openWaitlist(t, engine, true);
      const directory = page.getByRole('region', { name: 'Rider directory' });
      const list = directory.locator('.rk-directory-list');
      const applications = page.getByRole('region', { name: 'Waitlist & offers' });
      const first = list.getByRole('button').first();
      await first.waitFor();
      for (const [label, target] of [
        ['Next page', 'Rider 31'],
        ['Previous page', 'Rider 1'],
      ]) {
        const bottom = await list.evaluate((node) => {
          node.scrollTop = node.scrollHeight;
          return node.scrollTop;
        });
        assert.ok(bottom > 0, 'fixture must have a scrollable phone list');
        await applications.getByRole('button', { name: label }).click();
        await list.getByText(target, { exact: true }).waitFor();
        assert.equal(await list.evaluate((node) => node.scrollTop), 0);
        const top = await directory.evaluate((node) => node.getBoundingClientRect().top);
        assert.ok(
          top >= 0 && top <= 100,
          'directory should return to the top of the phone viewport: ' + top,
        );
        assert.equal(await first.getAttribute('aria-pressed'), 'false');
        assert.ok(
          await first.evaluate((node) => node.getBoundingClientRect().bottom <= window.innerHeight),
        );
      }
      await page.setViewportSize({ width: 1366, height: 768 });
      const last = list.getByRole('button').last();
      await last.scrollIntoViewIfNeeded();
      const before = await directory.evaluate((node) => node.scrollTop);
      assert.ok(before > 0);
      await last.click();
      await applications.getByText('Rider 30', { exact: true }).waitFor();
      assert.equal(await directory.evaluate((node) => node.scrollTop), before);
      await applications.getByRole('button', { name: 'All requests' }).click();
      await applications.getByRole('button', { name: 'Next page' }).click();
      await list.getByText('Rider 31', { exact: true }).waitFor();
      for (const panel of [directory, applications])
        assert.equal(await panel.evaluate((node) => node.scrollTop), 0);
      assert.equal(await list.locator('[aria-pressed=true]').count(), 0);
      assert.equal(sends.length, 0);
    },
  );

  test(
    engine.name() + ' adds dates to the same departure without changing an expired request',
    async (t) => {
      const { page, sends } = await openWaitlist(t, engine);
      const periods = legs.map((leg) => ({
        id: leg.scheduleId,
        patternId: leg.direction,
        patternVersionId: leg.direction,
        departureId: leg.direction + '-bus',
        serviceWindow: leg.direction === 'outbound' ? 'morning' : 'evening',
        localDeparture: leg.direction === 'outbound' ? '06:30' : '17:30',
        timeZone: 'Africa/Accra',
        weekdays: [1, 2, 3, 4, 5],
        effectiveFrom: '2020-01-01',
        effectiveTo: leg.direction === 'return' ? '2022-12-31' : null,
      }));
      const data = {
        '/v1/ops/audit/access-options': {
          routePermissions: [{ scope: 'publish_routes', currentAccess: 'granted' }],
        },
        '/v1/ops/routes': [{ id: 'route', name: 'Test Route', archived: false }],
        '/v1/ops/route-patterns': legs.map((l) => ({
          id: l.direction,
          routeId: 'route',
          direction: l.direction,
          publishedVersionId: l.direction,
        })),
        '/v1/ops/stops': [],
        '/v1/ops/commute-slots': [],
        '/v1/ops/service-schedules': periods,
      };
      const writes = [];
      await page.route('**/v1/ops/**', async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/v1/ops/service-schedules' && route.request().method() === 'POST') {
          const body = route.request().postDataJSON();
          writes.push(body);
          const updated = {
            ...periods[1],
            id: 'new-period',
            effectiveFrom: body.effectiveFrom,
            effectiveTo: body.effectiveTo,
          };
          periods.push(updated);
          return route.fulfill({ status: 201, json: { data: updated } });
        }
        if (!Object.hasOwn(data, path)) return route.fallback();
        return route.fulfill({ json: { data: data[path], page: { nextCursor: null } } });
      });
      await page.getByRole('button', { name: 'Prepare offer', exact: true }).click();
      const blocked = page.getByText('These departures have no shared dates left.');
      await blocked.waitFor();
      const link = page.getByRole('link', { name: /Check both departures/ });
      const target = new URL(await link.getAttribute('href'), page.url());
      assert.equal(target.searchParams.get('route'), 'route');
      assert.equal(target.searchParams.get('step'), 'schedules');
      assert.equal(await link.getAttribute('target'), null);
      const price = page.getByLabel('Agreed package price (GHS)');
      await price.fill('80');
      page.once('dialog', (dialog) => dialog.dismiss());
      await link.click();
      assert.equal(await price.inputValue(), '80');
      assert.equal(sends.length, 0);
      page.once('dialog', (dialog) => dialog.accept());
      await link.click();
      await page.waitForURL(target.href);
      assert.equal(page.context().pages().length, 1);
      // Blurring an empty required field must not move Cancel during a pointer click.
      const newSchedule = page.getByRole('button', { name: 'New schedule' });
      const form = page.getByRole('dialog', { name: 'Create schedule' });
      const version = form.getByLabel('Published pattern version');
      const cancel = form.getByRole('button', { name: 'Cancel' });
      for (const size of [
        { width: 1920, height: 889 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(size);
        await newSchedule.click();
        await version.focus();
        assert.equal(await version.inputValue(), '');
        await cancel.click();
        await form.waitFor({ state: 'hidden', timeout: 5000 });
      }
      await newSchedule.click();
      await form.getByRole('button', { name: 'Create', exact: true }).click();
      await form
        .getByRole('alert')
        .getByText(/Published pattern version/)
        .waitFor();
      await cancel.click();
      await form.waitFor({ state: 'hidden', timeout: 5000 });
      assert.equal(writes.length, 0);
      await page.getByRole('button', { name: 'Add next period' }).click();
      const editor = page.getByRole('dialog', { name: 'Add next service period' });
      const from = await editor.getByLabel('First service date').inputValue();
      assert.equal(from, new Date().toISOString().slice(0, 10));
      await editor.getByLabel('Last service date (inclusive)').fill('2035-12-31');
      await editor.getByRole('button', { name: 'Save period' }).click();
      await page.getByText(/return 17:30 saved from/).waitFor();
      const again = page.getByRole('button', { name: 'Add next period' });
      await again.waitFor({ timeout: 5000 });
      assert.equal(
        await again.evaluate((node) => node.closest('[aria-hidden="true"]') === null),
        true,
      );
      await again.click();
      await editor.getByRole('button', { name: 'Cancel' }).click();
      await again.waitFor({ timeout: 5000 });
      assert.equal(writes.length, 1);
      assert.deepEqual(writes[0].departure, { kind: 'existing', departureId: 'return-bus' });
      assert.equal(writes[0].localDeparture, '17:30');
      assert.equal(writes[0].effectiveTo, '2035-12-31');
      assert.equal(periods[1].effectiveTo, '2022-12-31');
      await page.goto(target.origin + '/standby');
      await page.getByRole('button', { name: 'Prepare offer', exact: true }).click();
      await blocked.waitFor();
      assert.ok(
        await page.getByRole('dialog').getByRole('button', { name: 'Send offer' }).isDisabled(),
      );
      assert.equal(sends.length, 0);
    },
  );

  test(
    engine.name() + ' keeps offer input focused and retries a stalled send with the same terms',
    async (t) => {
      const { page, sends } = await openWaitlist(t, engine);
      const prepare = page.getByRole('button', { name: 'Prepare offer', exact: true });
      await prepare.waitFor();
      const box = await prepare.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'Offer action fits the phone');
      await prepare.focus();
      await prepare.press('Enter');
      const dialog = page.getByRole('dialog', {
        name: 'Prepare subscription offer for Test Rider',
      });
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(sends.length, 0);
      assert.ok(await prepare.evaluate((el) => document.activeElement === el));
      await prepare.click();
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
      await page.waitForFunction(
        () => document.querySelector('.support-dialog-body')?.scrollTop === 0,
      );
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
