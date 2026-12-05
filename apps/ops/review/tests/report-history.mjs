import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { enqueueDueReportRuns } from '../../../../services/api-next/src/transport/report-schedules.ts';
import { supportFixture } from '../../../../services/api-next/tests/helpers/support-case-fixture.ts';

const root = '/v1/ops/reports';
const history = root + '/runs';
const queue = root + '/schedules';
const out = process.env.OPS_EVIDENCE_DIR;
const api = 'http://127.0.0.1:4186';
async function save(file, record) {
  if (out) await writeFile(join(out, file), JSON.stringify(record, null, 2) + '\n');
}
async function seed(f) {
  const empty = await f.call('GET', history);
  assert.equal(empty.statusCode, 200, empty.body);
  assert.deepEqual(empty.json().data, []);
  async function make(who, name, recipientIds) {
    const x = await f.call('POST', queue, who, {
      name,
      report: 'network_performance',
      format: 'csv',
      frequency: 'weekly',
      localTime: '06:00',
      timezone: 'Africa/Accra',
      recipientIds,
    });
    assert.equal(x.statusCode, 201, x.body);
    return x.json().data;
  }
  const network = await make('owner', 'Morning network review', [f.people.lead, f.people.staff]);
  const emptySchedule = await make('owner', 'Evening route review', [f.people.lead]);
  const archive = await make('owner', 'Archive network review', [f.people.staff]);
  const foreign = await make('second', 'Other workspace schedule', [f.people.second]);
  async function due(id, time) {
    await f.owner.query('UPDATE app.ops_report_schedules SET next_run_at=$2 WHERE id=$1', [
      id,
      time,
    ]);
    const stats = await enqueueDueReportRuns(f.runtime, 1);
    assert.equal(stats.considered, 1);
    await f.owner.query(
      "UPDATE app.ops_report_schedules SET next_run_at='2090-01-01' WHERE id=$1",
      [id],
    );
  }
  for (let i = 1; i <= 10; i++)
    await due(archive.id, '2025-01-' + String(i).padStart(2, '0') + 'T06:00:00Z');
  await f.owner.query(
    `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,status)
    SELECT id,pattern_version_id,departure_id,DATE '2025-01-25',TIMESTAMPTZ '2025-01-25T06:30:00Z','scheduled'
    FROM app.service_schedules WHERE id=$1`,
    [f.input.legs[0].scheduleId],
  );
  await due(network.id, '2025-02-10T06:00:00Z');
  await f.owner.query("UPDATE app.users SET role='commuter',is_superadmin=false WHERE id=$1", [
    f.people.lead,
  ]);
  await due(emptySchedule.id, '2025-02-09T06:00:00Z');
  await due(foreign.id, '2025-02-11T06:00:00Z');
  const legacy = (
    await f.owner.query(
      "INSERT INTO app.ops_report_runs(schedule_id,due_at,status) VALUES($1,'2025-01-12','queued') RETURNING id",
      [archive.id],
    )
  ).rows[0].id;
  await f.owner.query('INSERT INTO app.ops_report_run_recipients(run_id,user_id) VALUES ($1,$2)', [
    legacy,
    f.people.staff,
  ]);
  // Deliberately distinct future occurrences make the earliest scheduled time observable.
  for (const [id, stamp] of [
    [network.id, '2027-01-04T06:00:00Z'],
    [emptySchedule.id, '2027-01-05T18:30:00Z'],
    [archive.id, '2027-01-06T08:15:00Z'],
  ])
    await f.owner.query('UPDATE app.ops_report_schedules SET next_run_at=$2 WHERE id=$1', [
      id,
      stamp,
    ]);
  const responses = [];
  async function read(url, expected = 200) {
    const response = await f.call('GET', url);
    assert.equal(response.statusCode, expected, response.body);
    const json = response.json();
    responses.push({ method: 'GET', url, status: expected, json });
    return json.data;
  }
  const schedules = await read(queue);
  const runs = await read(history);
  const selected = runs.find((r) => r.scheduleId === network.id),
    issue = runs.find((r) => r.scheduleId === emptySchedule.id);
  assert.equal(runs.length, 13);
  assert.ok(!runs.some((r) => r.scheduleId === foreign.id));
  for (const s of schedules) {
    await read(queue + '/' + s.id);
    await read(queue + '/' + s.id + '/runs');
  }
  for (const run of runs) {
    await read(history + '/' + run.id);
    await read(history + '/' + run.id + '/file', run.fileAvailable ? 200 : 404);
  }
  await read(root + '/schedule-recipients');
  const end = new Date();
  const start = new Date(end.getTime() - 29 * 86400000);
  await read(
    root +
      '/summary?fromDate=' +
      start.toISOString().slice(0, 10) +
      '&toDate=' +
      end.toISOString().slice(0, 10),
  );
  const selectedFile = responses.find((r) => r.url === history + '/' + selected.id + '/file').json
    .data;
  assert.match(selectedFile.csv, /0,0,1\r\n$/);
  return {
    selected,
    issue,
    archive,
    legacy,
    foreign,
    selectedFile,
    record: {
      scenario: 'OPS-REPORT-HISTORY-03',
      owner: { id: f.people.owner, name: 'Case owner' },
      schedules,
      runs,
      emptyHistory: { method: 'GET', url: history, status: 200, json: empty.json() },
      responses,
    },
  };
}

async function measure(page, panel, file) {
  const result = await panel.evaluate((e) => {
    const bounds = (node) => {
      const b = node.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    };
    return {
      panel: bounds(e),
      documentOverflow: document.documentElement.scrollWidth - innerWidth,
      panelOverflow: e.scrollWidth - e.clientWidth,
      metrics: [...e.querySelectorAll('.rk-history-metrics dd')].map((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        return { value: n.textContent, lines: range.getClientRects().length, ...bounds(n) };
      }),
      controls: [...e.querySelectorAll('button,select,a')]
        .filter((n) => n.offsetHeight)
        .map((n) => ({ label: n.getAttribute('aria-label') || n.textContent, ...bounds(n) })),
    };
  });
  for (const v of result.metrics.filter((v) => v.value === 'Unavailable'))
    assert.equal(v.lines, 1, 'Unavailable splits across lines at ' + file);
  assert.equal(result.documentOverflow, 0);
  assert.ok(result.panelOverflow <= 1, JSON.stringify(result));
  if (out) await page.screenshot({ path: join(out, file + '.png') });
  return result;
}

test('OPS-REPORT-HISTORY-03 selected history, filters, recorded file, eligibility, measured zero and missing outcomes', async (t) => {
  if (out) await mkdir(out, { recursive: true });
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const sessions = [];
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      await t.test(width + ' ' + theme, async (t) => {
        const f = await supportFixture(t);
        const { selected, issue, archive, legacy, foreign, selectedFile, record } = await seed(f);
        if (width === 1440 && theme === 'light') await save('preview-capture.json', record);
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
        await ctx.addInitScript((t) => {
          if (location.protocol === 'about:') return;
          sessionStorage.setItem('trotxi.ops.refresh', 'isolated');
          localStorage.setItem('trotxi-ops-appearance', t);
        }, theme);
        const page = await ctx.newPage();
        page.setDefaultTimeout(10000);
        const calls = [];
        let listFail = true,
          detailFail = true,
          account = 'owner',
          holdDetail = null;
        await ctx.route(
          (url) => url.origin !== origin,
          async (route) => {
            const req = route.request(),
              u = new URL(req.url());
            if (u.origin !== api) return route.abort();
            if (u.pathname === '/v1/auth/refresh')
              return route.fulfill({
                json: {
                  data: {
                    accessToken: account,
                    refreshToken: 'isolated',
                    account: {
                      id: f.people[account],
                      displayName: account === 'owner' ? 'Case owner' : 'Case colleague',
                      role: 'admin',
                      isSuperadmin: false,
                    },
                  },
                },
              });
            if (u.pathname === '/v1/auth/passkeys')
              return route.fulfill({ json: { data: { registered: true, verified: true } } });
            assert.equal(req.method(), 'GET');
            if (
              (u.pathname === history && listFail) ||
              (u.pathname === history + '/' + selected.id && detailFail)
            ) {
              if (u.pathname === history) listFail = false;
              else detailFail = false;
              calls.push({ path: u.pathname, status: 503 });
              return route.fulfill({
                status: 503,
                json: {
                  error: { code: 'unavailable', message: 'Report read temporarily unavailable' },
                },
              });
            }
            if (u.pathname === history + '/' + selected.id && holdDetail) await holdDetail;
            const response = await f.app.inject({
              method: 'GET',
              url: u.pathname + u.search,
              headers: req.headers(),
            });
            calls.push({ path: u.pathname, status: response.statusCode });
            return route.fulfill({
              status: response.statusCode,
              contentType: 'application/json',
              body: response.body,
            });
          },
        );
        const btn = (name, node = page) => node.getByRole('button', { name, exact: true });
        const list = page.getByRole('region', { name: 'Delivery history', exact: true }),
          detail = page.getByRole('region', { name: 'Report run details' });
        const row = (id) => list.locator('a[href*="run=' + id + '"]');
        const mark = width + '-' + theme;
        try {
          await page.goto(origin + '/reports');
          await page.getByRole('link', { name: 'Delivery history', exact: true }).click();
          await list.getByRole('alert').waitFor();
          assert.equal(await list.locator('.rk-history-metrics').count(), 0);
          await btn('Retry', list).click();
          await row(selected.id).waitFor();
          assert.equal(await list.locator('tbody tr').count(), 10);
          assert.equal(await page.getByText(foreign.name, { exact: true }).count(), 0);
          await list.getByText('At least 1', { exact: true }).waitFor();
          const strip = page.locator('.rk-directory-metrics');
          assert.deepEqual(await strip.locator('strong').allTextContents(), [
            '3',
            '06:00',
            '2',
            '≥ 1',
          ]);
          const artMeasurements = await strip.locator('.rk-metric').evaluateAll((cards) =>
            cards.map((card) => {
              const rect = (el) => {
                const r = el.getBoundingClientRect();
                return { x: r.x, y: r.y, w: r.width, h: r.height };
              };
              const img = card.querySelector('img');
              return {
                name: card.getAttribute('aria-label'),
                value: card.querySelector('strong').textContent,
                card: rect(card),
                art: rect(img),
                artLoaded: img.complete && img.naturalWidth > 0,
              };
            }),
          );
          assert.ok(artMeasurements.every((a) => a.artLoaded && a.art.w > 0 && a.art.w < a.card.w));
          const queuePanel = page.getByRole('region', { name: 'Schedule queue', exact: true });
          const queueRows = queuePanel.locator('.rk-directory-list button');
          await queuePanel.getByLabel('Schedule order').selectOption('next');
          await queueRows.first().getByText('Morning network review', { exact: true }).waitFor();
          assert.deepEqual(await queueRows.locator('b').allTextContents(), [
            'Morning network review',
            'Evening route review',
            'Archive network review',
          ]);
          await queuePanel.getByLabel('Schedule order').selectOption('name');
          await queueRows.first().getByText('Archive network review', { exact: true }).waitFor();
          assert.deepEqual(await queueRows.locator('b').allTextContents(), [
            'Archive network review',
            'Evening route review',
            'Morning network review',
          ]);
          await btn('Issues', queuePanel).click();
          await queuePanel.getByText('Schedules with recorded eligibility blocks.').waitFor();
          assert.equal(await queueRows.count(), 1);
          await queuePanel.getByLabel('Find a schedule').fill('morning');
          await queuePanel.getByText('No matching schedules.').waitFor();
          await btn('All', queuePanel).click();
          await queueRows.getByText('Morning network review').waitFor();
          await queuePanel.getByLabel('Find a schedule').fill('');
          await queuePanel.getByLabel('Schedule order').selectOption('');
          await page.evaluate(() => {
            window.scrollTo(0, 0);
            document.querySelectorAll('*').forEach((e) => {
              if (e.scrollTop > 0) e.scrollTop = 0;
            });
          });
          const listMeasure = await measure(page, list, mark + '-history');
          await btn('Earlier deliveries', list).click();
          await list.locator('tbody tr').nth(12).waitFor();
          assert.equal(await list.locator('tbody tr').count(), 13);
          const archiveRuns = record.runs.filter(
            (r) => r.scheduleId === archive.id && r.fileAvailable,
          );
          const sameScheduleFiles = [];
          for (const occurrence of [archiveRuns[0], archiveRuns.at(-1)]) {
            await row(occurrence.id).click();
            await detail.getByText(occurrence.id, { exact: true }).waitFor();
            await detail
              .getByText(occurrence.filePeriod.fromDate + ' to ' + occurrence.filePeriod.toDate, {
                exact: true,
              })
              .waitFor();
            const promise = page.waitForEvent('download');
            await btn('Download CSV', detail).click();
            const file = await promise,
              bytes = await readFile(await file.path());
            const expected = record.responses.find(
              (x) => x.url === history + '/' + occurrence.id + '/file',
            ).json.data;
            assert.equal(createHash('sha256').update(bytes).digest('hex'), expected.sha256);
            assert.equal(bytes.toString('utf8'), expected.csv);
            assert.ok(file.suggestedFilename().endsWith(occurrence.id + '.csv'));
            sameScheduleFiles.push({
              id: occurrence.id,
              scheduleId: archive.id,
              period: occurrence.filePeriod,
              filename: file.suggestedFilename(),
              sha256: expected.sha256,
            });
            await detail.getByRole('link', { name: 'Back to history' }).click();
            await row(legacy).waitFor();
          }
          assert.notEqual(sameScheduleFiles[0].sha256, sameScheduleFiles[1].sha256);
          await row(legacy).click();
          await detail.getByText('Report file unavailable', { exact: true }).waitFor();
          assert.equal(await btn('Download CSV', detail).count(), 0);
          await detail.getByRole('link', { name: 'Back to history' }).click();
          await row(selected.id).waitFor();
          assert.equal(await list.locator('tbody tr').count(), 13);
          await btn('Delivery issues', list).click();
          await btn('View all deliveries', list).waitFor();
          await row(issue.id).waitFor();
          assert.equal(await list.locator('tbody tr').count(), 1);
          await row(issue.id).click();
          await detail.getByText('0 eligible recipients on the original run roster.').waitFor();
          assert.equal(await detail.locator('tbody tr').count(), 0);
          await detail.getByRole('link', { name: 'Back to history' }).click();
          await btn('View all deliveries', list).click();
          await list.getByLabel('Schedule', { exact: true }).selectOption(selected.scheduleId);
          await list.getByLabel('Status', { exact: true }).selectOption('queued');
          await btn('Period', list).click();
          const dialog = page.getByRole('dialog', { name: 'Delivery period' });
          await dialog.getByLabel('Start date').fill('2025-02-11');
          await dialog.getByLabel('End date').fill('2025-02-11');
          await btn('Apply period', dialog).click();
          await list.getByText('No matching runs.').waitFor();
          await btn('Period', list).click();
          await dialog.getByLabel('Start date').fill('2025-02-10');
          await dialog.getByLabel('End date').fill('2025-02-10');
          const dateMeasure = await measure(page, dialog, mark + '-period');
          await btn('Apply period', dialog).click();
          await dialog.waitFor({ state: 'hidden' });
          await row(selected.id).waitFor();
          const returnURL = page.url();
          await row(selected.id).click();
          await detail.getByRole('alert').waitFor();
          assert.equal(await detail.locator('tbody tr').count(), 0);
          await btn('Retry', detail).click();
          await detail.getByText(selected.id, { exact: true }).waitFor();
          assert.equal(await detail.locator('tbody tr').count(), 2);
          const named = (name) => detail.getByRole('row').filter({ hasText: name });
          for (const [name, eligibility] of [
            ['Case colleague', 'Eligible'],
            ['Review supervisor', 'Ineligible'],
          ]) {
            await named(name).getByText(eligibility, { exact: true }).waitFor();
            await named(name).getByText('Unavailable', { exact: true }).waitFor();
          }
          const detailMeasure = await measure(page, detail, mark + '-detail');
          // Return to an already viewed run after a failed revalidation. A slow retry
          // must never uncover the previous roster or file while access is unknown.
          detailFail = true;
          await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
          await detail.getByRole('alert').waitFor();
          assert.equal(await named('Review supervisor').count(), 0);
          let release;
          holdDetail = new Promise((resolve) => {
            release = resolve;
          });
          const waiting = page.waitForRequest(
            (r) => new URL(r.url()).pathname === history + '/' + selected.id,
          );
          await btn('Retry', detail).click();
          await waiting;
          assert.equal(await named('Review supervisor').count(), 0);
          assert.equal(await btn('Download CSV', detail).count(), 0);
          release();
          holdDetail = null;
          await named('Review supervisor').getByText('Ineligible', { exact: true }).waitFor();
          await page.reload();
          await detail.getByText(selected.id, { exact: true }).waitFor();
          const downloading = page.waitForEvent('download');
          await btn('Download CSV', detail).click();
          const file = await downloading,
            bytes = await readFile(await file.path());
          assert.equal(createHash('sha256').update(bytes).digest('hex'), selectedFile.sha256);
          assert.ok(file.suggestedFilename().endsWith(selected.id + '.csv'));
          await detail.getByRole('link', { name: 'Back to history' }).click();
          await row(selected.id).waitFor();
          assert.equal(page.url(), returnURL);
          assert.equal(await list.locator('tbody tr').count(), 1);
          await list.getByRole('link', { name: 'Back to schedules' }).click();
          await page.getByRole('button', { name: 'Download CSV', exact: true }).waitFor();
          account = 'staff';
          await page.goto(origin + '/reports');
          await page.getByRole('link', { name: 'Delivery history', exact: true }).click();
          await list.getByText('No report runs recorded.', { exact: true }).waitFor();
          assert.deepEqual(await list.locator('.rk-history-metrics dd').allTextContents(), [
            '0',
            '0',
            '0',
          ]);
          assert.equal(await list.locator('tbody tr').count(), 0);
          sessions.push({
            width,
            height,
            theme,
            selectedId: selected.id,
            selectedSchedule: selected.scheduleId,
            issueId: issue.id,
            legacy,
            archiveId: archive.id,
            emptySignedHistoryMetricValues: [0, 0, 0],
            failedRevalidationAndPendingRetryHidPriorRosterAndDownload: true,
            originalRecipients: 2,
            retainedEligibility: ['eligible', 'ineligible'],
            zeroRecipientRun: 0,
            confirmedDeliveries: null,
            fileSha256: selectedFile.sha256,
            reloadedFile: file.suggestedFilename(),
            topMetrics: artMeasurements,
            queueControls: ['next', 'name', 'issues', 'unmatched', 'search'],
            sameScheduleFiles,
            listMeasure,
            dateMeasure,
            detailMeasure,
            controlReads: calls.filter((c) => c.path.startsWith(history)),
            filters: new URL(returnURL).search,
            rowsBeforeEarlier: 10,
            rowsAfterEarlier: 13,
          });
          await save('sessions.json', sessions);
        } catch (e) {
          if (out) {
            await page.screenshot({ path: join(out, mark + '-failure.png') }).catch(() => {});
            await writeFile(
              join(out, mark + '-failure.txt'),
              page.url() +
                '\n' +
                (await page.locator('body').innerText()) +
                '\n' +
                JSON.stringify(calls),
            );
          }
          throw e;
        }
      });
    }
});
