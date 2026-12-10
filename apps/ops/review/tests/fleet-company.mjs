import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { setup } from '../../../../services/api-next/tests/helpers/financial-fixture.ts';
import { createTransportApp } from '../../../../services/api-next/src/http/app.ts';

const ops = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const evidence = process.argv.includes('--screenshots')
  ? resolve(ops, 'review/evidence')
  : process.env.OPS_EVIDENCE_DIR;
const apiOrigin = 'http://127.0.0.1:4186';

async function checkEditRecovery({
  page,
  context,
  depot,
  operatorId,
  fixture,
  faults,
  receipts,
  width,
  theme,
}) {
  const draft = 'Unsaved depot ' + width + ' ' + theme;
  const competing = 'Concurrent depot ' + width + ' ' + theme;
  const save = page.getByRole('button', { name: 'Save operator details' });
  const auditCount = async () =>
    (
      await fixture.owner.query(
        'SELECT count(*)::int AS n FROM app.fleet_company_events WHERE company_id=$1',
        [operatorId],
      )
    ).rows[0].n;
  const savedDepot = async () =>
    (await fixture.owner.query('SELECT depot FROM app.fleet_operators WHERE id=$1', [operatorId]))
      .rows[0].depot;
  const initialEvents = await auditCount();
  await depot.fill(draft);
  const second = await context.newPage();
  await second.goto(page.url());
  await second.getByRole('textbox', { name: 'Depot / operating base' }).fill(competing);
  await second.getByRole('button', { name: 'Save operator details' }).click();
  await second.getByText('Operator details saved.', { exact: true }).waitFor();
  await second.close();
  await page.bringToFront();

  faults.failReadAfterConflict = true;
  const stale = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.status() === 412);
  await save.click();
  await stale;
  const alert = page
    .getByRole('alert')
    .filter({ hasText: 'Latest company temporarily unavailable.' });
  await alert.waitFor();
  await page.getByText('Your edits are kept while you reconnect.', { exact: true }).waitFor();
  assert.equal(await savedDepot(), competing);
  const latest = page.waitForResponse(
    (r) =>
      r.request().method() === 'GET' &&
      r.url().endsWith('/fleet-companies/' + operatorId) &&
      r.status() === 200,
  );
  await alert.getByRole('button', { name: 'Retry' }).click();
  await latest;
  await depot.waitFor();
  assert.equal(await depot.inputValue(), draft);
  await page.getByRole('button', { name: 'Load latest details' }).click();
  assert.equal(await depot.inputValue(), competing);

  await depot.fill(draft);
  faults.dropReceipt = true;
  const receiptStart = receipts.length;
  await save.click();
  await page.getByRole('alert').last().waitFor();
  assert.equal(await savedDepot(), draft);
  assert.equal(await depot.inputValue(), draft);
  await save.click();
  await page.getByText('Operator details saved.', { exact: true }).waitFor();
  const replay = receipts.slice(receiptStart);
  assert.deepEqual(
    replay.map((r) => r.status),
    [200, 200],
  );
  assert.equal(replay[0].key, replay[1].key);
  assert.equal(await auditCount(), initialEvents + 2);
  console.log(
    JSON.stringify({
      scenario: 'OPS-PARTNER-04',
      width,
      theme,
      conflict: 412,
      retainedDraft: true,
      auditEvents: 2,
    }),
  );
}

test('OPS-PARTNER-03 opens, edits, verifies and reopens the recorded fleet company in the normal UI', async (t) => {
  const f = await setup(t);
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [f.adminId]);
  const actor = { userId: f.adminId, sessionId: f.adminId };
  const [operator, other] = (
    await f.owner.query(
      "INSERT INTO app.fleet_operators(name,region) VALUES ('Review fleet','North fixture area'),('Review fleet','South fixture area') RETURNING id",
    )
  ).rows;
  await f.owner.query(
    "INSERT INTO app.vehicles(plate,capacity,owner_operator_id) VALUES ('FIX-NORTH',16,$1),('FIX-SOUTH',20,$2)",
    [operator.id, other.id],
  );
  const server = await preview({
    configFile: false,
    root: ops,
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.OPS_TEST_CHROME,
  });
  t.after(() => browser.close());
  const writes = [],
    errors = [];
  if (evidence) mkdirSync(evidence, { recursive: true });
  for (const [width, height] of [
    [390, 844],
    [834, 1194],
    [1440, 1024],
  ])
    for (const theme of ['light', 'dark']) {
      // Each appearance exercises a fresh service with its normal per-account limits.
      const app = await createTransportApp({
        pool: f.runtime,
        cursorSecret: Buffer.alloc(32, 39),
        authorizeSession: f.dependencies.authorizeSession,
        verifyAccess: async (h) => (h === 'Bearer fixture' ? actor : null),
        minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
        coordinateReservations: async () => {
          throw new Error('This test edits only company details.');
        },
      });
      t.after(() => app.close());
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: width < 1200,
      });
      await context.addInitScript((theme) => {
        sessionStorage.setItem('trotxi.ops.refresh', 'fixture');
        localStorage.setItem('trotxi-ops-appearance', theme);
      }, theme);
      const faults = { failReadAfterConflict: false, failNextRead: false, dropReceipt: false };
      const receipts = [];
      await context.route('**/*', async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (url.origin === origin) return route.continue();
        if (url.origin !== apiOrigin) return route.abort();
        if (url.pathname === '/v1/auth/refresh')
          return route.fulfill({
            json: {
              data: {
                accessToken: 'fixture',
                refreshToken: 'fixture',
                account: { id: actor.userId, role: 'admin', name: 'Fixture operator' },
              },
            },
          });
        if (url.pathname === '/v1/auth/passkeys')
          return route.fulfill({ json: { data: { registered: true, verified: true } } });
        if (req.method() !== 'GET') {
          assert.equal(req.method(), 'PATCH');
          assert.equal(url.pathname, '/v1/ops/fleet-companies/' + operator.id);
          writes.push(url.pathname);
        }
        if (
          faults.failNextRead &&
          req.method() === 'GET' &&
          url.pathname === '/v1/ops/fleet-companies/' + operator.id
        ) {
          faults.failNextRead = false;
          return route.fulfill({
            status: 503,
            json: {
              error: { code: 'unavailable', message: 'Latest company temporarily unavailable.' },
            },
          });
        }
        const res = await app.inject({
          method: req.method(),
          url: url.pathname + url.search,
          headers: req.headers(),
          ...(req.postData() ? { payload: req.postData() } : {}),
        });
        if (req.method() === 'PATCH') {
          receipts.push({ status: res.statusCode, key: req.headers()['idempotency-key'] });
          if (res.statusCode === 412 && faults.failReadAfterConflict) {
            faults.failReadAfterConflict = false;
            faults.failNextRead = true;
          }
          if (res.statusCode === 200 && faults.dropReceipt) {
            faults.dropReceipt = false;
            return route.abort('failed');
          }
        }
        return route.fulfill({
          status: res.statusCode,
          contentType: 'application/json',
          body: res.body,
        });
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(origin + '/fleet?group=operators');
      const directory = page.getByRole('region', { name: 'Fleet companies' });
      await directory.getByRole('link', { name: /North fixture area/ }).waitFor();
      await page.getByRole('searchbox', { name: 'Find a fleet operator' }).fill('North');
      await directory
        .getByRole('link', { name: /South fixture area/ })
        .waitFor({ state: 'detached' });
      await directory.getByRole('link', { name: /North fixture area/ }).waitFor();
      assert.equal(await directory.getByRole('link').count(), 1);
      await directory.getByRole('link', { name: /North fixture area/ }).click();
      await page.getByRole('heading', { name: 'Review fleet · Fleet owner' }).waitFor();
      const fleet = page.getByRole('heading', { name: 'Review fleet vehicles' }).locator('..');
      await fleet.getByText('FIX-NORTH', { exact: true }).waitFor();
      assert.equal(await fleet.getByText('FIX-SOUTH', { exact: true }).count(), 0);
      const input = page.getByRole('textbox', { name: 'Depot / operating base' });
      const value = 'Review depot ' + width + ' ' + theme;
      await input.fill(value);
      await page.getByRole('button', { name: 'Save operator details' }).click();
      await page
        .getByRole('status', { name: '' })
        .filter({ hasText: 'Operator details saved.' })
        .waitFor();
      assert.equal(
        (await f.owner.query('SELECT depot FROM app.fleet_operators WHERE id=$1', [operator.id]))
          .rows[0].depot,
        value,
      );
      await page.reload();
      await input.waitFor();
      assert.equal(await input.inputValue(), value);
      assert.equal(await page.locator('.rk-company-field output').innerText(), 'FIX-NORTH');
      await page.getByText('Contact details and region', { exact: true }).click();
      assert.equal(
        await page.getByRole('textbox', { name: 'Operator region' }).inputValue(),
        'North fixture area',
      );
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        widths: [...document.querySelectorAll('.rk-company-panel')].map((e) =>
          Math.round(e.getBoundingClientRect().width),
        ),
      }));
      assert.equal(layout.overflow, 0);
      console.log(JSON.stringify({ scenario: 'OPS-PARTNER-03', width, height, theme, ...layout }));
      if (evidence)
        await page.screenshot({
          path: evidence + '/' + theme + '-' + width + '-company.png',
          fullPage: true,
        });
      await checkEditRecovery({
        page,
        context,
        depot: input,
        operatorId: operator.id,
        fixture: f,
        faults,
        receipts,
        width,
        theme,
      });
      await page.getByRole('link', { name: 'All operators' }).click();
      await directory.getByRole('link', { name: /South fixture area/ }).click();
      await page
        .getByRole('heading', { name: 'Review fleet vehicles' })
        .locator('..')
        .getByText('FIX-SOUTH', { exact: true })
        .waitFor();
      assert.equal(await input.inputValue(), '');
      await context.close();
    }
  assert.equal(writes.length, 30);
  assert.deepEqual(errors, []);
});
