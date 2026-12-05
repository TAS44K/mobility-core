import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { offeredFixture } from '../../../../services/api-next/tests/helpers/standby-offer-fixture.ts';

test('OPS-RIDER-OFFER-03 keeps a rider on the waitlist after withdrawing their specific offer', async (t) => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const s = await preview({ configFile: false, root, preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => s.close());
  const browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME,
    headless: true,
  });
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:' + s.httpServer.address().port;
  const out = process.env.OPS_EVIDENCE_DIR;
  if (out) mkdirSync(out, { recursive: true });
  const records = [];
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      const f = await offeredFixture(t);
      await f.verify();
      const app = await f.join();
      const issued = await f.offer(app.id);
      const offerId = issued.offer.id;
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1200 });
      await ctx.addInitScript((theme) => {
        sessionStorage.setItem('trotxi.ops.refresh', 'review-local');
        localStorage.setItem('trotxi-ops-appearance', theme);
      }, theme);
      let withdrawalCalls = 0;
      await ctx.route('**/*', async (r) => {
        const req = r.request(),
          url = new URL(req.url());
        if (url.origin === origin) return r.continue();
        if (url.origin !== 'http://127.0.0.1:4186') return r.abort();
        if (url.pathname === '/v1/auth/refresh')
          return r.fulfill({
            json: {
              data: {
                accessToken: 'ops',
                refreshToken: 'review-local',
                account: { id: f.adminId, role: 'admin', displayName: 'Review operator' },
              },
            },
          });
        if (url.pathname === '/v1/auth/passkeys')
          return r.fulfill({ json: { data: { registered: true, verified: true } } });
        if (req.method() !== 'GET') {
          assert.equal(url.pathname, '/v1/ops/standby/' + app.id + '/offers/withdraw');
          assert.deepEqual(req.postDataJSON(), { offerId });
          withdrawalCalls++;
        }
        const rr = await f.app.inject({
          method: req.method(),
          url: url.pathname + url.search,
          headers: req.headers(),
          ...(req.postData() ? { payload: req.postData() } : {}),
        });
        return r.fulfill({ status: rr.statusCode, contentType: 'application/json', body: rr.body });
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(12000);
      await page.goto(origin + '/riders');
      await page.getByRole('link', { name: 'Waitlist', exact: true }).click();
      const main = page.locator('main');
      await main.getByRole('combobox', { name: /^Status/ }).selectOption('offered');
      const rider = main.getByRole('button', { name: /Offer rider/ }).first();
      await rider.click();
      await main.getByRole('button', { name: 'View offer', exact: true }).click();
      const launch = main.getByRole('button', { name: 'Withdraw offer', exact: true });
      await launch.click();
      const dialog = page.getByRole('dialog', { name: 'Withdraw service offer?' });
      await dialog.getByText('The request remains on the waitlist.', { exact: true }).waitFor();
      assert.equal(await dialog.getByText('Awaiting rider acceptance', { exact: true }).count(), 1);
      const box = await dialog.boundingBox(),
        actions = await dialog.locator('footer').boundingBox();
      const overflow = await dialog.evaluate((e) => e.scrollWidth - e.clientWidth);
      const pageOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.equal(overflow, 0);
      assert.equal(pageOverflow, 0);
      assert.ok(actions.y + actions.height <= height);
      if (width === 1440) assert.deepEqual(box, { x: 380, y: 276, width: 680, height: 472 });
      const card = await dialog.locator('section').first().boundingBox();
      const keep = await dialog.getByRole('button', { name: 'Keep offer' }).boundingBox();
      const confirmButton = await dialog
        .getByRole('button', { name: 'Withdraw offer', exact: true })
        .boundingBox();
      if (width === 1440) {
        assert.deepEqual(
          [card.x - box.x, card.y - box.y, card.width, card.height],
          [28, 108, 624, 96],
        );
        assert.deepEqual([keep.width, confirmButton.width, actions.y - box.y], [210, 402, 402]);
      }
      if (out)
        await page.screenshot({ path: resolve(out, 'withdraw-' + width + '-' + theme + '.png') });
      await dialog.getByRole('button', { name: 'Keep offer' }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(withdrawalCalls, 0);
      await launch.click();
      await page.keyboard.press('Escape');
      await launch.waitFor();
      assert.equal(withdrawalCalls, 0);
      await launch.click();
      await dialog.getByRole('button', { name: 'Withdraw offer', exact: true }).click();
      await main.getByRole('heading', { name: 'Offer withdrawn' }).waitFor();
      await main.getByText('Offer rider’s request remains on the waitlist.').waitFor();
      assert.equal(withdrawalCalls, 1);
      await page.reload();
      await main
        .getByRole('button', { name: /Offer rider/ })
        .first()
        .click();
      await main.getByRole('button', { name: 'Prepare service offer' }).waitFor();
      await main.getByRole('button', { name: 'View offer' }).click();
      await main
        .getByText('Withdrawn', { exact: true })
        .filter({ visible: true })
        .first()
        .waitFor();
      assert.equal(await launch.count(), 0);
      const owner = (await f.call('GET', '/v1/me/standby')).json().data[0];
      assert.deepEqual(
        [owner.id, owner.state, owner.offer.id, owner.offer.state],
        [app.id, 'submitted', offerId, 'cancelled'],
      );
      assert.equal(f.initialized(), 0);
      records.push({
        width,
        height,
        theme,
        dialog: box,
        footerHeight: actions.height,
        readoutHeight: card.height,
        keepButtonWidth: keep.width,
        withdrawButtonWidth: confirmButton.width,
        pageOverflow,
        dialogOverflow: overflow,
        confirmations: withdrawalCalls,
        requestRetainedAfterReload: true,
        checkoutRequests: f.initialized(),
      });
      await ctx.close();
    }
  if (out)
    writeFileSync(resolve(out, 'withdrawal-measurements.json'), JSON.stringify(records, null, 2));
});
