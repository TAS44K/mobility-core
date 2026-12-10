import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { deliveryFixture, digest, history, names } from './report-delivery-fixture.mjs';

const output = process.env.OPS_EVIDENCE_DIR;
const api = 'http://127.0.0.1:4186';
const save = async (filename, data) => {
  if (output)
    await writeFile(
      join(output, filename),
      typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n',
    );
};
const label = (node, name) => node.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const evidenceRows = ['initial', 'queued', 'partial', 'complete'];

async function measure(page, region, id) {
  const result = await region.evaluate((e) => {
    const bounds = (n) => {
      const r = n.getBoundingClientRect(),
        style = getComputedStyle(n);
      return {
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        fill: style.backgroundColor,
        ink: style.color,
        border: style.borderTopColor,
      };
    };
    return {
      bounds: bounds(e),
      documentOverflow: document.documentElement.scrollWidth - innerWidth,
      regionOverflow: e.scrollWidth - e.clientWidth,
      controls: [...e.querySelectorAll('button,summary,a')]
        .filter((b) => b.offsetHeight > 0)
        .map((b) => ({ name: b.getAttribute('aria-label') || b.textContent.trim(), ...bounds(b) })),
    };
  });
  assert.equal(result.documentOverflow, 0);
  assert.ok(result.regionOverflow <= 1, JSON.stringify(result));
  if (output) await page.screenshot({ path: join(output, id + '.png') });
  return result;
}

async function exerciseSearch(page, panel, width, kind) {
  const group = panel.locator('.rk-roster-search'),
    input = group.getByRole('searchbox'),
    orb = group.locator('img');
  const geometry = () =>
    group.evaluate((parent) => {
      const image = parent.querySelector('img'),
        input = parent.querySelector('input'),
        b = image.getBoundingClientRect(),
        i = input.getBoundingClientRect(),
        s = getComputedStyle(input);
      return {
        gap: i.left - b.right,
        orbWidth: b.width,
        orbHeight: b.height,
        centersY: Math.abs(b.top + b.height / 2 - (i.top + i.height / 2)),
        border: s.borderTopWidth,
        edge: s.borderTopColor,
        shadow: s.boxShadow,
        outline: s.outlineWidth,
        art: image.getAttribute('src')?.split('/').at(-1),
      };
    });
  const resting = await geometry();
  assert.equal(resting.gap, width < 1000 ? 8 : 11);
  assert.equal(resting.orbWidth, width < 1000 ? 44 : 42);
  assert.equal(resting.orbHeight, resting.orbWidth);
  assert.ok(resting.centersY <= 0.5);
  if (kind === 'history') await orb.click();
  else {
    await input.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
  }
  await page.waitForFunction(
    () =>
      getComputedStyle(document.activeElement.closest('.rk-roster-search') || document.body)
        .columnGap === '0px',
  );
  const focused = await geometry();
  assert.ok(Math.abs(focused.gap) < 0.51);
  assert.equal(focused.border, '1px');
  assert.equal(focused.shadow, 'none');
  assert.equal(focused.outline, '0px');
  await input.pressSequentially('Nonsuch', { delay: 0 });
  await panel.getByText('No matching schedules.', { exact: true }).waitFor();
  assert.equal(await input.inputValue(), 'Nonsuch');
  await input.fill('');
  await input.pressSequentially('Accra', { delay: 0 });
  await panel
    .locator('button.rk-record')
    .filter({ hasText: 'Accra service performance' })
    .waitFor();
  assert.equal(await input.inputValue(), 'Accra');
  await input.fill('');
  return { resting, focused };
}

test('OPS-REPORT-DELIVERY-05/06 selected recipient histories, whole-run guarded retry and immutable download', async (t) => {
  if (output) await mkdir(output, { recursive: true });
  const vite = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => vite.close());
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const build = digest(await readFile(new URL('../../dist/index.html', import.meta.url))),
    sessions = [];
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      if (process.env.OPS_ONLY && process.env.OPS_ONLY !== width + '-' + theme) continue;
      await t.test(width + ' ' + theme, async (t) => {
        const f = await deliveryFixture(t);
        const browser = await chromium.launch({
          executablePath: process.env.OPS_TEST_CHROME,
          args: ['--disable-webgl', '--single-process', '--disable-gpu', '--disable-dev-shm-usage'],
        });
        t.after(() => browser.close());
        const ctx = await browser.newContext({
          viewport: { width, height },
          colorScheme: theme,
          hasTouch: width < 1000,
        });
        await ctx.addInitScript(
          ({ theme, refresh }) => {
            if (location.protocol === 'about:') return;
            if (!sessionStorage.getItem('trotxi.ops.refresh'))
              sessionStorage.setItem('trotxi.ops.refresh', refresh);
            localStorage.setItem('trotxi-ops-appearance', theme);
          },
          { theme, refresh: f.refresh },
        );
        const page = await ctx.newPage();
        page.setDefaultTimeout(9000);
        const requests = [],
          batches = [],
          retryReceipts = [],
          records = {},
          snapshots = { initial: f.initial },
          historyByStage = { initial: await f.read(history) };
        let hideReceipt = false,
          holdNext = false,
          releaseProgress;
        await ctx.route(
          (u) => u.origin !== origin,
          async (route) => {
            const req = route.request(),
              u = new URL(req.url());
            if (u.origin !== api) return route.abort();
            const method = req.method(),
              path = u.pathname + u.search,
              headers = req.headers();
            if (u.pathname.startsWith('/v1/ops/reports')) {
              const actor = await f.auth.tokens.verify(headers.authorization || '');
              assert.equal(actor?.userId, f.ownerId);
            }
            const result = await f.app.inject({
              method,
              url: path,
              headers,
              ...(req.postData() ? { payload: req.postData() } : {}),
            });
            requests.push({ method, path, status: result.statusCode });
            if (u.pathname.endsWith('/retry-deliveries')) {
              batches.push({
                path,
                recipients: req.postDataJSON().recipients,
                key: headers['idempotency-key'],
                status: result.statusCode,
              });
              if (result.statusCode === 200)
                retryReceipts.push({
                  recipients: req.postDataJSON().recipients,
                  status: 200,
                  json: result.json(),
                });
              if (holdNext) {
                holdNext = false;
                await new Promise((resolve) => {
                  releaseProgress = resolve;
                });
              }
              if (hideReceipt) {
                hideReceipt = false;
                return route.fulfill({
                  status: 503,
                  json: {
                    error: {
                      code: 'unavailable',
                      message: 'Fixture withheld the retry receipt after commit.',
                    },
                  },
                });
              }
            }
            if (
              method === 'GET' &&
              path.startsWith('/v1/ops/reports') &&
              result.statusCode === 200 &&
              !records[path]
            )
              records[path] = result.json();
            return route.fulfill({
              status: result.statusCode,
              contentType: 'application/json',
              body: result.body,
            });
          },
        );
        const mark = width + '-' + theme;
        const q = page.getByRole('region', { name: 'Schedule queue', exact: true }),
          list = page.getByRole('region', { name: 'Delivery history', exact: true });
        const detail = page.getByRole('region', { name: 'Report run details', exact: true }),
          attempted = detail.getByRole('region', { name: 'Recipient delivery history' });
        const row = (who) =>
          attempted
            .locator('details')
            .filter({ has: page.locator('summary strong', { hasText: names[who] }) });
        const open = async (expected) => {
          await label(detail, 'Retry failed deliveries').click();
          const confirm = dialog(page, 'Retry unsuccessful deliveries?');
          await confirm.waitFor();
          assert.deepEqual(
            (
              await confirm
                .getByRole('list', { name: 'Selected recipients' })
                .getByRole('listitem')
                .allTextContents()
            ).sort(),
            expected.map((k) => names[k]).sort(),
          );
          return confirm;
        };
        const tap = (panel, name) => label(panel, name).click();
        const getDetail = () => detail.getByText(f.run, { exact: true }).waitFor();
        const checkSummary = async (who, status) => {
          await row(who).locator('summary').getByText(status, { exact: true }).waitFor();
        };
        const measurements = {};
        try {
          await page.goto(origin + '/reports');
          await page.getByRole('link', { name: 'Delivery history', exact: true }).click();
          await q.locator('.rk-record').first().waitFor();
          const historySearch = process.env.OPS_DELIVERY_ONLY
            ? null
            : await exerciseSearch(page, q, width, 'history');
          const selected = list.locator('a[href*="run=' + f.run + '"]');
          await tap(list, 'Delivery issues');
          await selected.click();
          await getDetail();
          const selectedURL = page.url();
          for (const [who, status] of Object.entries({
            accepted: 'Accepted by provider',
            first: 'Rejected by provider',
            second: 'Rejected by provider',
            blocked: 'Cancelled',
            uncertain: 'Retry pending',
            unavailable: 'Unavailable',
          }))
            await checkSummary(who, status);
          assert.equal(await detail.locator('tbody tr').count(), 6);
          await row('accepted').locator('summary').click();
          assert.ok((await row('accepted').innerText()).includes('Provider reference'));
          await row('uncertain').locator('summary').click();
          await row('uncertain')
            .getByText(/Handoff attempts · 1/)
            .waitFor();
          await row('blocked').locator('summary').click();
          await row('blocked')
            .getByText(/Authorization or the verified email address changed/)
            .waitFor();
          await row('unavailable').locator('summary').click();
          await row('unavailable')
            .getByText(/Delivery evidence is unavailable/)
            .waitFor();
          measurements.attempts = await measure(page, detail, mark + '-attempts');
          let c = await open(['first', 'second']);
          measurements.confirm = await measure(page, c, mark + '-confirm');
          const panel = measurements.confirm.bounds,
            buttons = Object.fromEntries(measurements.confirm.controls.map((b) => [b.name, b]));
          assert.equal(panel.height, 370);
          if (width >= 700) {
            assert.equal(panel.width, 680);
          } else {
            assert.ok(panel.x >= 12 && panel.x + panel.width <= width - 12);
          }
          assert.deepEqual(
            [buttons['Close retry dialog'].width, buttons['Close retry dialog'].height],
            width < 1000 ? [44, 44] : [32, 36],
          );
          assert.equal(panel.fill, theme === 'light' ? 'rgb(245, 235, 219)' : 'rgb(31, 26, 38)');
          assert.equal(
            buttons.Cancel.fill,
            theme === 'light' ? 'rgb(234, 229, 234)' : 'rgb(47, 37, 56)',
          );
          assert.equal(
            buttons['Retry deliveries'].fill,
            theme === 'light' ? 'rgb(107, 99, 110)' : 'rgb(108, 67, 135)',
          );
          for (const b of Object.values(buttons))
            assert.ok(
              b.x >= panel.x &&
                b.x + b.width <= panel.x + panel.width + 1 &&
                b.y >= panel.y &&
                b.y + b.height <= panel.y + panel.height + 1,
            );
          if (width === 1440) {
            assert.deepEqual([buttons.Cancel.width, buttons.Cancel.height], [186, 40]);
            assert.deepEqual(
              [buttons['Retry deliveries'].width, buttons['Retry deliveries'].height],
              [410, 40],
            );
          }
          await tap(c, 'Cancel');
          await c.waitFor({ state: 'hidden' });
          assert.equal(batches.length, 0);
          assert.deepEqual(await f.detail(), f.initial);
          c = await open(['first', 'second']);
          await f.setRole('first', 'commuter');
          await tap(c, 'Retry deliveries');
          const conflict = dialog(page, 'Review run again');
          await conflict.waitFor();
          measurements.changed = await measure(page, conflict, mark + '-changed');
          assert.equal(batches.at(-1).status, 409);
          assert.equal(f.captures.length, 4);
          assert.equal(
            (await f.detail()).recipients.reduce((n, p) => n + p.attempts.length, 0),
            5,
          );
          await tap(conflict, 'Close');
          await f.setRole('first', 'admin');
          await page.reload();
          await getDetail();
          c = await open(['first', 'second']);
          hideReceipt = true;
          holdNext = true;
          await tap(c, 'Retry deliveries');
          const progress = dialog(page, 'Submitting retry request');
          await progress.waitFor();
          measurements.progress = await measure(page, progress, mark + '-submitting');
          await new Promise((resolve, reject) => {
            let tries = 0;
            const tick = () => {
              if (releaseProgress) return resolve();
              if (++tries > 150) return reject(Error('Post did not reach captured HTTP transport'));
              setTimeout(tick, 20);
            };
            tick();
          });
          releaseProgress();
          releaseProgress = undefined;
          const lost = dialog(page, 'Retry confirmation unavailable');
          await lost.waitFor();
          snapshots.queued = await f.detail();
          historyByStage.queued = await f.read(history);
          assert.equal(snapshots.queued.deliverySummary.queuedCount, 2);
          assert.equal(f.captures.length, 4);
          measurements.lost = await measure(page, lost, mark + '-lost');
          await tap(lost, 'Check retry request');
          const receipt = dialog(page, 'Retry request recorded');
          await receipt.waitFor();
          assert.deepEqual(batches.at(-1), batches.at(-2));
          assert.deepEqual(await f.detail(), snapshots.queued);
          measurements.receipt = await measure(page, receipt, mark + '-receipt');
          await tap(receipt, 'Close');
          await checkSummary('first', 'Queued');
          await checkSummary('second', 'Queued');
          f.mode.first = 'accept';
          const drained = await f.mail.drain(10);
          assert.equal(drained.accepted, 1);
          assert.equal(drained.failed, 1);
          snapshots.partial = await f.detail();
          historyByStage.partial = await f.read(history);
          await page.reload();
          await getDetail();
          assert.equal(page.url(), selectedURL);
          await checkSummary('first', 'Accepted by provider');
          await checkSummary('second', 'Rejected by provider');
          c = await open(['second']);
          await tap(c, 'Retry deliveries');
          await receipt.waitFor();
          await tap(receipt, 'Close');
          snapshots.secondQueued = await f.detail();
          historyByStage.secondQueued = await f.read(history);
          f.mode.second = 'accept';
          assert.equal((await f.mail.drain(10)).accepted, 1);
          assert.equal((await f.mail.drain(10)).considered, 0);
          snapshots.complete = await f.detail();
          historyByStage.complete = await f.read(history);
          await page.reload();
          await getDetail();
          await checkSummary('second', 'Accepted by provider');
          await checkSummary('uncertain', 'Retry pending');
          assert.ok(await label(detail, 'Retry failed deliveries').isDisabled());
          await row('second').locator('summary').click();
          assert.deepEqual(await row('second').locator('li > strong').allTextContents(), [
            'Accepted by provider',
            'Rejected by provider',
            'Rejected by provider',
          ]);
          const downloads = page.waitForEvent('download');
          await tap(detail, 'Download CSV');
          const download = await downloads;
          const downloadHash = digest(await readFile(await download.path()));
          assert.equal(downloadHash, f.originalFile.sha256);
          assert.ok(download.suggestedFilename().endsWith(f.run + '.csv'));
          const finalRows = snapshots.complete.recipients;
          const expected = {
            accepted: 1,
            first: 2,
            second: 3,
            uncertain: 1,
            blocked: 0,
            unavailable: 0,
          };
          for (const [who, count] of Object.entries(expected))
            assert.equal(f.captures.filter((x) => x.who === who).length, count);
          assert.ok(f.captures.every((x) => x.sha256 === downloadHash));
          assert.equal(snapshots.complete.deliveredCount, null);
          assert.equal(snapshots.complete.deliverySummary.acceptedCount, 3);
          assert.equal(finalRows.find((x) => x.id === f.people.accepted).attempts.length, 1);
          assert.equal(
            (
              await f.owner.query(
                'SELECT count(*)::int AS n FROM app.ops_report_runs WHERE schedule_id=$1',
                [f.schedule.id],
              )
            ).rows[0].n,
            1,
          );
          measurements.final = await measure(page, detail, mark + '-retained');
          await detail.getByRole('link', { name: 'Back to history' }).click();
          await selected.waitFor();
          assert.equal(new URL(page.url()).searchParams.get('status'), 'issues');
          await list.getByRole('link', { name: 'Back to schedules' }).click();
          const scheduled = page.getByRole('region', { name: 'Scheduled reports', exact: true });
          await scheduled.locator('.rk-record').first().waitFor();
          const scheduleSearch = process.env.OPS_DELIVERY_ONLY
            ? null
            : await exerciseSearch(page, scheduled, width, 'scheduled');
          sessions.push({
            width,
            height,
            theme,
            build,
            run: f.run,
            schedule: f.schedule.id,
            originalCsvSha256: downloadHash,
            file: download.suggestedFilename(),
            measurements,
            historySearch,
            scheduleSearch,
            statuses: Object.fromEntries(
              evidenceRows.map((k) => [k, snapshots[k].deliverySummary]),
            ),
            originalRecipients: 6,
            confirmedInboxDeliveries: null,
            postedRecipients: batches.map(({ key, ...b }) => b),
            lostReceiptReplayedWithSameKey: true,
            actualTransport: f.captures,
            requestCount: requests.length,
            actualSignedReportReads: requests.filter(
              (r) => r.method === 'GET' && r.path.startsWith('/v1/ops/reports'),
            ).length,
          });
          await save('sessions.json', sessions);
          if (width === 1440 && theme === 'light')
            await save('capture-fixture.json', {
              scenario: 'OPS-REPORT-DELIVERY-05/06',
              owner: { id: f.ownerId, name: 'Review schedule owner' },
              names: f.people,
              pre: f.pre,
              initial: f.initial,
              queued: snapshots.queued,
              partial: snapshots.partial,
              secondQueued: snapshots.secondQueued,
              complete: snapshots.complete,
              retryReceipts,
              historyByStage,
              originalFile: f.originalFile,
              schedule: f.schedule,
              signedReads: records,
              transport: f.captures,
            });
        } catch (e) {
          releaseProgress?.();
          if (output) {
            await page.screenshot({ path: join(output, mark + '-failure.png') }).catch(() => {});
            await save(
              mark + '-failure.txt',
              page.url() +
                '\n' +
                (await page.locator('body').innerText()) +
                '\n' +
                JSON.stringify({ requests, batches: batches.map(({ key, ...b }) => b) }),
            );
          }
          throw e;
        }
      });
    }
});
