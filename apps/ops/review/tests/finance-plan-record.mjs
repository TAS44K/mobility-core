import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { financePlanFixture } from '../../../../services/api-next/tests/helpers/finance-plan-fixture.ts';

test('OPS-FIN-PLAN-01/02/03 selected account, verified purchase and unexplained membership end', async (t) => {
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
      const f = await financePlanFixture(t, false);
      const ctx = await browser.newContext({
        viewport: { width, height },
        colorScheme: theme,
        hasTouch: width < 1200,
      });
      try {
        await ctx.addInitScript((theme) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'fixture-refresh');
          localStorage.setItem('trotxi-ops-appearance', theme);
        }, theme);
        let failRead = false,
          unconfirmedSource = false;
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
                  account: { id: f.adminId, role: 'admin', displayName: 'Finance fixture' },
                },
              },
            });
          if (url.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          assert.equal(req.method(), 'GET');
          if (
            unconfirmedSource &&
            url.pathname === '/v1/ops/riders' &&
            url.searchParams.has('ending')
          )
            return route.fulfill({ json: { data: [], page: { nextCursor: null } } });
          if (failRead && url.pathname === '/v1/ops/riders/' + f.activeRider)
            return route.fulfill({
              status: 503,
              json: {
                error: { code: 'unavailable', message: 'Plan history temporarily unavailable.' },
              },
            });
          const res = await f.app.inject({
            method: 'GET',
            url: url.pathname + url.search,
            headers: req.headers(),
          });
          return route.fulfill({
            status: res.statusCode,
            contentType: 'application/json',
            body: res.body,
          });
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(9000);
        await page.goto(origin + '/payments');
        const active = page.getByRole('button', { name: 'Active plans', exact: true });
        const unknown = page.getByRole('button', { name: 'Cancelled plans', exact: true });
        await unknown.click();
        await page
          .getByText('No membership endings recorded this month.', { exact: true })
          .waitFor();
        assert.equal(await unknown.locator('strong').innerText(), '—');
        await f.endMembership();
        await page.reload();
        await page.getByRole('button', { name: /Fixture Delta/ }).click();
        const finder = page.getByRole('searchbox', { name: 'Find a rider or plan' });
        await finder.fill('no-such-record');
        await page.getByText('No recorded endings match your search.', { exact: true }).waitFor();
        await finder.fill(f.endedPeriod.membership_id);
        await page.getByRole('button', { name: /Fixture Delta/ }).click();
        await page.getByRole('button', { name: 'Full record', exact: true }).click();
        await page
          .getByRole('dialog')
          .getByText(f.endedPeriod.membership_id, { exact: true })
          .waitFor();
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        assert.equal(await finder.inputValue(), f.endedPeriod.membership_id);
        unconfirmedSource = true;
        await page.getByRole('button', { name: 'Clear search', exact: true }).click();
        await page
          .getByRole('alert')
          .filter({ hasText: 'Recorded membership endings are unavailable' })
          .waitFor()
          .catch(async (error) => {
            console.log(
              'Ending source check',
              width,
              theme,
              await finder.inputValue(),
              await page.locator('.rk-two-panels').innerText(),
            );
            throw error;
          });
        assert.equal(await page.getByText('No membership endings recorded this month.').count(), 0);
        unconfirmedSource = false;
        await page.getByRole('button', { name: /retry/i }).click();
        await page.getByRole('button', { name: /Fixture Delta/ }).waitFor();
        await page.getByRole('button', { name: 'Back to accounts', exact: true }).click();
        await page.getByRole('button', { name: /Fixture Alpha/ }).click();
        assert.equal(
          await active.locator('strong').innerText(),
          '1',
          'An ended membership still has an open billing period in this fixture.',
        );
        assert.equal(await unknown.locator('strong').innerText(), '—');
        await page.getByRole('button', { name: 'Full plan record' }).click();
        const dialog = page.getByRole('dialog', { name: 'Full plan record' });
        await dialog.getByText(f.period.membership_id, { exact: true }).waitFor();
        const box = await dialog.boundingBox();
        const link = dialog.getByRole('button', { name: 'View linked payment' });
        if (out)
          await page.screenshot({ path: resolve(out, 'finance-' + width + '-' + theme + '.png') });
        await link.click();
        const purchase = page.locator('aside.detail-drawer');
        await purchase.getByText(f.active.attempt.reference, { exact: true }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('purchase'), f.active.id);
        assert.equal(new URL(page.url()).searchParams.get('period'), f.period.id);
        await page.reload();
        await purchase.getByText(f.active.attempt.reference, { exact: true }).waitFor();
        await purchase.getByRole('button', { name: 'Close', exact: true }).click();
        await dialog.getByRole('button', { name: 'View linked payment' }).waitFor();
        await dialog.getByRole('button', { name: 'Back to accounts' }).click();
        assert.equal(
          await page.getByRole('button', { name: /Fixture Alpha/ }).getAttribute('aria-pressed'),
          'true',
        );
        await page.getByRole('button', { name: /Fixture Delta/ }).click();
        await page.getByRole('button', { name: 'Full plan record' }).click();
        await dialog
          .getByText('Payment link unavailable for this ending.', { exact: true })
          .waitFor();
        assert.equal(await dialog.getByRole('button', { name: 'View linked payment' }).count(), 0);
        await dialog.getByRole('button', { name: 'Back to accounts' }).click();
        await page.getByRole('button', { name: /Fixture Empty/ }).click();
        await page.getByRole('button', { name: 'Full plan record' }).click();
        await dialog
          .getByText('No membership recorded for this account.', { exact: true })
          .waitFor();
        await dialog.getByRole('button', { name: 'Back to accounts' }).click();
        await page.getByRole('button', { name: /Fixture Alpha/ }).click();
        failRead = true;
        await page.getByRole('button', { name: 'Full plan record' }).click();
        await dialog.getByRole('alert').waitFor();
        assert.equal(await dialog.getByText('No membership recorded for this account.').count(), 0);
        failRead = false;
        await dialog.getByRole('button', { name: /retry/i }).click();
        await link.waitFor();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        assert.equal(overflow, 0);
        const blocked = [];
        for (const [purchaseId, riderId, periodId] of [
          [f.ended.id, f.activeRider, f.endedPeriod.id],
          [f.active.id, f.activeRider, f.endedPeriod.id],
        ]) {
          const q = new URLSearchParams({ purchase: purchaseId, rider: riderId, period: periodId });
          await page.goto(origin + '/payments?' + q);
          const alert = purchase.getByRole('alert');
          await alert.waitFor();
          assert.match(await alert.innerText(), /This payment does not match the selected record/);
          assert.equal(
            await purchase.getByRole('heading', { name: 'Provider attempts' }).count(),
            0,
          );
          blocked.push(true);
        }
        const obsolete = new URLSearchParams({
          account: f.endedRider,
          plan: 'record',
          purchase: f.ended.id,
          rider: f.endedRider,
          period: f.endedPeriod.id,
        });
        await page.goto(origin + '/payments?' + obsolete);
        const obsoleteAlert = purchase.getByRole('alert');
        await obsoleteAlert.waitFor();
        assert.match(await obsoleteAlert.innerText(), /no verified link/);
        measurements.push({
          width,
          height,
          theme,
          dialog: box,
          documentOverflow: overflow,
          activePlans: 1,
          unclassifiedEnds: 1,
          cancelledPlans: null,
          ownedPayment: true,
          retainedOnReload: true,
          missingLink: true,
          noMembership: true,
          unavailableAndRetry: true,
          recordedEndingsBefore: 0,
          recordedEndingsAfter: 1,
          unmatchedSearch: true,
          missingSourceIdentified: true,
          blockedWrongRider: blocked[0],
          blockedWrongPeriod: blocked[1],
          endedPlanPaymentWithheldOnReload: true,
        });
        if (out)
          writeFileSync(
            resolve(out, 'regular-app.json'),
            JSON.stringify(measurements, null, 2) + '\n',
          );
      } finally {
        await ctx.close();
      }
    }
});
