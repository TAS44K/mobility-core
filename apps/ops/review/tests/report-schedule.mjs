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

async function measure(modal, name, width, theme) {
  const obs = await modal.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const body = node.querySelector('.support-dialog-body');
    const footer = node.querySelector('footer').getBoundingClientRect();
    return {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      surface: getComputedStyle(node).backgroundColor,
      dialogOverflow: node.scrollWidth - node.clientWidth,
      bodyOverflow: body.scrollWidth - body.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      footerOnscreen:
        footer.bottom <= innerHeight + 1 && footer.left >= 0 && footer.right <= innerWidth + 1,
      fields: [...body.querySelectorAll('section')].map((n) => ({
        height: n.getBoundingClientRect().height,
        width: n.getBoundingClientRect().width,
      })),
      buttons: [...node.querySelectorAll('footer button')].map((n) => ({
        label: n.textContent,
        height: n.getBoundingClientRect().height,
      })),
    };
  });
  assert.equal(obs.pageOverflow, 0);
  assert.equal(obs.bodyOverflow, 0);
  assert.equal(obs.dialogOverflow, 0);
  assert.ok(obs.footerOnscreen);
  if (width >= 1200) {
    assert.equal(obs.width, 680);
    assert.equal(
      obs.height,
      {
        create: 740,
        manageRecipients: 460,
        addRecipient: 436,
        frequency: 474,
        review: 588,
        receipt: 554,
        discard: 370,
        invalid: 370,
        failed: 370,
      }[name] ?? obs.height,
    );
  } else assert.ok(obs.buttons.every((b) => b.height >= 44));
  const desktopFields = { create: 4, frequency: 1, review: 3, addRecipient: 2 };
  if (width >= 1200 && desktopFields[name])
    assert.deepEqual(
      obs.fields.map((f) => [f.width, f.height]),
      Array(desktopFields[name]).fill([640, 104]),
    );
  if (out) await modal.screenshot({ path: join(out, width + '-' + theme + '-' + name + '.png') });
  const footer = modal.locator('footer');
  const first = button(footer, obs.buttons[0].label);
  const primary = button(footer, obs.buttons[1].label);
  await first.focus();
  await first.press('Tab');
  obs.keyboardPrimary = await primary.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return {
      name: el.textContent.trim(),
      focused: document.activeElement === el,
      focusVisible: el.matches(':focus-visible'),
      centerReceivesPointer: el.contains(
        document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
      ),
    };
  });
  assert.ok(
    obs.keyboardPrimary.focused &&
      obs.keyboardPrimary.focusVisible &&
      obs.keyboardPrimary.centerReceivesPointer,
  );
  return obs;
}

test('OPS-REPORT-SCHEDULE creates a real schedule, recovers the selected receipt and reloads the same detail', async (t) => {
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
        const writes = [];
        let firstListUnavailable = true,
          loseReceipt = true,
          selectedId;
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
            if (request.method() === 'GET' && u.pathname === list && firstListUnavailable) {
              return route.fulfill({
                status: 503,
                json: { error: { code: 'unavailable', message: 'Schedule register unavailable.' } },
              });
            }
            if (request.method() !== 'GET') {
              assert.equal(request.method(), 'POST');
              assert.equal(u.pathname, list);
            }
            const reply = await f.app.inject({
              method: request.method(),
              url: u.pathname + u.search,
              headers: request.headers(),
              ...(request.postData() ? { payload: request.postData() } : {}),
            });
            if (request.method() === 'POST') {
              writes.push({ status: reply.statusCode, key: request.headers()['idempotency-key'] });
              assert.ok([200, 201].includes(reply.statusCode), reply.body);
              selectedId = reply.json().data.id;
              if (loseReceipt) {
                loseReceipt = false;
                return route.abort('connectionreset');
              }
            }
            return route.fulfill({
              status: reply.statusCode,
              contentType: 'application/json',
              body: reply.body,
            });
          },
        );
        const page = await ctx.newPage();
        const dialogs = {};
        await page.goto(origin + '/reports');
        await page.getByRole('link', { name: 'Scheduled reports' }).click();
        await page
          .getByRole('alert')
          .filter({ hasText: 'Schedule register unavailable.' })
          .waitFor();
        firstListUnavailable = false;
        await button(page, 'Retry').click();
        await page.getByText('No schedules yet.', { exact: true }).waitFor();
        await button(page, 'Create schedule').click();
        let modal = page.getByRole('dialog');
        dialogs.create = await measure(modal, 'create', width, theme);
        await modal.getByLabel('Schedule name').fill(name);
        await button(modal, 'Cancel').click();
        await modal.getByRole('heading', { name: 'Discard schedule changes?' }).waitFor();
        dialogs.discard = await measure(modal, 'discard', width, theme);
        await button(modal, 'Keep editing').click();
        assert.equal(await modal.getByLabel('Schedule name').inputValue(), name);
        await button(modal, 'Review new schedule').click();
        await modal.getByText('Choose at least one authorised recipient.').waitFor();
        dialogs.invalid = await measure(modal, 'invalid', width, theme);
        await button(modal, 'Edit schedule').click();
        assert.equal(await modal.getByLabel('Schedule name').inputValue(), name);
        await button(modal, 'Choose frequency').click();
        dialogs.frequency = await measure(modal, 'frequency', width, theme);
        await modal.getByRole('radio', { name: /Daily/ }).check();
        await modal.getByText('Daily', { exact: true }).waitFor();
        await button(modal, 'Apply frequency').click();
        assert.equal(await modal.getByLabel('Delivery time').inputValue(), '08:30');
        await button(modal, 'Choose recipients').click();
        dialogs.manageRecipients = await measure(modal, 'manageRecipients', width, theme);
        await button(modal, 'Add recipient').click();
        await modal.getByRole('searchbox').fill('Nonexistent recipient');
        await modal.getByText('No matching recipients.').waitFor();
        await modal.getByRole('searchbox').fill('Review supervisor');
        await modal.getByRole('radio', { name: 'Review supervisor', exact: true }).check();
        await modal
          .getByText('Authorised for network performance reports', { exact: true })
          .waitFor();
        dialogs.addRecipient = await measure(modal, 'addRecipient', width, theme);
        await button(modal, 'Add recipient').click();
        await button(modal, 'Remove recipient').click();
        await button(modal, 'Cancel').click();
        await button(modal, 'Save recipients').click();
        await button(modal, 'Review new schedule').click();
        await modal.getByText('CSV', { exact: true }).waitFor();
        dialogs.review = await measure(modal, 'review', width, theme);
        await button(modal, 'Save schedule').click();
        await modal.getByRole('heading', { name: 'Schedule could not be saved' }).waitFor();
        dialogs.failed = await measure(modal, 'failed', width, theme);
        await button(modal, 'Try saving again').click();
        await modal.getByRole('heading', { name: 'Review schedule changes' }).waitFor();
        assert.equal(writes.length, 1);
        await button(modal, 'Save schedule').click();
        await modal.getByRole('heading', { name: 'Schedule created' }).waitFor();
        dialogs.receipt = await measure(modal, 'receipt', width, theme);
        assert.equal(writes.length, 2);
        assert.equal(writes[0].key, writes[1].key);
        await button(modal, 'View new schedule').click();
        await page.getByText('No runs recorded for this schedule.').waitFor();
        assert.equal(new URL(page.url()).searchParams.get('schedule'), selectedId);
        await page.reload();
        await page.getByText('Review supervisor', { exact: true }).waitFor();
        await page
          .getByRole('searchbox', { name: 'Find a schedule' })
          .fill('Specific excluded schedule');
        await page.getByText('No matching schedules.').waitFor();
        assert.equal(await page.getByText('No schedules yet.').count(), 0);
        const row = (
          await f.owner.query(
            'SELECT count(*)::int AS count FROM app.ops_report_schedules WHERE name=$1',
            [name],
          )
        ).rows[0];
        assert.equal(row.count, 1);
        const details = await f.call('GET', list + '/' + selectedId);
        assert.equal(details.statusCode, 200);
        assert.deepEqual(
          details.json().data.recipients.map((x) => x.id),
          [f.people.lead],
        );
        assert.ok(Date.parse(details.json().data.nextRunAt) > Date.now());
        const measured = {
          width,
          height,
          theme,
          dialogs,
          persistedSchedules: row.count,
          saveAttempts: writes.length,
          selectedSchedule: selectedId,
          retainedRecipientCount: 1,
          confirmedRunCount: 0,
          unavailableReadObserved: true,
          retryUsedSameKey: true,
          dueAt: details.json().data.nextRunAt,
          externalDeliveries: 0,
        };
        all.push(measured);
        if (out) writeFileSync(join(out, 'sessions.json'), JSON.stringify(all, null, 2) + '\n');
      });
    }
});
