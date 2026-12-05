import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { supportFixture } from '../../../../services/api-next/tests/helpers/support-case-fixture.ts';

test('OPS-SUPPORT-ESC-03 staff create, escalate, find, acknowledge and reopen case history through the support workspace', async (t) => {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME,
    headless: true,
  });
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port,
    out = process.env.OPS_EVIDENCE_DIR,
    measurements = [];
  if (out) mkdirSync(out, { recursive: true });
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      const f = await supportFixture(t);
      let writes = 0,
        unavailable = false,
        loseReceipt = width === 1440 && theme === 'dark',
        lost = 0;
      async function signIn(who) {
        const ctx = await browser.newContext({
          viewport: { width, height },
          hasTouch: width < 1200,
        });
        await ctx.addInitScript((theme) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'isolated-review');
          localStorage.setItem('trotxi-ops-appearance', theme);
        }, theme);
        await ctx.route('**/*', async (route) => {
          const req = route.request(),
            u = new URL(req.url());
          if (u.origin === origin) return route.continue();
          if (u.origin !== 'http://127.0.0.1:4186') return route.abort();
          if (u.pathname === '/v1/auth/refresh')
            return route.fulfill({
              json: {
                data: {
                  accessToken: who,
                  refreshToken: 'isolated-review',
                  account: {
                    id: f.people[who],
                    role: 'admin',
                    displayName: who === 'owner' ? 'Case owner' : 'Review supervisor',
                  },
                },
              },
            });
          if (u.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          if (unavailable && u.pathname === '/v1/ops/support-cases' && req.method() === 'GET')
            return route.fulfill({
              status: 503,
              json: { error: { code: 'unavailable', message: 'Case records unavailable.' } },
            });
          if (req.method() !== 'GET') assert.ok(u.pathname.startsWith('/v1/ops/support-cases'));
          if (req.method() === 'POST' && u.pathname.endsWith('/escalations')) writes++;
          const rr = await f.app.inject({
            method: req.method(),
            url: u.pathname + u.search,
            headers: req.headers(),
            ...(req.postData() ? { payload: req.postData() } : {}),
          });
          if (
            loseReceipt &&
            req.method() === 'POST' &&
            u.pathname.endsWith('/escalations') &&
            rr.statusCode === 200
          ) {
            loseReceipt = false;
            lost++;
            return route.abort('connectionreset');
          }
          return route.fulfill({
            status: rr.statusCode,
            contentType: 'application/json',
            body: rr.body,
          });
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(12000);
        await page.goto(origin + '/support');
        return { ctx, page };
      }
      const { ctx, page } = await signIn('owner'),
        main = page.locator('main'),
        kpi = main.getByRole('group', { name: 'Escalated', exact: true }).locator('strong');
      async function checkMetric(page, value) {
        await page.waitForFunction(
          (value) =>
            document.querySelector('[role="group"][aria-label="Escalated"] strong')?.textContent ===
            value,
          value,
        );
      }
      try {
        await checkMetric(page, '0');
        await main.getByRole('button', { name: 'New case', exact: true }).click();
        let modal = page.getByRole('dialog', { name: 'Create support case' });
        await modal.getByLabel('Person', { exact: true }).selectOption(f.people.rider);
        await modal.getByLabel('Subject', { exact: true }).fill(f.newCase.subject);
        await modal.getByLabel('Category', { exact: true }).selectOption('journey');
        await modal.getByLabel('Route', { exact: true }).selectOption(f.newCase.routeId);
        await modal.getByLabel('Description', { exact: true }).fill(f.newCase.description);
        await modal.getByRole('button', { name: 'Create case', exact: true }).click();
        await page
          .getByRole('dialog', { name: 'Support case created' })
          .getByRole('button', { name: 'View case' })
          .click();
        await main.getByRole('button', { name: 'Take ownership' }).click();
        await main.getByRole('button', { name: 'Ownership', exact: true }).click();
        const launch = main.getByRole('button', { name: 'Escalate case', exact: true });
        await launch.click();
        modal = page.getByRole('dialog', { name: 'Escalate support case' });
        await modal.waitFor();
        assert.equal(
          await modal.getByRole('button', { name: 'Review escalation' }).isDisabled(),
          true,
        );
        await page.keyboard.press('Escape');
        await launch.click();
        const reason = 'Review the change in pickup responsibility.';
        async function fill() {
          await modal.getByLabel('Escalate to').selectOption(f.people.lead);
          await modal.getByLabel('Reason', { exact: true }).fill(reason);
        }
        await fill();
        const dims = async (dlg) => {
          const box = await dlg.boundingBox(),
            footer = await dlg.locator('footer').boundingBox(),
            btn = await dlg.locator('footer button').first().boundingBox();
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          assert.equal(overflow, 0);
          assert.equal(await dlg.evaluate((e) => e.scrollWidth - e.clientWidth), 0);
          assert.ok(footer.y + footer.height <= height);
          return { box, footerHeight: footer.height, secondaryWidth: btn.width, overflow };
        };
        const inputOverflow = await modal
          .locator('textarea')
          .evaluate((el) => Math.max(0, el.scrollHeight - el.clientHeight));
        const nameOverflow = await modal
          .locator('.support-selected-name')
          .evaluate((el) => Math.max(0, el.scrollWidth - el.clientWidth));
        assert.equal(inputOverflow, 0, 'The complete reason is visible');
        assert.equal(nameOverflow, 0, 'The selected supervisor is visible');
        const form = await dims(modal),
          field = await modal.locator('label').first().boundingBox();
        if (width === 1440) {
          assert.deepEqual(form.box, { x: 380, y: 243.5, width: 680, height: 537 });
          assert.equal(form.secondaryWidth, 208);
        }
        if (out)
          await page.screenshot({ path: resolve(out, 'reason-' + width + '-' + theme + '.png') });
        await modal.getByRole('button', { name: 'Review escalation' }).click();
        const confirm = page.getByRole('dialog', { name: 'Confirm escalation' });
        await confirm.getByText(reason, { exact: true }).waitFor();
        const confirmation = await dims(confirm);
        if (out)
          await page.screenshot({ path: resolve(out, 'confirm-' + width + '-' + theme + '.png') });
        if (width === 1440)
          assert.deepEqual(confirmation.box, { x: 380, y: 264.5, width: 680, height: 495 });
        await confirm.getByRole('button', { name: 'Cancel' }).click();
        assert.equal(writes, 0);
        await launch.click();
        await fill();
        await modal.getByRole('button', { name: 'Review escalation' }).click();
        await confirm.getByRole('button', { name: 'Escalate case', exact: true }).click();
        if (width === 1440 && theme === 'dark') {
          await confirm.getByRole('alert').waitFor();
          await confirm.getByRole('button', { name: 'Escalate case', exact: true }).click();
        }
        const receipt = page.getByRole('dialog', { name: 'Case escalated', exact: true });
        await receipt.getByText('Supervisor notified', { exact: true }).waitFor();
        const success = await dims(receipt);
        if (out)
          await page.screenshot({ path: resolve(out, 'success-' + width + '-' + theme + '.png') });
        await receipt.getByText('Owner: Case owner').waitFor();
        await receipt.getByText('Escalated to: Review supervisor').waitFor();
        await receipt.getByRole('button', { name: 'Done' }).click();
        await checkMetric(page, '1');
        assert.equal(
          await main
            .getByRole('button', { name: 'Escalated', exact: true })
            .getAttribute('aria-pressed'),
          'true',
        );
        await main.getByRole('button', { name: 'My reviews' }).click();
        await main.getByText('No cases await your review.').waitFor();
        const { ctx: other, page: supervisor } = await signIn('lead'),
          board = supervisor.locator('main');
        await board.getByRole('button', { name: 'My reviews' }).click();
        await board.getByRole('button', { name: 'Acknowledge review' }).click();
        await checkMetric(supervisor, '0');
        await board.getByText('No cases await your review.').waitFor();
        await other.close();
        await page.reload();
        await checkMetric(page, '0');
        await main.getByRole('button', { name: 'Timeline', exact: true }).click();
        const history = main.getByRole('list', { name: 'Case history' });
        await history.getByText('Supervisor review acknowledged', { exact: true }).waitFor();
        await history.getByText('Escalated for supervisor review', { exact: true }).waitFor();
        assert.equal(await history.locator('li').count(), 4);
        if (out)
          await page.screenshot({ path: resolve(out, 'history-' + width + '-' + theme + '.png') });
        unavailable = true;
        await page.reload();
        await main.getByText('Case records unavailable.').waitFor();
        assert.equal(await kpi.textContent(), '—');
        unavailable = false;
        await main.getByRole('button', { name: 'Retry', exact: true }).first().click();
        await checkMetric(page, '0');
        measurements.push({
          width,
          height,
          theme,
          form,
          firstField: field,
          reasonOverflow: inputOverflow,
          supervisorNameOverflow: nameOverflow,
          confirmation,
          success,
          historyEntries: 4,
          addressedReviews: 1,
          pendingAfterReview: 0,
          unavailable: '—',
          transportRetries: lost,
        });
      } catch (e) {
        if (out) {
          writeFileSync(
            resolve(out, 'error.txt'),
            (await page.locator('body').innerText()).slice(-5000),
          );
          await page.screenshot({ path: resolve(out, 'error.png') });
        }
        throw e;
      } finally {
        await ctx.close();
      }
    }
  if (out)
    writeFileSync(resolve(out, 'support-measurements.json'), JSON.stringify(measurements, null, 2));
});
