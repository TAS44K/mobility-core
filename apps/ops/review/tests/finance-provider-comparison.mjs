import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { financePlanFixture } from '../../../../services/api-next/tests/helpers/finance-plan-fixture.ts';

test('OPS-FIN-COMPARE-01/02/03/04 and OPS-FIN-LEDGER-02 across both appearances and three viewports', async (t) => {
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
      const f = await financePlanFixture(t),
        seeds = await f.seedComparisons();
      await seeds.processed();
      await seeds.external();
      const ctx = await browser.newContext({
        viewport: { width, height },
        colorScheme: theme,
        hasTouch: width < 1200,
      });
      try {
        await ctx.addInitScript((v) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'fixture-refresh');
          localStorage.setItem('trotxi-ops-appearance', v);
        }, theme);
        const keys = [],
          errors = [];
        let failSource = false,
          loseReceipt = true;
        await ctx.route('**/*', async (route) => {
          const req = route.request(),
            u = new URL(req.url());
          if (u.origin === origin) return route.continue();
          if (u.origin !== 'http://127.0.0.1:4186') return route.abort();
          if (u.pathname === '/v1/auth/refresh')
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
          if (u.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          if (failSource && u.pathname === '/v1/ops/payments/comparisons')
            return route.fulfill({
              status: 503,
              json: {
                error: {
                  code: 'unavailable',
                  message: 'Provider comparisons temporarily unavailable.',
                },
              },
            });
          const write = req.method() === 'POST';
          if (write) {
            assert.match(u.pathname, /^\/v1\/ops\/payments\/comparisons\/[0-9a-f-]+\/decisions$/);
            keys.push(req.headers()['idempotency-key']);
          } else assert.equal(req.method(), 'GET');
          const r = await f.app.inject({
            method: req.method(),
            url: u.pathname + u.search,
            headers: req.headers(),
            ...(write ? { payload: req.postDataJSON() } : {}),
          });
          if (write && loseReceipt) {
            assert.equal(r.statusCode, 200, r.body);
            loseReceipt = false;
            return route.fulfill({
              status: 503,
              json: { error: { code: 'unavailable', message: 'Decision receipt unavailable.' } },
            });
          }
          return route.fulfill({
            status: r.statusCode,
            contentType: 'application/json',
            body: r.body,
          });
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(9000);
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.goto(origin + '/payments');
        const button = (s) => page.getByRole('button', { name: s, exact: true });
        const panel = page.getByRole('region', { name: 'Provider comparison', exact: true });
        const select = async (label) => {
          try {
            await panel.getByRole('button', { name: label }).click();
          } catch (e) {
            throw Error(
              String(e) +
                '; ' +
                width +
                ' ' +
                theme +
                ' ' +
                page.url() +
                ' ' +
                (await panel.innerText()),
            );
          }
        };
        await button('Reconciliation').click();
        await panel.waitFor();
        await select(/Fixture Pending.*Charge/);
        const detail = panel.locator('.rk-comparison-detail');
        await detail.getByRole('heading', { name: 'Fixture Pending', exact: true }).waitFor();
        await detail.getByText(seeds.pending.attempt.reference, { exact: true }).waitFor();
        assert.equal(await detail.getByText('Unavailable', { exact: true }).count(), 3);
        await select(/Fixture Difference.*Charge/);
        await detail.getByText('70202', { exact: true }).waitFor();
        const detailRows = await detail
          .locator('.rk-facts,dl')
          .first()
          .innerText()
          .catch(() => detail.innerText());
        assert.match(detailRows, /20\.00/);
        await button('View full record').click();
        const drawer = page.locator('aside.detail-drawer');
        await drawer.getByText('Provider attempts', { exact: true }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('purchase'), seeds.different.id);
        await page.reload();
        await drawer.getByText('Provider attempts', { exact: true }).waitFor();
        await drawer
          .getByRole('region', { name: 'Provider evidence' })
          .getByText('70202', { exact: true })
          .waitFor();
        const genuine = page.url(),
          differentPurchase = new URL(genuine);
        differentPurchase.searchParams.set('purchase', seeds.exact.id);
        differentPurchase.searchParams.delete('rider');
        await page.goto(differentPurchase.href);
        await drawer
          .getByRole('alert')
          .filter({ hasText: 'This payment does not belong to the selected comparison.' })
          .waitFor();
        await page.goto(genuine);
        await drawer
          .getByRole('region', { name: 'Provider evidence' })
          .getByText('70202', { exact: true })
          .waitFor();
        await drawer.getByRole('button', { name: 'Close', exact: true }).click();
        await detail.getByText('70202', { exact: true }).waitFor();
        const metricsBox = await page
          .getByRole('button', { name: 'Payments collected', exact: true })
          .evaluate((tile) => {
            const range = document.createRange();
            range.selectNodeContents(tile.querySelector('strong'));
            const value = range.getBoundingClientRect(),
              art = tile.querySelector('.rk-metric-field').getBoundingClientRect();
            return {
              horizontalGap: Math.max(art.left - value.right, value.left - art.right),
              verticalGap: Math.max(art.top - value.bottom, value.top - art.bottom),
            };
          });
        assert.ok(
          metricsBox.horizontalGap >= 0 || metricsBox.verticalGap >= 0,
          'Collected total overlaps its artwork: ' + JSON.stringify(metricsBox),
        );
        const accent = await panel
          .getByRole('button', { name: 'Open', exact: true })
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        assert.equal(accent, theme === 'dark' ? 'rgb(141, 90, 184)' : 'rgb(107, 99, 110)');
        assert.equal(
          await panel
            .getByRole('button', { name: 'Review difference' })
            .evaluate((el) => getComputedStyle(el).backgroundColor),
          accent,
        );
        const viewportOverflow = () =>
          page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.equal(await viewportOverflow(), 0);
        const listBox = await panel.locator('.rk-directory-list').boundingBox(),
          detailBox = await detail.boundingBox();
        await button('Review difference').scrollIntoViewIfNeeded();
        if (out)
          await page.screenshot({
            path: resolve(out, 'comparison-' + width + '-' + theme + '.png'),
          });
        await button('Review difference').click();
        let dialog = page.getByRole('dialog', { name: 'Flag this discrepancy?' });
        await dialog.getByText(/20\.00/).waitFor();
        await dialog
          .getByLabel('Decision reason')
          .fill('Signed provider receipt is GHS 20.00 short.');
        const bounds = await dialog.boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
        const dialogOverflow = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
        assert.equal(dialogOverflow, 0);
        if (out)
          await page.screenshot({ path: resolve(out, 'decision-' + width + '-' + theme + '.png') });
        const prior = await seeds.balance();
        await dialog.getByRole('button', { name: 'Flag discrepancy', exact: true }).click();
        await dialog.getByRole('alert').waitFor();
        await dialog.getByRole('button', { name: 'Flag discrepancy', exact: true }).click();
        await panel.getByText('Discrepancy flagged.', { exact: true }).waitFor();
        assert.equal(keys[0], keys[1]);
        await page.reload();
        await detail
          .getByText('Signed provider receipt is GHS 20.00 short.', { exact: true })
          .waitFor();
        await button('Matched').click();
        await panel.getByText('No matched comparisons.', { exact: true }).waitFor();
        await button('Open').click();
        await select(/Fixture Harmony.*Charge/);
        await detail.getByText('70201', { exact: true }).waitFor();
        await button('Confirm match').click();
        dialog = page.getByRole('dialog', { name: 'Confirm this match?' });
        await dialog.getByLabel('Decision reason').fill('Both references and amounts checked.');
        await dialog.getByRole('button', { name: 'Confirm match', exact: true }).click();
        await panel.getByText('Match confirmed.', { exact: true }).waitFor();
        assert.equal((await seeds.comparisonDecisions()).length, 2);
        assert.deepEqual(await seeds.balance(), prior);
        await button('Open').click();
        await panel
          .getByRole('button', { name: /Fixture Return.*Refund/ })
          .first()
          .waitFor();
        await panel.getByRole('combobox', { name: 'Comparison order' }).selectOption('oldest');
        await select(/Fixture Return.*Refund · Exact match/);
        await detail.getByText('paystack-refund-id:40501', { exact: true }).waitFor();
        await select(/Fixture Return.*Refund · Incomplete evidence/);
        await detail.getByText('paystack-refund-id:40502', { exact: true }).waitFor();
        await failAndRecover();
        await button('Payments').click();
        const ledger = page.getByRole('group', { name: 'Ledger status' });
        const statusRows = {};
        for (const [status, name] of [
          ['Settled', 'Fixture Harmony'],
          ['Pending', 'Fixture Pending'],
          ['Refunded', 'Fixture Return'],
        ]) {
          await ledger.getByRole('button', { name: status, exact: true }).click();
          const table = page.locator('.rk-finance-record-table');
          await table.getByText(name, { exact: true }).waitFor();
          await page.waitForFunction(
            (expected) =>
              document.querySelectorAll('.rk-finance-record-table tbody tr').length === 1 &&
              document
                .querySelector('.rk-finance-record-table tbody')
                ?.textContent.includes(expected),
            name,
          );
          statusRows[status] = await table.locator('tbody tr').count();
          assert.equal(statusRows[status], 1);
          assert.equal(await table.evaluate((el) => el.scrollWidth - el.clientWidth), 0);
        }
        assert.deepEqual(errors, []);
        measurements.push({
          width,
          height,
          theme,
          selectedFill: accent,
          valueToArtGapPx: metricsBox,
          listWidth: listBox.width,
          detailWidth: detailBox.width,
          dialogWidth: bounds.width,
          pageOverflowPx: await viewportOverflow(),
          dialogOverflowPx: dialogOverflow,
          chargeDifferenceMinor: 2000,
          exactDifferenceMinor: 0,
          missingDifferenceMinor: null,
          decisionRequests: keys.length,
          storedDecisions: 2,
          ledgerRows: statusRows,
        });
        async function failAndRecover() {
          failSource = true;
          await page.reload();
          await page
            .getByRole('alert')
            .filter({ hasText: 'Provider comparisons temporarily unavailable.' })
            .waitFor();
          assert.equal(await panel.getByText('No open comparisons.').count(), 0);
          failSource = false;
          await page.getByRole('button', { name: /retry/i }).click();
          await detail.getByText('paystack-refund-id:40502', { exact: true }).waitFor();
        }
      } finally {
        await ctx.close();
      }
    }
  assert.equal(measurements.length, 6);
  if (out)
    writeFileSync(
      resolve(out, 'comparison-measurements.json'),
      JSON.stringify(measurements, null, 2) + '\n',
    );
});
