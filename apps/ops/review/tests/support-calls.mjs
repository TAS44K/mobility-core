import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { phoneIdentity } from '../../../../services/api-next/src/auth/phone-otp.ts';
import { supportFixture } from '../../../../services/api-next/tests/helpers/support-case-fixture.ts';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const apiOrigin = 'http://127.0.0.1:4186';
const fixturePhone = (suffix) => ['+233', '20', '00000', suffix].join('');
async function seed(f) {
  const start = async (personId, subject) => {
    const created = await f.call('POST', '/v1/ops/support-cases', 'owner', {
      ...f.newCase,
      personId,
      subject,
    });
    assert.equal(created.statusCode, 201, created.body);
    const row = created.json().data;
    const claim = await f.call(
      'POST',
      '/v1/ops/support-cases/' + row.id + '/claim',
      'owner',
      undefined,
      row.editToken,
    );
    assert.equal(claim.statusCode, 200);
    return row;
  };
  const driver = (
    await f.owner.query(
      "INSERT INTO app.users(role,display_name) VALUES ('driver','Fixture captain') RETURNING id",
    )
  ).rows[0].id;
  await f.owner.query('INSERT INTO app.drivers(user_id,name,phone) VALUES($1,$2,$3)', [
    driver,
    'Fixture captain',
    fixturePhone('73'),
  ]);
  const riderCase = await start(f.people.rider, 'Rider pickup callback review');
  const driverCase = await start(driver, 'Driver follow-up on a later service');
  return { riderCase, driverCase };
}

async function measure(modal, path) {
  const data = await modal.evaluate((el) => {
    const r = el.getBoundingClientRect(),
      body = el.querySelector('.support-dialog-body');
    const controls = [...el.querySelectorAll('footer button,footer a')].map((b) => {
      const q = b.getBoundingClientRect();
      return {
        name: b.textContent,
        width: q.width,
        height: q.height,
        visible: q.left >= r.left - 1 && q.right <= r.right + 1 && q.bottom <= innerHeight + 1,
      };
    });
    return {
      width: r.width,
      height: r.height,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialogOverflow: el.scrollWidth - el.clientWidth,
      bodyOverflow: body.scrollWidth - body.clientWidth,
      controls,
    };
  });
  assert.equal(data.pageOverflow, 0);
  assert.equal(data.dialogOverflow, 0);
  assert.equal(data.bodyOverflow, 0);
  assert.ok(data.controls.every((b) => b.visible));
  if (path) await modal.page().screenshot({ path, type: 'jpeg', quality: 76 });
  return data;
}

test('OPS-SUPPORT-CALL regular app links the right participant, reports an observed outcome, and reopens case-specific history', async (suite) => {
  const out = process.env.OPS_EVIDENCE_DIR,
    matrix = [];
  if (out) mkdirSync(out, { recursive: true });
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  suite.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      await suite.test(width + ' px ' + theme, async (t) => {
        const key = randomBytes(32),
          f = await supportFixture(t, key),
          { riderCase, driverCase } = await seed(f);
        const base = '/v1/ops/support-cases/',
          calls = base + riderCase.id + '/calls',
          contacts = base + riderCase.id + '/call-contacts';
        const metrics = {
          width,
          height,
          theme,
          dialogs: {},
          states: [],
          blockedDialRequests: 0,
          recordedBy: 'staff_report',
        };
        const failures = new Set(),
          writes = [];
        let heldHistory;
        let loseReceipt = false,
          browser,
          page;
        t.after(async () => {
          if (browser) await browser.close();
        });
        async function visit(account, row, tab) {
          if (browser) await browser.close();
          browser = await chromium.launch({ executablePath: process.env.OPS_TEST_CHROME });
          const ctx = await browser.newContext({
            viewport: { width, height },
            colorScheme: theme,
            hasTouch: width < 1200,
          });
          await ctx.addInitScript((theme) => {
            if (location.protocol === 'about:') return;
            sessionStorage.setItem('trotxi.ops.refresh', 'isolated-review');
            localStorage.setItem('trotxi-ops-appearance', theme);
            window.interceptedCaseDialTargets = [];
            // Verify the browser's native handoff without invoking a dialer or placing a call.
            document.addEventListener(
              'click',
              (event) => {
                const anchor = event.target.closest?.('a[href^="tel:"]');
                if (anchor) {
                  event.preventDefault();
                  window.interceptedCaseDialTargets.push(anchor.getAttribute('href'));
                }
              },
              true,
            );
          }, theme);
          await ctx.route('**/*', async (route) => {
            const req = route.request(),
              u = new URL(req.url());
            if (u.origin === origin) return route.continue();
            if (u.origin !== apiOrigin) return route.abort();
            if (u.pathname === '/v1/auth/refresh')
              return route.fulfill({
                json: {
                  data: {
                    accessToken: account,
                    refreshToken: 'isolated-review',
                    account: {
                      id: f.people[account],
                      role: 'admin',
                      displayName: account === 'owner' ? 'Case owner' : 'Case colleague',
                    },
                  },
                },
              });
            if (u.pathname === '/v1/auth/passkeys')
              return route.fulfill({ json: { data: { registered: true, verified: true } } });
            if (req.method() === 'GET' && failures.has(u.pathname))
              return route.fulfill({
                status: 503,
                json: {
                  error: {
                    code: 'unavailable',
                    message: 'This case read is temporarily unavailable.',
                  },
                },
              });
            if (req.method() !== 'GET') {
              assert.equal(req.method(), 'POST');
              assert.ok([calls, base + driverCase.id + '/calls'].includes(u.pathname));
            }
            if (req.method() === 'GET' && u.pathname === calls && heldHistory) {
              const gate = heldHistory;
              gate.seen.resolve();
              await gate.release.promise;
            }
            const reply = await f.app.inject({
              method: req.method(),
              url: u.pathname + u.search,
              headers: req.headers(),
              ...(req.postData() ? { payload: req.postData() } : {}),
            });
            if (req.method() === 'POST') {
              writes.push({
                who: account,
                path: u.pathname,
                status: reply.statusCode,
                key: req.headers()['idempotency-key'],
                body: req.postData(),
              });
              if (loseReceipt && reply.statusCode === 200) {
                loseReceipt = false;
                return route.abort('connectionreset');
              }
            }
            return route.fulfill({
              status: reply.statusCode,
              contentType: 'application/json',
              body: reply.body,
            });
          });
          page = await ctx.newPage();
          page.setDefaultTimeout(10000);
          await page.goto(origin + '/support?case=' + row.id + '&caseTab=' + tab);
          const m = page.locator('main.rk-directory-page');
          await button(m, tab).waitFor();
          await button(m, 'Call log').waitFor();
          return m;
        }
        const cap = async (name, modal) => {
          metrics.dialogs[name] = await measure(
            modal,
            out && resolve(out, name + '-' + width + '-' + theme + '.jpg'),
          );
          if (width < 1200)
            assert.ok(
              metrics.dialogs[name].controls.every((b) => b.height >= 44),
              'Touch actions are at least 44 px',
            );
        };
        const readCalls = async (row) => {
          const r = await f.call('GET', base + row.id + '/calls');
          assert.equal(r.statusCode, 200, r.body);
          return r.json().data;
        };
        async function selectDial(picker, kind, number) {
          const anchor = picker.getByRole('link', { name: 'Call ' + kind, exact: true });
          assert.equal(await anchor.getAttribute('href'), 'tel:' + number);
          const before = writes.length;
          await anchor.click();
          const opened = dialog(page, 'Record call outcome');
          await opened.waitFor();
          assert.equal(
            await page.evaluate(() => window.interceptedCaseDialTargets.at(-1)),
            'tel:' + number,
          );
          metrics.blockedDialRequests++;
          assert.equal(writes.length, before, 'Opening the dial target never records an outcome');
          return opened;
        }
        try {
          let main = await visit('owner', riderCase, 'Conversation');
          failures.add(calls);
          await button(main, 'Call log').click();
          let log = dialog(page, 'Case call log');
          await log.getByText('Call history is unavailable.').waitFor();
          assert.equal(await log.getByText('0 recorded calls for this case.').count(), 0);
          await cap('history-unavailable', log);
          failures.delete(calls);
          await button(log, 'Retry').click();
          await log.getByText('0 recorded calls for this case.').waitFor();
          await cap('history-empty', log);
          failures.add(contacts);
          await button(log, 'Call participant').click();
          let picker = dialog(page, 'Choose a participant');
          await picker.getByText('Participant contact details are unavailable.').waitFor();
          assert.equal(await picker.getByRole('link').count(), 0);
          failures.delete(contacts);
          await button(picker, 'Retry').click();
          await picker.getByText('Phone number unavailable.').waitFor();
          await picker.getByText('No case-linked driver.').waitFor();
          await picker.getByText('No case-linked liaison.').waitFor();
          assert.ok(await button(picker, 'Call rider').isDisabled());
          await cap('contacts-unavailable', picker);
          await button(picker, 'Back to call log').click();
          await f.owner.query('UPDATE app.users SET phone=$2 WHERE id=$1', [
            f.people.rider,
            fixturePhone('72'),
          ]);
          await f.owner.query(
            "INSERT INTO app.commuter_phone_verifications(user_id,phone_hash,last_four,method,verified_at) VALUES($1,$2,$3,'phone_sign_in',clock_timestamp())",
            [
              f.people.rider,
              phoneIdentity(fixturePhone('72'), key).phoneHash,
              fixturePhone('72').slice(-4),
            ],
          );
          await button(log, 'Call participant').click();
          picker = dialog(page, 'Choose a participant');
          await picker.getByRole('link', { name: 'Call rider' }).waitFor();
          await cap('participant-picker', picker);
          let report = await selectDial(picker, 'rider', fixturePhone('72'));
          if (width === 1440 && theme === 'light') await page.waitForTimeout(3250); // Beyond the prototype's simulated ringing timer.
          assert.equal((await readCalls(riderCase)).length, 0);
          await cap('report', report);
          await button(report, 'Back to call log').click();
          await log.getByText('0 recorded calls for this case.').waitFor();
          metrics.states.push(
            'failed read',
            'confirmed zero',
            'unverified contact',
            'native dial target intercepted',
            'no inferred outcome',
          );
          for (const [i, kind] of [
            'ended',
            'ended',
            'no_answer',
            'failed',
            'cancelled',
          ].entries()) {
            if (i === 2) {
              main = await visit('owner', riderCase, 'Conversation');
              await button(main, 'Call log').click();
              log = dialog(page, 'Case call log');
            }
            await button(log, 'Call participant').click();
            picker = dialog(page, 'Choose a participant');
            await button(picker, 'Record outcome for rider').click();
            report = dialog(page, 'Record call outcome');
            await report.getByRole('combobox', { name: /Outcome/ }).selectOption(kind);
            if (i === 1) {
              await report.getByRole('spinbutton', { name: 'Call duration in seconds' }).fill('-1');
              assert.ok(await button(report, 'Save outcome').isDisabled());
              await report.getByRole('spinbutton', { name: 'Call duration in seconds' }).fill('0');
              await report.getByLabel('Call time (Accra)').fill('2026-01-10T08:30');
            }
            if (i === 0 && theme === 'dark') loseReceipt = true;
            await button(report, 'Save outcome').click();
            if (i === 0 && theme === 'dark') {
              await report.getByRole('alert').waitFor();
              await button(report, 'Retry save').click();
              await log.waitFor();
              assert.equal(writes[0].key, writes[1].key);
              assert.equal(writes[0].body, writes[1].body);
              metrics.lostReceiptRecovered = true;
            }
            const list = log.getByRole('list', { name: 'Recorded calls' });
            await list.locator('li').nth(i).waitFor();
            assert.equal(await list.locator('li').count(), i + 1);
            const records = await readCalls(riderCase);
            assert.equal(records.length, i + 1);
            assert.equal(records[0].source, 'staff_report');
            assert.equal(records[0].recordedById, f.people.owner);
            assert.equal(records[0].outcome, kind);
            assert.equal(records[0].durationSeconds, i === 1 ? 0 : null);
            if (i === 0) {
              await list.getByText('Duration · Not recorded').waitFor();
              await list.getByText('Call time · Not recorded').waitFor();
            }
            if (i === 1) {
              await list.getByText('Duration · 0 seconds').waitFor();
              assert.equal(records[0].occurredAt, '2026-01-10T08:30:00.000Z');
            }
          }
          await cap('history-populated', log);
          main = await visit('owner', riderCase, 'Conversation');
          await page.reload();
          await button(main, 'Call log').click();
          log = dialog(page, 'Case call log');
          await log.getByText('5 recorded calls').waitFor();
          // Returning to a visible tab refreshes the current case. An exact last successful
          // history remains on screen while the replacement GET is in flight.
          const gate = { seen: Promise.withResolvers(), release: Promise.withResolvers() };
          heldHistory = gate;
          try {
            await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
            await Promise.race([
              gate.seen.promise,
              new Promise((_, reject) => {
                const timer = setTimeout(
                  () => reject(new Error('Foreground history request was not issued')),
                  5000,
                );
                timer.unref();
              }),
            ]);
            await log.getByText('Refreshing call history…').waitFor();
            assert.equal(
              await log.getByRole('list', { name: 'Recorded calls' }).locator('li').count(),
              5,
            );
            assert.equal(await log.getByText('0 recorded calls for this case.').count(), 0);
            metrics.recordsVisibleDuringRefresh = 5;
          } finally {
            heldHistory = undefined;
            gate.release.resolve();
          }
          await log.getByText('Refreshing call history…').waitFor({ state: 'hidden' });
          await button(log, 'Call again').first().click();
          picker = dialog(page, 'Choose a participant');
          report = await selectDial(picker, 'rider', fixturePhone('72'));
          await button(report, 'Back to call log').click();
          await f.owner.query(
            'UPDATE app.commuter_phone_verifications SET revoked_at=clock_timestamp() WHERE user_id=$1',
            [f.people.rider],
          );
          await button(log, 'Call again').first().click();
          picker = dialog(page, 'Choose a participant');
          await picker.getByText('Phone number unavailable.').waitFor();
          assert.equal(await picker.getByRole('link').count(), 0);
          assert.ok(await button(picker, 'Call rider').isDisabled());
          assert.equal((await readCalls(riderCase)).length, 5);
          main = await visit('staff', riderCase, 'Overview');
          assert.equal(await button(main, 'Call participant').count(), 0);
          await button(main, 'Call log').click();
          log = dialog(page, 'Case call log');
          await log.getByText('5 recorded calls').waitFor();
          assert.ok(await button(log, 'Call participant').isDisabled());
          assert.equal(await button(log, 'Call again').count(), 0);
          await button(log, 'Close').click();
          await button(main, 'Timeline').click();
          const events = main.getByRole('list', { name: 'Case history' });
          await events
            .getByText('Staff recorded a call outcome', { exact: true })
            .first()
            .waitFor();
          assert.equal(
            await events.getByText('Staff recorded a call outcome', { exact: true }).count(),
            5,
          );
          main = await visit('owner', driverCase, 'Overview');
          await button(main, 'Call participant').click();
          picker = dialog(page, 'Choose a participant');
          await picker.getByText('No case-linked rider.').waitFor();
          await picker.getByText('No case-linked liaison.').waitFor();
          await cap('driver-picker', picker);
          report = await selectDial(picker, 'driver', fixturePhone('73'));
          await button(report, 'Back to call log').click();
          log = dialog(page, 'Case call log');
          await log.getByText('0 recorded calls for this case.').waitFor();
          metrics.states.push(
            'ended with unknown time and duration',
            'ended with measured zero',
            'no answer',
            'failed',
            'cancelled',
            'redial verified',
            'revoked phone denied',
            'staff read-only',
            'driver case separate',
            'unlinked liaison',
          );
          const selected = (await f.call('GET', '/v1/ops/support-cases'))
            .json()
            .data.find((c) => c.id === riderCase.id);
          const closed = await f.call(
            'POST',
            base + riderCase.id + '/closure',
            'owner',
            { reason: 'Follow-up completed in the review fixture.' },
            selected.editToken,
          );
          assert.equal(closed.statusCode, 200, closed.body);
          main = await visit('owner', riderCase, 'Conversation');
          await button(main, 'Call log').click();
          log = dialog(page, 'Case call log');
          await log.getByText('5 recorded calls').waitFor();
          await log
            .getByText(
              'This case is closed. It must be reopened before another call can be recorded.',
            )
            .waitFor();
          assert.ok(await button(log, 'Call participant').isDisabled());
          assert.equal(await button(log, 'Call again').count(), 0);
          metrics.states.push('closed history retained without redial');
          metrics.eventsAfterReload = 5;
          metrics.riderCallCount = 5;
          metrics.driverCallCount = 0;
          matrix.push(metrics);
          if (out)
            writeFileSync(
              resolve(out, 'measurements.json'),
              JSON.stringify(matrix, null, 2) + '\n',
            );
        } catch (error) {
          if (out && page)
            writeFileSync(
              resolve(out, 'failure-' + width + '-' + theme + '.txt'),
              await page
                .locator('body')
                .innerText({ timeout: 2000 })
                .catch(() => String(error)),
            );
          throw error;
        }
      });
    }
});
