import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { reliefAssignmentFixture } from '../../../../services/api-next/tests/helpers/relief-assignment-fixture.ts';

test('OPS-DISPATCH-RELIEF-03 Auto-match selects a departure, rechecks the proposed crew and stays on the same confirmed trip', async (t) => {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME,
    headless: true,
  });
  t.after(() => browser.close());
  const out = process.env.OPS_EVIDENCE_DIR,
    report = [];
  if (out) mkdirSync(out, { recursive: true });
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      const f = await reliefAssignmentFixture(t),
        ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1200 });
      try {
        await ctx.addInitScript((theme) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'isolated-review');
          localStorage.setItem('trotxi-ops-appearance', theme);
        }, theme);
        const attempts = [];
        let drop = width === 1440 && theme === 'dark';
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
                  refreshToken: 'isolated-review',
                  account: { id: f.adminId, role: 'admin', displayName: 'Review dispatcher' },
                },
              },
            });
          if (url.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          if (req.method() !== 'GET') {
            assert.equal(req.method(), 'PUT');
            assert.equal(url.pathname, '/v1/ops/trips/' + f.tripId + '/assignment');
            assert.equal(req.postDataJSON().confirmRelief, true);
          }
          const res = await f.app.inject({
            method: req.method(),
            url: url.pathname + url.search,
            headers: req.headers(),
            ...(req.postData() ? { payload: req.postData() } : {}),
          });
          if (res.statusCode >= 400)
            console.log(
              req.method(),
              url.pathname + url.search,
              res.statusCode,
              res.json().error?.message,
            );
          if (req.method() === 'PUT') {
            attempts.push({ status: res.statusCode, key: req.headers()['idempotency-key'] });
            if (drop && res.statusCode === 200) {
              drop = false;
              return route.abort('connectionreset');
            }
          }
          return route.fulfill({
            status: res.statusCode,
            contentType: 'application/json',
            body: res.body,
          });
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(8000);
        await page.goto(origin + '/trips?date=' + f.date);
        const map = page.locator('.rk-planning-map canvas.maplibregl-canvas');
        await map.waitFor();
        const originalMap = await map.elementHandle();
        await page.getByRole('button', { name: 'Auto-match', exact: true }).click();
        const picker = page.getByRole('combobox', { name: 'Choose a departure for relief' });
        await picker.selectOption(f.tripId).catch(async (e) => {
          console.log(
            'Service date',
            f.date,
            'options',
            await picker.locator('option').allTextContents(),
            (await page.locator('main').innerText()).slice(-700),
          );
          throw e;
        });
        const assignment = page.getByRole('region', { name: 'Current assignment' });
        const selectedMap = page.getByRole('region', { name: 'Selected departure map' });
        await selectedMap.getByRole('heading', { name: 'Northern Review Corridor' }).waitFor();
        assert.ok(await originalMap.evaluate((el) => el.isConnected));
        const vehicle = assignment.getByLabel('Proposed vehicle');
        await vehicle.selectOption(f.busy.id);
        await assignment
          .getByText(/Assignment conflict/)
          .first()
          .waitFor();
        const assign = assignment.getByRole('button', { name: 'Assign relief', exact: true });
        assert.equal(await assign.isEnabled(), false);
        await vehicle.selectOption(f.southVan.id);
        await assignment.getByText('6 of 6 assignment checks met · 100%').waitFor();
        await assign.click();
        const modal = page.getByRole('dialog', { name: 'Confirm relief reassignment?' });
        await modal.waitFor();
        await modal.getByText(f.driver.name + ' → ' + f.candidate.name).waitFor();
        await modal
          .getByText(/TEST-N16.*Northern Review Fleet.*TEST-S20.*Southern Review Fleet/)
          .waitFor();
        const geometry = await modal.evaluate((el) => {
          const rect = (el) => {
            const r = el.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height].map((x) => Math.round(x * 10) / 10);
          };
          const fields = [...el.querySelectorAll('.relief-comparison > div')];
          return {
            dialog: rect(el),
            instructionHiddenPixels: Math.max(
              0,
              Math.ceil(
                el.querySelector('.support-dialog-body > p').getBoundingClientRect().bottom -
                  el.querySelector('.support-dialog-body').getBoundingClientRect().bottom,
              ),
            ),
            fields: fields.map(rect),
            actions: [...el.querySelectorAll('footer button')].map(rect),
            viewportHorizontalOverflow: Math.max(
              0,
              document.documentElement.scrollWidth - innerWidth,
            ),
            dialogHorizontalOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
            fieldHorizontalOverflow: Math.max(
              ...fields.map((x) => Math.max(0, x.scrollWidth - x.clientWidth)),
            ),
            fieldTextOverflow: Math.max(
              ...fields.map((x) => {
                const r = document.createRange();
                r.selectNodeContents(x.querySelector('dd'));
                return Math.max(
                  0,
                  ...[...r.getClientRects()].map((b) =>
                    Math.ceil(b.right - x.getBoundingClientRect().right),
                  ),
                );
              }),
            ),
          };
        });
        for (const k of [
          'viewportHorizontalOverflow',
          'instructionHiddenPixels',
          'dialogHorizontalOverflow',
          'fieldHorizontalOverflow',
          'fieldTextOverflow',
        ])
          assert.equal(geometry[k], 0, theme + ' ' + width + ' ' + k);
        assert.equal(geometry.actions[0][3], width === 1440 ? 42 : 44);
        if (width === 1440) {
          assert.deepEqual(geometry.dialog, [380, 243.5, 680, 537]);
          assert.deepEqual(geometry.fields[0].slice(2), [610, 75]);
        }
        if (out)
          await page.screenshot({ path: resolve(out, 'review-' + width + '-' + theme + '.png') });
        await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
        assert.equal(attempts.length, 0);
        await assign.click();
        // Availability disappears after the dispatcher has reviewed the proposal.
        await f.owner.query(
          'UPDATE app.drivers SET available_from=NULL,available_until=NULL WHERE id=$1',
          [f.candidate.id],
        );
        const confirm = modal.getByRole('button', { name: 'Confirm reassignment', exact: true });
        await confirm.click();
        await modal
          .getByRole('alert')
          .getByText(/unconfirmed/)
          .waitFor();
        await modal.getByRole('button', { name: 'Review updated checks' }).click();
        await assignment
          .getByText(/Needs confirmation/)
          .first()
          .waitFor();
        assert.equal(await assign.isEnabled(), false);
        await f.owner.query(
          "UPDATE app.drivers SET available_from=$2::date,available_until=$2::date+interval '1 day' WHERE id=$1",
          [f.candidate.id, f.date],
        );
        await assignment.getByRole('button', { name: 'Refresh checks' }).click();
        await assignment.getByText('6 of 6 assignment checks met · 100%').waitFor();
        await assign.click();
        await confirm.click();
        if (width === 1440 && theme === 'dark') {
          await modal.getByRole('alert').waitFor();
          await confirm.click();
        }
        const receipt = assignment.getByRole('status');
        await receipt.getByText('Relief assigned', { exact: true }).waitFor();
        if (width === 1440 && theme === 'dark') {
          assert.deepEqual(
            attempts.map((a) => a.status),
            [409, 200, 200],
          );
          assert.equal(attempts.at(-1).key, attempts.at(-2).key);
        }
        assert.match(await receipt.innerText(), /Test captain → Review relief captain/);
        assert.ok(await originalMap.evaluate((el) => el.isConnected));
        assert.ok(await selectedMap.locator('canvas').isVisible());
        assert.equal(new URL(page.url()).searchParams.get('trip'), f.tripId);
        if (out)
          await page.screenshot({ path: resolve(out, 'assigned-' + width + '-' + theme + '.png') });
        await page.reload();
        await assignment.getByText(f.candidate.name, { exact: true }).waitFor();
        await assignment.getByText(f.southVan.plate, { exact: true }).waitFor();
        await selectedMap.locator('canvas').waitFor();
        const events = (
          await f.owner.query(
            "SELECT count(*)::int AS n FROM app.trip_events WHERE trip_id=$1 AND operation='assign'",
            [f.tripId],
          )
        ).rows[0].n;
        assert.equal(events, 1);
        report.push({
          width,
          height,
          theme,
          ...geometry,
          writeStatuses: attempts.map((a) => a.status),
          assignmentEvents: events,
          reopenedSameTrip: true,
        });
        if (out)
          writeFileSync(
            resolve(out, 'relief-measurements.json'),
            JSON.stringify(report, null, 2) + '\n',
          );
      } finally {
        await ctx.close();
      }
    }
});
