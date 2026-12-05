import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { supportFixture } from '../../../../services/api-next/tests/helpers/support-case-fixture.ts';

const reason = 'Continue the rider follow-up during the next shift.';
const declineReason = 'An existing callback needs my attention first.';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const targetOrigin = 'http://127.0.0.1:4186';

async function inspectDialog(page, modal, output, filename) {
  await modal.waitFor();
  const dimensions = await modal.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const footer = element.querySelector('footer');
    const heading = element.querySelector('h2');
    const buttons = [...footer.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return {
        label: b.textContent,
        fill: getComputedStyle(b).backgroundColor,
        width: r.width,
        height: r.height,
        left: r.left,
        right: r.right,
      };
    });
    return {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialogOverflow: element.scrollWidth - element.clientWidth,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      footerBottom: footer.getBoundingClientRect().bottom,
      headingSize: getComputedStyle(heading).fontSize,
      headingFont: getComputedStyle(heading).fontFamily,
      bodyFill: getComputedStyle(element).backgroundColor,
      buttons,
    };
  });
  assert.equal(dimensions.pageOverflow, 0);
  assert.equal(dimensions.dialogOverflow, 0);
  assert.ok(
    dimensions.footerBottom <= dimensions.viewportHeight + 1,
    'Dialog actions fit above the viewport bottom',
  );
  for (const b of dimensions.buttons) {
    assert.ok(
      b.left >= dimensions.x - 1 && b.right <= dimensions.x + dimensions.width + 1,
      'Footer button stays in dialog',
    );
    if (dimensions.viewportWidth < 1200)
      assert.ok(b.height >= 44, 'Companion action is at least 44 CSS px');
  }
  if (output)
    await page.screenshot({ path: resolve(output, filename + '.jpg'), type: 'jpeg', quality: 78 });
  return dimensions;
}

async function openOwnership(page, reload = false) {
  if (reload) await page.reload();
  const main = page.locator('main.rk-directory-page');
  await button(main, 'Ownership').click();
  await main.getByRole('list', { name: 'Case history' }).locator('li').first().waitFor();
  return main;
}

async function assertHistory(main, owner, expected) {
  const ownerFact = main.locator('.rk-directory-facts div').filter({
    has: main
      .page()
      .locator('dt')
      .filter({ hasText: /^Case owner$/ }),
  });
  await ownerFact
    .locator('dd')
    .filter({ hasText: new RegExp('^' + owner + '$') })
    .waitFor();
  const history = main.getByRole('list', { name: 'Case history' });
  await history
    .locator('li')
    .nth(expected - 1)
    .waitFor();
  assert.equal(await history.locator('li').count(), expected);
  return history.locator('li strong').allTextContents();
}

test('OPS-SUPPORT-HANDOFF request, decline and accept from the addressed staff account with retained ownership and history', async (suite) => {
  const out = process.env.OPS_EVIDENCE_DIR;
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  suite.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const results = [];
  if (out) mkdirSync(out, { recursive: true });

  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ]) {
    for (const theme of ['light', 'dark']) {
      await suite.test(width + ' px ' + theme, async (t) => {
        const f = await supportFixture(t);
        const created = await f.call('POST', '/v1/ops/support-cases', 'owner', f.newCase);
        assert.equal(created.statusCode, 201);
        const record = created.json().data;
        const path = '/v1/ops/support-cases/' + record.id;
        const claim = await f.call('POST', path + '/claim', 'owner', undefined, record.editToken);
        assert.equal(claim.statusCode, 200);
        let browser, currentPage, currentActor;
        const caseUrls = new Map();
        t.after(async () => {
          if (browser) await browser.close();
        });
        const intents = [],
          permitted = new Set(['owner', 'staff']);
        let loseNextReceipt = false;
        let failBeforeWrite = false;
        const measures = { width, height, theme, dialog: {}, states: {}, requestReceiptRetries: 0 };
        const session = async (who) => {
          assert.ok(permitted.has(who));
          if (currentPage) {
            caseUrls.set(currentActor, currentPage.url());
            await browser.close();
          }
          browser = await chromium.launch({
            executablePath: process.env.OPS_TEST_CHROME,
          });
          const ctx = await browser.newContext({
            viewport: { width, height },
            colorScheme: theme,
            hasTouch: width < 1200,
          });
          await ctx.addInitScript((appearance) => {
            if (location.protocol === 'about:') return;
            sessionStorage.setItem('trotxi.ops.refresh', 'isolated-review');
            localStorage.setItem('trotxi-ops-appearance', appearance);
          }, theme);
          // Each account has its own browser context. All case reads and writes go to the actual local API.
          await ctx.route('**/*', async (route) => {
            const req = route.request(),
              u = new URL(req.url());
            if (u.origin === origin) return route.continue();
            if (u.origin !== targetOrigin) return route.abort();
            if (u.pathname === '/v1/auth/refresh')
              return route.fulfill({
                json: {
                  data: {
                    accessToken: who,
                    refreshToken: 'isolated-review',
                    account: {
                      id: f.people[who],
                      role: 'admin',
                      displayName: who === 'owner' ? 'Case owner' : 'Case colleague',
                    },
                  },
                },
              });
            if (u.pathname === '/v1/auth/passkeys')
              return route.fulfill({ json: { data: { registered: true, verified: true } } });
            const write = req.method() !== 'GET';
            if (write) {
              assert.equal(req.method(), 'POST');
              assert.ok(
                u.pathname.startsWith(path + '/handoff'),
                'Only the isolated selected case can be updated',
              );
            }
            if (write && failBeforeWrite) {
              failBeforeWrite = false;
              return route.fulfill({
                status: 503,
                json: {
                  error: {
                    code: 'temporarily_unavailable',
                    message: 'Case update temporarily unavailable.',
                  },
                },
              });
            }
            const reply = await f.app.inject({
              method: req.method(),
              url: u.pathname + u.search,
              headers: req.headers(),
              ...(req.postData() ? { payload: req.postData() } : {}),
            });
            if (write)
              intents.push({
                who,
                path: u.pathname.slice(path.length),
                status: reply.statusCode,
                key: req.headers()['idempotency-key'],
                data: req.postData(),
              });
            if (write && loseNextReceipt && reply.statusCode === 200) {
              loseNextReceipt = false;
              measures.requestReceiptRetries++;
              return route.abort('connectionreset');
            }
            return route.fulfill({
              status: reply.statusCode,
              contentType: 'application/json',
              body: reply.body,
            });
          });
          const page = await ctx.newPage();
          page.setDefaultTimeout(10000);
          await page.goto(caseUrls.get(who) ?? origin + '/support');
          currentActor = who;
          currentPage = page;
          return page;
        };
        let ownerPage, recipient, staffMain, ownerMain;
        const suffix = '-' + width + '-' + theme;
        const measure = async (kind, page, modal) => {
          const geometry = await inspectDialog(page, modal, out, kind + suffix);
          measures.dialog[kind] = geometry;
          if (width === 1440) {
            const sourceHeight = {
              assign: 546,
              review: 495,
              pending: 461,
              accepted: 461,
              declined: 461,
              failure: 461,
            }[kind];
            assert.equal(geometry.width, 680, kind + ' desktop panel width');
            assert.ok(
              Math.abs(geometry.height - sourceHeight) <= 1,
              kind + ' desktop panel height ' + geometry.height + ' vs source ' + sourceHeight,
            );
          }
        };
        try {
          recipient = await session('staff');
          staffMain = await openOwnership(recipient);
          assert.equal(await button(staffMain, 'Request handoff').count(), 0);
          ownerPage = await session('owner');
          ownerMain = await openOwnership(ownerPage);
          await assertHistory(ownerMain, 'Case owner', 2);
          const reviewRequest = async (launch, first) => {
            await button(ownerMain, launch).click();
            const form = ownerPage.getByRole('dialog');
            const reviewer = button(form, 'Review assignment');
            assert.ok(await reviewer.isDisabled());
            await form.getByLabel('Assign to', { exact: true }).selectOption(f.people.staff);
            await form.getByLabel('Reason', { exact: true }).fill(reason);
            if (first) await measure('assign', ownerPage, form);
            await reviewer.click();
            const review = dialog(ownerPage, 'Review owner change');
            await review.getByText(reason, { exact: true }).waitFor();
            if (first) await measure('review', ownerPage, review);
            return review;
          };
          const cancelled = await reviewRequest('Change owner', true);
          await button(cancelled, 'Cancel').click();
          assert.equal(intents.length, 0, 'Review does not send a handoff');
          for (const [pass, outcome] of ['declined', 'accepted'].entries()) {
            const review = await reviewRequest('Request handoff', false);
            loseNextReceipt = pass === 0 && theme === 'dark';
            failBeforeWrite = pass === 0 && theme === 'light';
            await button(review, 'Request acceptance').click();
            if (theme === 'light' && pass === 0) {
              const failed = dialog(ownerPage, 'Change could not be saved');
              await measure('failure', ownerPage, failed);
              await button(failed, 'Keep draft').click();
              const retained = dialog(ownerPage, 'Assign case owner');
              assert.equal(
                await retained.getByLabel('Assign to', { exact: true }).inputValue(),
                f.people.staff,
              );
              assert.equal(
                await retained.getByLabel('Reason', { exact: true }).inputValue(),
                reason,
              );
              assert.equal(intents.length, 0);
              await button(retained, 'Review assignment').click();
              await button(review, 'Request acceptance').click();
              measures.retainedDraft = true;
            }
            if (theme === 'dark' && pass === 0) {
              const failed = dialog(ownerPage, 'Change could not be saved');
              await measure('failure', ownerPage, failed);
              await button(failed, 'Try again').click();
              const pending = dialog(ownerPage, 'Handoff awaiting acceptance');
              await pending.waitFor();
              assert.equal(intents[0].key, intents[1].key);
              assert.equal(intents[0].data, intents[1].data);
            }
            const pending = dialog(ownerPage, 'Handoff awaiting acceptance');
            await pending.getByText(/Case owner remains accountable/i).waitFor();
            if (pass === 0) await measure('pending', ownerPage, pending);
            await button(pending, 'View handoff status').click();
            if (pass === 0) {
              const newer = await f.call('POST', '/v1/ops/support-cases', 'owner', {
                ...f.newCase,
                subject: 'Separate rider inquiry for a later departure',
                relatedCaseId: record.id,
              });
              assert.equal(newer.statusCode, 201);
              assert.notEqual(newer.json().data.id, record.id);
            }
            await openOwnership(ownerPage, true);
            assert.ok(
              ownerPage.url().includes(record.id),
              'Reopening the board retains the selected case',
            );
            measures.selectedCaseRetained = true;
            const before = 3 + 2 * pass;
            const pendingHistory = await assertHistory(ownerMain, 'Case owner', before);
            assert.equal(pendingHistory.filter((e) => e === 'Handoff requested').length, pass + 1);
            assert.equal(await button(ownerMain, 'Accept handoff').count(), 0);
            recipient = await session('staff');
            staffMain = await openOwnership(recipient);
            assert.deepEqual(await assertHistory(staffMain, 'Case owner', before), pendingHistory);
            if (outcome === 'declined') {
              await button(staffMain, 'Decline handoff').click();
              const decline = recipient.getByRole('dialog');
              await decline.getByLabel('Decline reason', { exact: true }).fill(declineReason);
              await button(decline, 'Decline handoff').click();
            } else {
              await button(staffMain, 'Accept handoff').click();
            }
            const receipt = dialog(recipient, 'Handoff ' + outcome);
            await measure(outcome, recipient, receipt);
            await button(receipt, outcome === 'declined' ? 'Keep current owner' : 'Done').click();
            const actualOwner = outcome === 'accepted' ? 'Case colleague' : 'Case owner';
            ownerPage = await session('owner');
            ownerMain = await openOwnership(ownerPage);
            const after = await assertHistory(ownerMain, actualOwner, before + 1);
            assert.equal(after.filter((e) => e === 'Handoff ' + outcome).length, 1);
            recipient = await session('staff');
            staffMain = await openOwnership(recipient);
            assert.deepEqual(await assertHistory(staffMain, actualOwner, before + 1), after);
            await staffMain
              .getByRole('list', { name: 'Case history' })
              .getByText(reason, { exact: true })
              .first()
              .waitFor();
            if (pass === 0)
              await staffMain
                .getByRole('list', { name: 'Case history' })
                .getByText(declineReason, { exact: true })
                .waitFor();
            measures.states[outcome] = {
              ownerAfterReload: actualOwner,
              pendingEvents: before,
              eventsAfterReload: after,
            };
            if (pass === 0) {
              ownerPage = await session('owner');
              ownerMain = await openOwnership(ownerPage);
            }
          }
          if (out)
            await recipient.screenshot({
              path: resolve(out, 'history' + suffix + '.jpg'),
              type: 'jpeg',
              quality: 78,
            });
          if (width === 1440 && theme === 'light') {
            // The user opens a declined decision draft. A second authenticated session accepts
            // the same pending command first. The open browser must reject its stale intent.
            const current = (await f.call('GET', '/v1/ops/support-cases', 'staff'))
              .json()
              .data.find((r) => r.id === record.id);
            const extra = await f.call(
              'POST',
              path + '/handoffs',
              'staff',
              { recipientId: f.people.owner, reason: 'Cover a later callback.' },
              current.editToken,
            );
            assert.equal(extra.statusCode, 200);
            ownerPage = await session('owner');
            ownerMain = await openOwnership(ownerPage);
            await button(ownerMain, 'Decline handoff').click();
            const wrong = dialog(ownerPage, 'Decline handoff');
            await wrong
              .getByLabel('Decline reason', { exact: true })
              .fill('Already accepted in the other session.');
            const updated = (await f.call('GET', '/v1/ops/support-cases', 'owner'))
              .json()
              .data.find((r) => r.id === record.id);
            const accepted = await f.call(
              'POST',
              path + '/handoff-decisions',
              'owner',
              { handoffId: updated.handoff.id, decision: 'accept' },
              updated.editToken,
            );
            assert.equal(accepted.statusCode, 200);
            const response = ownerPage.waitForResponse(
              (r) =>
                r.request().method() === 'POST' &&
                new URL(r.url()).pathname === path + '/handoff-decisions',
            );
            await button(wrong, 'Decline handoff').click();
            const rejected = await response;
            assert.ok([409, 412].includes(rejected.status()));
            await button(dialog(ownerPage, 'Change could not be saved'), 'Reload case').click();
            await openOwnership(ownerPage, true);
            await assertHistory(ownerMain, 'Case owner', 8);
            measures.staleResponse = rejected.status();
          }
          measures.outcomes = intents.map((i) => ({
            actor: i.who,
            command: i.path,
            http: i.status,
          }));
          results.push(measures);
          if (out)
            writeFileSync(
              resolve(out, 'measurements.json'),
              JSON.stringify(results, null, 2) + '\n',
            );
        } catch (e) {
          console.error(e);
          if (out) {
            for (const [role, page] of [
              ['owner', ownerPage],
              ['recipient', recipient],
            ]) {
              if (!page || page.isClosed()) continue;
              writeFileSync(
                resolve(out, 'error-' + role + suffix + '.txt'),
                (
                  await page
                    .locator('body')
                    .innerText({ timeout: 1500 })
                    .catch(() => 'Page was unavailable when collecting diagnostics.')
                ).slice(-5500),
              );
            }
          }
          throw e;
        }
      });
    }
  }
});
