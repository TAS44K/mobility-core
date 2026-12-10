import { enqueueDueReportRuns } from '../../../../services/api-next/src/transport/report-schedules.ts';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { supportFixture } from '../../../../services/api-next/tests/helpers/support-case-fixture.ts';

const list = '/v1/ops/reports/schedules';
const api = 'http://127.0.0.1:4186';
const button = (node, name) => node.getByRole('button', { name, exact: true });
const out = process.env.OPS_EVIDENCE_DIR;

test('OPS-REPORT-FILE-03 download the selected scheduled CSV and recover an unavailable read', async (t) => {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const all = [];
  if (out) mkdirSync(out, { recursive: true });
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      await t.test(width + ' px ' + theme, async (t) => {
        const f = await supportFixture(t);
        const name = 'Review frequency ' + width + ' ' + theme;
        const browser = await chromium.launch({
          executablePath: process.env.OPS_TEST_CHROME,
          args: [
            '--single-process',
            '--disable-webgl',
            '--disable-gpu',
            '--disable-dev-shm-usage',
            '--js-flags=--max-old-space-size=144',
          ],
        });
        t.after(() => browser.close());
        const ctx = await browser.newContext({
          viewport: { width, height },
          colorScheme: theme,
          hasTouch: width < 1200,
        });
        await ctx.addInitScript((theme) => {
          if (location.protocol === 'about:') return;
          sessionStorage.setItem('trotxi.ops.refresh', 'isolated');
          localStorage.setItem('trotxi-ops-appearance', theme);
        }, theme);
        const create = await f.call('POST', list, 'owner', {
          name,
          report: 'network_performance',
          format: 'csv',
          frequency: 'weekly',
          localTime: '06:00',
          timezone: 'Africa/Accra',
          recipientIds: [f.people.lead],
        });
        assert.equal(create.statusCode, 201, create.body);
        const sid = create.json().data.id;
        await f.owner.query(
          "UPDATE app.ops_report_schedules SET next_run_at='2025-02-01T06:00Z' WHERE id=$1",
          [sid],
        );
        await f.owner.query(
          `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,status)
        SELECT id,pattern_version_id,departure_id,DATE '2025-01-15',TIMESTAMPTZ '2025-01-15T06:30Z','scheduled' FROM app.service_schedules WHERE id=$1`,
          [f.input.legs[0].scheduleId],
        );
        await enqueueDueReportRuns(f.runtime, 1);
        const run = (await f.call('GET', list + '/' + sid + '/runs')).json().data[0];
        const path = '/v1/ops/reports/runs/' + run.id + '/file';
        const expected = (await f.call('GET', path)).json().data;
        assert.match(expected.csv, /0,0,1\r\n$/);
        if (out && width === 1440 && theme === 'light') {
          const read = async (path) => (await f.call('GET', path)).json();
          writeFileSync(
            join(out, 'file-record.json'),
            JSON.stringify(
              {
                file: { data: expected },
                register: await read(list),
                detail: await read(list + '/' + sid),
                afterDue: await read(list + '/' + sid),
                recipients: await read('/v1/ops/reports/schedule-recipients'),
                queuedRuns: await read(list + '/' + sid + '/runs'),
              },
              null,
              2,
            ),
          );
        }
        let offline = true;
        await ctx.route(
          (url) => url.origin !== origin,
          async (route) => {
            const request = route.request();
            const u = new URL(request.url());
            if (u.origin !== api) return route.abort();
            if (u.pathname === '/v1/auth/refresh')
              return route.fulfill({
                json: {
                  data: {
                    accessToken: 'owner',
                    refreshToken: 'isolated',
                    account: {
                      id: f.people.owner,
                      displayName: 'Case owner',
                      role: 'admin',
                      isSuperadmin: false,
                    },
                  },
                },
              });
            if (u.pathname === '/v1/auth/passkeys')
              return route.fulfill({ json: { data: { registered: true, verified: true } } });
            assert.equal(request.method(), 'GET');
            if (u.pathname === path && offline) {
              offline = false;
              return route.fulfill({
                status: 503,
                json: { error: { code: 'unavailable', message: 'File unavailable' } },
              });
            }
            const reply = await f.app.inject({
              method: 'GET',
              url: u.pathname + u.search,
              headers: request.headers(),
            });
            return route.fulfill({
              status: reply.statusCode,
              contentType: 'application/json',
              body: reply.body,
            });
          },
        );
        const page = await ctx.newPage();
        page.setDefaultTimeout(15000);
        await page.goto(origin + '/reports?view=schedules&schedule=' + sid);
        const download = page.getByRole('button', { name: 'Download CSV' });
        await download.click();
        await page.getByRole('alert').filter({ hasText: 'could not be downloaded' }).waitFor();
        await page.reload();
        const pending = page.waitForEvent('download');
        await download.click();
        const saved = await pending;
        assert.ok(saved.suggestedFilename().endsWith(run.id + '.csv'));
        assert.equal(await readFile(await saved.path(), 'utf8'), expected.csv);
        await page.getByText('Confirmed deliveries · Unavailable').waitFor();
        const measured = await download.evaluate((el) => ({
          width: el.offsetWidth,
          height: el.offsetHeight,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }));
        assert.equal(measured.overflow, 0);
        if (width <= 834) assert.ok(measured.height >= 44);
        await page.getByText('Service dates · 2025-01-02 to 2025-01-31').waitFor();
        all.push({
          width,
          height,
          theme,
          schedule: sid,
          run: run.id,
          sha256: expected.sha256,
          filename: saved.suggestedFilename(),
          measured,
        });
        if (out) {
          await page.screenshot({ path: join(out, width + '-' + theme + '.png') });
          writeFileSync(join(out, 'sessions.json'), JSON.stringify(all, null, 2));
        }
      });
    }
});
