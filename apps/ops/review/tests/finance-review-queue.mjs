import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { financePlanFixture } from '../../../../services/api-next/tests/helpers/finance-plan-fixture.ts';

test('OPS-FIN-RECON-01/02 traverses real cursor pages and retries a recorded decision once', async (t) => {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.OPS_TEST_CHROME,
  });
  t.after(() => browser.close());
  const out = process.env.OPS_EVIDENCE_DIR;
  if (out) mkdirSync(out, { recursive: true });
  const measurements = [];
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      const f = await financePlanFixture(t);
      const ctx = await browser.newContext({
        viewport: { width, height },
        colorScheme: theme,
        hasTouch: width < 1200,
      });
      try {
        await ctx.addInitScript((appearance) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'fixture-refresh');
          localStorage.setItem('trotxi-ops-appearance', appearance);
        }, theme);
        const keys = [];
        const pageSizes = [];
        let failList = false,
          loseReceipt = true,
          targetId;
        await ctx.route('**/*', async (route) => {
          const req = route.request(),
            url = new URL(req.url());
          if (url.origin === origin) return route.continue();
          if (url.origin !== 'http://127.0.0.1:4186') return route.abort();
          if (url.pathname === '/v1/auth/refresh')
            return route.fulfill({
              json: {
                data: {
                  accessToken: f.staffToken,
                  refreshToken: 'fixture-refresh',
                  account: {
                    id: f.adminId,
                    role: 'admin',
                    isSuperadmin: true,
                    displayName: 'Finance reviewer',
                  },
                },
              },
            });
          if (url.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          if (failList && url.pathname === '/v1/ops/payments/reviews')
            return route.fulfill({
              status: 503,
              json: {
                error: { code: 'unavailable', message: 'Payment review source unavailable.' },
              },
            });
          const write = req.method() === 'POST';
          if (write) {
            assert.equal(url.pathname, '/v1/ops/payments/reviews/' + targetId + '/decisions');
            keys.push(req.headers()['idempotency-key']);
          } else assert.equal(req.method(), 'GET');
          const result = await f.app.inject({
            method: req.method(),
            url: url.pathname + url.search,
            headers: req.headers(),
            ...(write ? { payload: req.postDataJSON() } : {}),
          });
          if (write && loseReceipt) {
            assert.equal(result.statusCode, 200, result.body);
            loseReceipt = false;
            return route.fulfill({
              status: 503,
              json: {
                error: {
                  code: 'receipt_unavailable',
                  message: 'Decision receipt temporarily unavailable.',
                },
              },
            });
          }
          return route.fulfill({
            status: result.statusCode,
            contentType: 'application/json',
            body: result.body,
          });
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(9000);
        await page.goto(origin + '/payments');
        const allReviews = page.getByRole('button', { name: 'Reconciliation', exact: true });
        // A cold start includes the sign-in check and lazy workspace load.
        // Keep the standard action timeout after the workspace becomes visible.
        await allReviews.waitFor({ state: 'visible', timeout: 30000 });
        await allReviews.click();
        await page.getByRole('tab', { name: 'Manual reviews' }).click();
        await page.getByText('No payment reviews need a decision.', { exact: true }).waitFor();
        const seeded = await f.seedOpenReviews(201);
        targetId = seeded.find((r) => r.purchase_id === f.ended.id).id;
        await page.reload();
        const next = page.getByRole('button', { name: 'Next reviews', exact: true });
        await next.waitFor();
        // Summary and row requests finish independently. A ready table does
        // not imply that the report has replaced its loading placeholder.
        const issueCount = page
          .getByRole('button', { name: 'Payment issues', exact: true })
          .locator('strong');
        await issueCount.filter({ hasNotText: '—' }).waitFor();
        assert.equal(await issueCount.innerText(), '201');
        pageSizes.push(await page.getByRole('button', { name: 'Resolve', exact: true }).count());
        for (let i = 0; i < 4; i++) {
          const reply = page.waitForResponse(
            (r) => new URL(r.url()).pathname === '/v1/ops/payments/reviews' && r.ok(),
          );
          await next.click();
          const data = await (await reply).json();
          pageSizes.push(data.data.length);
          if (i < 3) await next.waitFor();
        }
        assert.deepEqual(pageSizes, [50, 50, 50, 50, 1]);
        const last = page.getByRole('button', { name: 'View payment ' + f.ended.id, exact: true });
        await last.waitFor();
        await page.getByRole('button', { name: 'Previous reviews', exact: true }).click();
        await next.waitFor();
        await next.click();
        await last.waitFor();
        failList = true;
        await page.reload();
        await page
          .getByRole('alert')
          .filter({ hasText: 'Payment review source unavailable' })
          .waitFor();
        assert.equal(
          await page.getByText('No payment reviews need a decision.', { exact: true }).count(),
          0,
        );
        failList = false;
        await page.getByRole('button', { name: /retry/i }).click();
        await last.waitFor();
        await last.scrollIntoViewIfNeeded();
        const reviewTable = page.locator('.rk-finance-record-table').filter({ has: last });
        const tableOverflow = await reviewTable.evaluate((el) => el.scrollWidth - el.clientWidth);
        assert.equal(tableOverflow, 0);
        const actionBox = await page
          .getByRole('button', { name: 'Resolve', exact: true })
          .boundingBox();
        assert.ok(actionBox && actionBox.x >= 0 && actionBox.x + actionBox.width <= width + 1);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        const panel = await page
          .getByRole('region', { name: 'Reconciliation work queue', exact: true })
          .boundingBox();
        assert.equal(overflow, 0);
        assert.ok(panel && panel.x >= 0 && panel.x + panel.width <= width + 1);
        if (out)
          await page.screenshot({ path: resolve(out, 'queue-' + width + '-' + theme + '.png') });
        await last.click();
        const drawer = page.locator('aside.detail-drawer');
        await drawer.getByText('Provider attempts', { exact: true }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('purchase'), f.ended.id);
        await page.reload();
        await drawer.getByText('Provider attempts', { exact: true }).waitFor();
        await drawer.getByRole('button', { name: 'Close', exact: true }).click();
        await last.waitFor();
        await page.getByRole('button', { name: 'Resolve', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Resolve payment review' });
        await dialog.getByText(new RegExp(targetId)).waitFor();
        await dialog.getByLabel('Reason').fill('Verified the isolated review record.');
        await dialog.getByRole('button', { name: 'Record decision', exact: true }).click();
        await dialog
          .getByText('Decision receipt temporarily unavailable.', { exact: true })
          .waitFor();
        await dialog.getByRole('button', { name: 'Record decision', exact: true }).click();
        await dialog.waitFor({ state: 'hidden' });
        await page.getByText('No open reviews remain on this page.', { exact: true }).waitFor();
        assert.equal(new Set(keys).size, 1);
        assert.equal(keys.length, 2);
        assert.deepEqual(await f.decisionsFor(targetId), ['resolved']);
        await page.getByRole('button', { name: 'First reviews', exact: true }).click();
        await next.waitFor();
        await page.getByRole('button', { name: 'Payments collected', exact: true }).click();
        await page.getByRole('region', { name: 'Payments & transaction ledger' }).waitFor();
        await page.reload();
        await page.getByRole('region', { name: 'Payments & transaction ledger' }).waitFor();
        const ledger = page
          .locator('.rk-finance-record-table')
          .filter({ has: page.getByRole('button', { name: 'Details', exact: true }).first() });
        await ledger.waitFor();
        const ledgerOverflow = await ledger.evaluate((el) => el.scrollWidth - el.clientWidth);
        assert.equal(ledgerOverflow, 0);
        await page.getByRole('button', { name: 'Payment issues', exact: true }).click();
        await page.getByRole('region', { name: 'Failed payments & recovery' }).waitFor();
        await page.getByRole('button', { name: 'Active plans', exact: true }).click();
        await page.getByRole('region', { name: 'Accounts & commute plans' }).waitFor();
        measurements.push({
          width,
          height,
          theme,
          panel,
          tableOverflow,
          ledgerOverflow,
          actionBox,
          documentOverflow: overflow,
          openBefore: 0,
          openSeeded: 201,
          pageSizes,
          laterPageEmpty: true,
          retryRecovered: true,
          purchaseReload: true,
          confirmedDecisions: (await f.decisionsFor(targetId)).length,
          submissions: keys.length,
          sameCommandOnRetry: true,
          metricDestinations: 3,
        });
      } finally {
        await ctx.close();
      }
    }
  if (out)
    writeFileSync(
      resolve(out, 'reconciliation.json'),
      JSON.stringify(measurements, null, 2) + '\n',
    );
});
