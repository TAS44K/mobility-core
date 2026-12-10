import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { supportFixture } from '../../../../services/api-next/tests/helpers/support-case-fixture.ts';

test('OPS-SUPPORT-QUEUE-01/02/03/04 empty, loading, unmatched and failed reads recover through the normal Support workspace', async (t) => {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const out = process.env.OPS_EVIDENCE_DIR,
    results = [];
  if (out) mkdirSync(out, { recursive: true });
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ]) {
    for (const theme of ['light', 'dark']) {
      await t.test(String(width) + ' px ' + theme, async (check) => {
        const browser = await chromium.launch({ executablePath: process.env.OPS_TEST_CHROME });
        check.after(() => browser.close());
        const capture = { width, height, theme, states: {} };
        const f = await supportFixture(check);
        const ctx = await browser.newContext({
          viewport: { width, height },
          colorScheme: theme,
          hasTouch: width < 1200,
        });
        let hold = Promise.withResolvers(),
          failed = '',
          writes = 0,
          caseReads = 0,
          incidentReads = 0;
        await ctx.addInitScript((theme) => {
          sessionStorage.setItem('trotxi.ops.refresh', 'isolated-review');
          localStorage.setItem('trotxi-ops-appearance', theme);
        }, theme);
        // Static assets load from the local Vite server. Keep every external origin out of this run.
        await ctx.route(
          (url) =>
            url.protocol.startsWith('http') &&
            url.origin !== origin &&
            url.origin !== 'http://127.0.0.1:4186',
          (route) => route.abort(),
        );
        await ctx.route('http://127.0.0.1:4186/**', async (route) => {
          const req = route.request(),
            u = new URL(req.url());
          if (u.pathname === '/v1/auth/refresh')
            return route.fulfill({
              json: {
                data: {
                  accessToken: 'owner',
                  refreshToken: 'isolated-review',
                  account: { id: f.people.owner, role: 'admin', displayName: 'Review case owner' },
                },
              },
            });
          if (u.pathname === '/v1/auth/passkeys')
            return route.fulfill({ json: { data: { registered: true, verified: true } } });
          if (req.method() !== 'GET') {
            assert.equal(req.method(), 'POST');
            assert.equal(u.pathname, '/v1/ops/support-cases');
            writes++;
          }
          if (req.method() === 'GET') {
            if (u.pathname === '/v1/ops/support-cases') {
              caseReads++;
              if (hold) await hold.promise;
            }
            if (u.pathname === '/v1/ops/incidents') incidentReads++;
            if (u.pathname === failed)
              return route.fulfill({
                status: 503,
                json: {
                  error: {
                    code: 'unavailable',
                    message: failed.endsWith('incidents')
                      ? 'Incident reports unavailable.'
                      : 'Case records unavailable.',
                  },
                },
              });
          }
          const r = await f.app.inject({
            method: req.method(),
            url: u.pathname + u.search,
            headers: req.headers(),
            ...(req.postData() ? { payload: req.postData() } : {}),
          });
          return route.fulfill({
            status: r.statusCode,
            contentType: 'application/json',
            body: r.body,
          });
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(10000);
        const main = page.locator('main.rk-directory-page'),
          search = main.getByRole('searchbox', { name: 'Find a case or person' });
        const card = (name) => main.getByRole('group', { name, exact: true }).locator('strong');
        const waitMetric = (value) =>
          page.waitForFunction(
            (value) =>
              document.querySelector('[role="group"][aria-label="Open cases"] strong')
                ?.textContent === value,
            value,
          );
        const inspect = async (kind, title) => {
          const panel = main.getByRole('region', { name: title, exact: true });
          await panel.getByRole('heading', { name: title, exact: true }).waitFor();
          const sizes = await panel.evaluate((el) => {
            const h = el.querySelector('h2'),
              footer = el.querySelector('footer'),
              rect = el.getBoundingClientRect();
            return {
              panelWidth: rect.width,
              panelHeight: rect.height,
              headingSize: parseFloat(getComputedStyle(h).fontSize),
              footerHeight: footer.getBoundingClientRect().height,
              controls: Array.from(footer.querySelectorAll('button')).map((b) => ({
                label: b.textContent,
                width: b.getBoundingClientRect().width,
                height: b.getBoundingClientRect().height,
                fill: getComputedStyle(b).backgroundColor,
                withinPanel:
                  b.getBoundingClientRect().left >= rect.left &&
                  b.getBoundingClientRect().right <= rect.right + 1,
              })),
              overflow: el.scrollWidth - el.clientWidth,
              pageOverflow:
                document.documentElement.scrollWidth - document.documentElement.clientWidth,
            };
          });
          assert.equal(sizes.overflow, 0);
          assert.equal(sizes.pageOverflow, 0);
          assert.ok(
            sizes.controls.every((b) => b.withinPanel && (width >= 1200 || b.height >= 44)),
            JSON.stringify(sizes.controls),
          );
          if (width === 1440 && kind === 'filtered') {
            assert.deepEqual(
              [sizes.panelWidth, sizes.panelHeight, sizes.headingSize],
              [904, 764, 24],
            );
            const primary = sizes.controls.find((button) => button.label === 'Clear search');
            assert.deepEqual([primary.width, primary.height], [240, 42]);
            assert.equal(
              primary.fill,
              theme === 'dark' ? 'rgb(108, 67, 135)' : 'rgb(107, 99, 110)',
            );
          }
          capture.states[kind] = sizes;
          if (out) {
            const name = kind + '-' + width + '-' + theme;
            await page.screenshot({ path: resolve(out, name + '.png') });
            if (width < 1200) await panel.screenshot({ path: resolve(out, name + '-panel.png') });
          }
          return panel;
        };
        function release() {
          hold?.resolve();
          hold = null;
        }
        try {
          await page.goto(origin + '/support');
          await inspect('loading', 'Loading support cases');
          assert.equal(await card('Open cases').innerText(), '—');
          release();
          const empty = await inspect('empty', 'No open cases');
          await waitMetric('0');
          await empty.getByRole('button', { name: 'New case', exact: true }).click();
          const modal = page.getByRole('dialog', { name: 'Create support case' });
          await modal.getByLabel('Person', { exact: true }).selectOption(f.people.rider);
          await modal.getByLabel('Subject', { exact: true }).fill(f.newCase.subject);
          await modal.getByLabel('Description', { exact: true }).fill(f.newCase.description);
          await modal.getByRole('button', { name: 'Create case', exact: true }).click();
          await page
            .getByRole('dialog', { name: 'Support case created' })
            .getByRole('button', { name: 'View case' })
            .click();
          await waitMetric('1');
          const row = main.getByRole('button', { name: new RegExp(f.newCase.subject) });
          await row.waitFor();
          await main.locator('.rk-roster-search img').click();
          assert.ok(await search.evaluate((el) => document.activeElement === el));
          await page.waitForFunction(() => {
            const label = document.querySelector('.rk-support-board .rk-roster-search');
            return label && parseFloat(getComputedStyle(label).columnGap) === 0;
          });
          capture.searchFocus = await search.evaluate((el) => {
            const input = getComputedStyle(el),
              icon = el.parentElement.querySelector('img');
            return {
              border: input.borderRightWidth,
              outline: input.outlineWidth,
              gap: getComputedStyle(el.parentElement).columnGap,
              artLoaded: icon.naturalWidth > 0,
            };
          });
          assert.deepEqual(capture.searchFocus, {
            border: '1px',
            outline: '0px',
            gap: '0px',
            artLoaded: true,
          });
          await search.fill('Missing pickup 581');
          let unmatched = await inspect('filtered', 'No matching cases');
          await unmatched.getByText(/Missing pickup 581/).waitFor();
          assert.equal(await card('Open cases').innerText(), '1');
          await unmatched.getByRole('button', { name: 'Clear search' }).click();
          await row.waitFor();
          assert.equal(await search.inputValue(), '');
          await search.fill('Missing pickup 581');
          unmatched = main.getByRole('region', { name: 'No matching cases', exact: true });
          await unmatched.getByRole('button', { name: 'Back to queue' }).click();
          await row.waitFor();
          assert.equal(await search.inputValue(), '');
          await main.getByRole('button', { name: 'Closed', exact: true }).click();
          await main.getByRole('button', { name: 'Reset filters', exact: true }).click();
          await row.waitFor();
          failed = '/v1/ops/support-cases';
          await page.reload();
          const error = await inspect('unavailable', 'Support cases are unavailable');
          await error.getByText('Case records unavailable.', { exact: true }).waitFor();
          assert.equal(await card('Open cases').innerText(), '—');
          assert.equal(await main.getByRole('heading', { name: 'No open cases' }).count(), 0);
          const beforeRetry = incidentReads;
          failed = '';
          hold = Promise.withResolvers();
          await error.getByRole('button', { name: 'Retry' }).click();
          await main.getByRole('heading', { name: 'Loading support cases' }).waitFor();
          release();
          await row.waitFor();
          await waitMetric('1');
          assert.equal(incidentReads, beforeRetry, 'Retry only the missing source');
          failed = '/v1/ops/incidents';
          await page.reload();
          await row.waitFor();
          await main.getByText('Incident reports unavailable.', { exact: true }).waitFor();
          assert.equal(await card('Open cases').innerText(), '—');
          assert.equal(await card('Escalated').innerText(), '0');
          const beforeCaseRetry = caseReads;
          failed = '';
          await main.getByRole('button', { name: 'Retry', exact: true }).click();
          await waitMetric('1');
          assert.equal(caseReads, beforeCaseRetry);
          assert.equal(writes, 1);
          const saved = await f.call('GET', '/v1/ops/support-cases');
          assert.equal(saved.statusCode, 200);
          assert.equal(saved.json().data.length, 1);
          assert.equal(saved.json().data[0].subject, f.newCase.subject);
          capture.checked = {
            initialOpen: 0,
            afterCreation: 1,
            unmatchedSearchResults: 0,
            openDuringUnmatchedSearch: 1,
            unavailableOpen: '—',
            confirmedEscalationsDuringPartialRead: 0,
            restoredOpen: 1,
            caseCreates: writes,
          };
          results.push(capture);
        } catch (error) {
          if (out) {
            writeFileSync(resolve(out, 'error.txt'), (await main.innerText()).slice(-4500));
            await page.screenshot({ path: resolve(out, 'error.png') });
          }
          throw error;
        } finally {
          release();
          await ctx.unrouteAll({ behavior: 'wait' });
          await ctx.close();
        }
      });
    }
  }
  assert.equal(results.length, 6);
  if (out)
    writeFileSync(resolve(out, 'measurements.json'), JSON.stringify(results, null, 2) + '\n');
});
