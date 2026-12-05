import { extraConflictPair } from '../../../../services/api-next/tests/helpers/dispatch-conflict-fixture.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { reliefAssignmentFixture } from '../../../../services/api-next/tests/helpers/relief-assignment-fixture.ts';

test('OPS-DISPATCH-CONFLICT-01/02/03 verified intervals, unknown timing and selected manual crew through Dispatch', async (t) => {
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
    for (const appearance of ['light', 'dark']) {
      const f = await reliefAssignmentFixture(t);
      const unknown = await extraConflictPair(f, 4, '07:30', null);
      await f.owner.query('UPDATE app.trips SET assigned_driver_id=$1 WHERE id=ANY($2::uuid[])', [
        f.driver.id,
        [f.tripId, f.otherTrip],
      ]);
      await f.owner.query(
        "UPDATE app.trips SET scheduled_at=(SELECT scheduled_at FROM app.trips WHERE id=$1)+interval '35 minutes' WHERE id=$2",
        [f.tripId, f.otherTrip],
      );
      const ctx = await browser.newContext({
        viewport: { width, height },
        hasTouch: width < 1000,
        colorScheme: appearance,
      });
      try {
        await ctx.addInitScript((theme) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'review');
          localStorage.setItem('trotxi-ops-appearance', theme);
        }, appearance);
        const approvedWrites = [];
        let failRead = false;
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
                  refreshToken: 'review',
                  account: { id: f.adminId, role: 'admin', displayName: 'Review dispatcher' },
                },
              },
            });
          if (url.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          if (req.method() !== 'GET') {
            assert.equal(req.method(), 'PUT');
            assert.equal(url.pathname, '/v1/ops/trips/' + f.tripId + '/assignment');
            assert.deepEqual(req.postDataJSON(), {
              driverId: f.candidate.id,
              vehicleId: f.northVan.id,
              confirmRelief: true,
            });
          }
          if (failRead && url.pathname === '/v1/ops/trips')
            return route.fulfill({
              status: 503,
              json: { error: { code: 'unavailable', message: 'Schedule records unavailable.' } },
            });
          const response = await f.app.inject({
            method: req.method(),
            url: url.pathname + url.search,
            headers: req.headers(),
            payload: req.postData() || undefined,
          });
          if (req.method() === 'PUT') approvedWrites.push(response.statusCode);
          return route.fulfill({
            status: response.statusCode,
            contentType: 'application/json',
            body: response.body,
          });
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(10000);
        const entry = origin + '/trips?date=' + f.date;
        const metric = page.getByRole('button', { name: 'Show schedule conflicts' }),
          queue = page.locator('#dispatch-queue');
        async function value(text) {
          await metric.locator('strong').getByText(text, { exact: true }).waitFor();
        }
        async function measure(element) {
          return element.evaluate((el) => {
            const box = el.getBoundingClientRect(),
              doc = document.documentElement;
            const round = (n) => Math.round(n * 10) / 10;
            return {
              width: round(box.width),
              height: round(box.height),
              pageOverflow: Math.max(0, doc.scrollWidth - innerWidth),
              horizontalOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
            };
          });
        }
        async function snap(name) {
          if (out)
            await page.screenshot({
              path: resolve(out, name + '-' + width + '-' + appearance + '.png'),
              animations: 'disabled',
            });
        }
        await page.goto(entry);
        await value('2');
        await metric.click();
        await queue.getByRole('heading', { name: 'Schedule conflicts', exact: true }).waitFor();
        await queue.getByText('Driver overlap', { exact: true }).nth(1).waitFor();
        assert.equal(await queue.getByText('Driver overlap', { exact: true }).count(), 2);
        const conflictGeometry = await measure(queue);
        await snap('conflicts');
        await queue.getByRole('button', { name: /Driver overlap.*Run 1\b/ }).click();
        await page.getByRole('button', { name: 'Reassign', exact: true }).click();
        const manual = page.getByRole('region', { name: 'Manual reassignment' }),
          choose = manual.getByRole('radio', { name: /Review relief captain/ });
        await choose.waitFor();
        assert.equal(new URL(page.url()).searchParams.get('manual'), f.tripId);
        const submit = manual.getByRole('button', { name: 'Assign selected crew' }),
          clear = manual.getByRole('button', { name: 'Clear selection' });
        assert.equal(await submit.isEnabled(), false);
        await choose.check();
        await manual.getByText('6 of 6 assignment checks met · 100%').waitFor();
        await clear.click();
        assert.equal(await choose.isChecked(), false);
        assert.equal(await submit.isEnabled(), false);
        await manual.getByRole('button', { name: 'Back to unassigned trips' }).click();
        await page.getByRole('heading', { name: 'Assignment queue', exact: true }).waitFor();
        await metric.click();
        await queue.getByRole('button', { name: /Driver overlap.*Run 1\b/ }).click();
        await page.getByRole('button', { name: 'Reassign', exact: true }).click();
        await page.reload();
        await choose.waitFor();
        assert.equal(new URL(page.url()).searchParams.get('manual'), f.tripId);
        await choose.check();
        await page.getByRole('heading', { name: 'Dispatch', exact: true }).waitFor();
        await manual.getByText('Assignment checks', { exact: true }).click();
        await manual.getByText('Driver schedule is clear', { exact: true }).waitFor();
        await manual.getByText('Assignment checks', { exact: true }).click();
        const manualGeometry = await measure(manual),
          optionGeometry = await measure(
            manual.locator('.rk-manual-option').filter({ hasText: f.candidate.name }),
          );
        const buttonStyle = await submit.evaluate((el) => ({
          fill: getComputedStyle(el).backgroundColor,
          height: el.getBoundingClientRect().height,
        }));
        assert.equal(
          buttonStyle.fill,
          appearance === 'light' ? 'rgb(107, 99, 110)' : 'rgb(87, 68, 109)',
        );
        if (width < 1100) assert.ok(buttonStyle.height >= 44);
        if (width === 1440) assert.equal(optionGeometry.height, 72.5);
        await snap('manual');
        await submit.click();
        const confirm = page.getByRole('dialog', { name: 'Confirm relief reassignment?' });
        await confirm.getByText(f.driver.name + ' → ' + f.candidate.name).waitFor();
        const dialogGeometry = await measure(confirm);
        await snap('confirm');
        await confirm.getByRole('button', { name: 'Confirm reassignment' }).click();
        await page.getByText('Relief assigned', { exact: true }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('trip'), f.tripId);
        await page.reload();
        await page
          .getByRole('region', { name: 'Current assignment' })
          .getByText(f.candidate.name, { exact: true })
          .waitFor();
        await page.getByRole('button', { name: 'Back to dispatch' }).first().click();
        await value('0');
        await queue.getByText('No overlapping assignments on this page.').waitFor();
        assert.deepEqual(approvedWrites, [200]);
        await f.owner.query('UPDATE app.trips SET assigned_driver_id=$1 WHERE id=$2', [
          f.driver.id,
          f.tripId,
        ]);
        await f.owner.query(
          "UPDATE app.trips SET scheduled_at=(SELECT scheduled_at FROM app.trips WHERE id=$1)+interval '60 minutes' WHERE id=$2",
          [f.tripId, f.otherTrip],
        );
        await page.reload();
        await value('0');
        await queue.getByText('No overlapping assignments on this page.').waitFor();
        await page.goto(origin + '/trips?date=' + unknown.day + '&queue=conflicts');
        await queue
          .getByText('Conflict status unavailable for 2 departures on this page.')
          .waitFor();
        await value('—');
        const unknownGeometry = await measure(queue);
        await snap('unknown');
        failRead = true;
        await page.reload();
        await queue
          .getByRole('alert')
          .filter({ hasText: 'Schedule records unavailable.' })
          .waitFor();
        await queue.getByText('Departure records are unavailable.').waitFor();
        await value('—');
        failRead = false;
        await queue.getByRole('button', { name: 'Retry', exact: true }).click();
        await queue
          .getByText('Conflict status unavailable for 2 departures on this page.')
          .waitFor();
        for (const shape of [
          conflictGeometry,
          manualGeometry,
          optionGeometry,
          dialogGeometry,
          unknownGeometry,
        ]) {
          assert.equal(shape.pageOverflow, 0);
          assert.equal(shape.horizontalOverflow, 0);
        }
        report.push({
          width,
          height,
          appearance,
          overlapMinutes: 25,
          affectedDepartures: 2,
          adjacentAffected: 0,
          unknownDepartures: 2,
          unknownKpi: '—',
          failedReadKpi: '—',
          clearedSelection: true,
          reloadedSelectedDeparture: true,
          successfulAssignments: approvedWrites.length,
          reloadedAssignedCrew: true,
          resolvedAffected: 0,
          conflictGeometry,
          manualGeometry,
          optionGeometry,
          buttonStyle,
          dialogGeometry,
          unknownGeometry,
        });
        console.log('Verified', width, appearance);
      } finally {
        await ctx.close();
      }
    }
  if (out)
    writeFileSync(
      resolve(out, 'interval-measurements.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
});
