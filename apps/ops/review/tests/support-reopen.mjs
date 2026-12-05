import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyArchivedReview } from './support-reopen-archive.mjs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { phoneIdentity } from '../../../../services/api-next/src/auth/phone-otp.ts';
import { supportFixture } from '../../../../services/api-next/tests/helpers/support-case-fixture.ts';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const closureNote = 'The rider confirmed the original pickup was resolved.';
const newInformation = 'The rider reported a second missed pickup; check the next departure.';
const listPath = '/v1/ops/support-cases';
function data(reply, status = 200) {
  assert.equal(reply.statusCode, status, reply.body);
  return reply.json().data;
}

async function seedClosedCase(f, key) {
  const created = data(await f.call('POST', listPath, 'owner', f.newCase), 201);
  const path = listPath + '/' + created.id;
  const claimed = data(
    await f.call('POST', path + '/claim', 'owner', undefined, created.editToken),
  );
  const phone = ['+233', '20', '00000', '81'].join('');
  await f.owner.query('UPDATE app.users SET phone=$2 WHERE id=$1', [f.people.rider, phone]);
  await f.owner.query(
    "INSERT INTO app.commuter_phone_verifications(user_id,phone_hash,last_four,method,verified_at) VALUES($1,$2,$3,'phone_sign_in',clock_timestamp())",
    [f.people.rider, phoneIdentity(phone, key).phoneHash, phone.slice(-4)],
  );
  const contact = data(await f.call('GET', path + '/call-contacts')).contacts.find(
    (c) => c.kind === 'rider',
  );
  const call = data(
    await f.call(
      'POST',
      path + '/calls',
      'owner',
      {
        participantKind: 'rider',
        personId: contact.personId,
        contactToken: contact.contactToken,
        outcome: 'no_answer',
        occurredAt: null,
      },
      claimed.editToken,
    ),
  );
  const closed = data(
    await f.call('POST', path + '/closure', 'owner', { reason: closureNote }, call.editToken),
  );
  const newer = data(
    await f.call('POST', listPath, 'owner', {
      ...f.newCase,
      subject: 'Another unrelated pickup inquiry',
    }),
    201,
  );
  assert.notEqual(newer.id, created.id);
  return { ...created, editToken: closed.editToken, path };
}
async function measure(modal, p) {
  const value = await modal.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return {
      appearance: el.getAttribute('data-appearance'),
      x: box.x,
      y: box.y,
      surface: getComputedStyle(el).backgroundColor,
      width: box.width,
      height: box.height,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialogOverflow: el.scrollWidth - el.clientWidth,
      bodyOverflow:
        el.querySelector('.support-dialog-body').scrollWidth -
        el.querySelector('.support-dialog-body').clientWidth,
      buttons: [...el.querySelectorAll('footer button')].map((b) => {
        const r = b.getBoundingClientRect();
        return {
          name: b.textContent,
          width: r.width,
          height: r.height,
          inside: r.bottom <= innerHeight + 1 && r.right <= box.right + 1 && r.left >= box.left - 1,
        };
      }),
    };
  });
  assert.equal(value.pageOverflow, 0);
  assert.equal(value.dialogOverflow, 0);
  assert.equal(value.bodyOverflow, 0);
  assert.ok(value.buttons.every((b) => b.inside));
  if (p) await modal.page().screenshot({ path: p, type: 'jpeg', quality: 76 });
  return value;
}
test('OPS-SUPPORT-REOPEN reopens the selected case, retaining earlier closure and call records across reload and concurrent views', async (suite) => {
  const out = process.env.OPS_EVIDENCE_DIR;
  if (out) mkdirSync(out, { recursive: true });
  const build = fileURLToPath(new URL('../..', import.meta.url));
  const server = await preview({
    configFile: false,
    root: build,
    preview: { host: '127.0.0.1', port: 0 },
  });
  suite.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const reports = [];
  for (const [width, height] of [
    [1440, 1024],
    [834, 1194],
    [390, 844],
  ])
    for (const theme of ['light', 'dark']) {
      await suite.test(width + ' px ' + theme, async (t) => {
        const key = randomBytes(32),
          f = await supportFixture(t, key),
          closed = await seedClosedCase(f, key);
        let browser,
          page,
          activeAccount,
          activeCaseId,
          failBefore = false,
          loseReceipt = false;
        const diagnostics = [];
        const writes = [],
          evidence = {
            width,
            height,
            theme,
            webgl: process.env.OPS_REVIEW_MAP_FALLBACK === '1' ? 'unavailable' : 'enabled',
            dialogs: {},
          };
        const labels = { owner: 'Case owner', staff: 'Case colleague', lead: 'Review supervisor' };
        t.after(async () => {
          if (browser) await browser.close();
        });
        const visit = async (who, caseId, tab) => {
          activeCaseId = caseId;
          if (browser && activeAccount === who && !page.isClosed()) {
            await page.goto(origin + '/support?case=' + caseId + '&caseTab=' + tab);
            const selectedMain = page.locator('main.rk-directory-page');
            await button(selectedMain, tab).waitFor();
            return selectedMain;
          }
          if (browser) await browser.close();
          activeAccount = who;
          browser = await chromium.launch({
            executablePath: process.env.OPS_TEST_CHROME,
            args: [
              ...(process.env.OPS_REVIEW_MAP_FALLBACK === '1' ? ['--disable-webgl'] : []),
              '--single-process',
              '--disable-gpu-compositing',
              '--disable-gpu-rasterization',
              '--num-raster-threads=1',
              '--force-gpu-mem-available-mb=48',
              '--js-flags=--max-old-space-size=144',
            ],
          });
          const ctx = await browser.newContext({
            viewport: { width, height },
            colorScheme: theme,
            hasTouch: width < 1200,
          });
          await ctx.addInitScript((a) => {
            if (location.protocol === 'about:') return;
            sessionStorage.setItem('trotxi.ops.refresh', 'isolated-review');
            localStorage.setItem('trotxi-ops-appearance', a);
          }, theme);
          await ctx.route(
            (url) => url.origin !== origin,
            async (route) => {
              const req = route.request(),
                u = new URL(req.url());
              if (u.origin === origin) return route.continue();
              if (u.origin !== 'http://127.0.0.1:4186') return route.abort();
              if (u.pathname === '/v1/auth/refresh')
                return route.fulfill({
                  json: {
                    data: {
                      accessToken: who,
                      refreshToken: 'isolated-review',
                      account: {
                        id: f.people[who],
                        displayName: labels[who],
                        role: 'admin',
                        isSuperadmin: (
                          await f.owner.query('SELECT is_superadmin FROM app.users WHERE id=$1', [
                            f.people[who],
                          ])
                        ).rows[0].is_superadmin,
                      },
                    },
                  },
                });
              if (u.pathname === '/v1/auth/passkeys')
                return route.fulfill({ json: { data: { registered: true, verified: true } } });
              if (req.method() !== 'GET') {
                assert.equal(req.method(), 'POST');
                assert.ok(
                  ['reopen', 'reopen-reviews', 'reopen-review-decisions'].some(
                    (action) => u.pathname === listPath + '/' + activeCaseId + '/' + action,
                  ),
                );
                if (failBefore) {
                  failBefore = false;
                  return route.fulfill({
                    status: 503,
                    json: {
                      error: {
                        code: 'unavailable',
                        message: 'Case changes are temporarily unavailable.',
                      },
                    },
                  });
                }
              }
              const r = await f.app.inject({
                method: req.method(),
                url: u.pathname + u.search,
                headers: req.headers(),
                ...(req.postData() ? { payload: req.postData() } : {}),
              });
              if (req.method() === 'POST') {
                writes.push({
                  actor: who,
                  status: r.statusCode,
                  key: req.headers()['idempotency-key'],
                  body: req.postData(),
                });
                if (loseReceipt && r.statusCode === 200) {
                  loseReceipt = false;
                  return route.abort('connectionreset');
                }
              }
              return route.fulfill({
                status: r.statusCode,
                contentType: 'application/json',
                body: r.body,
              });
            },
          );
          page = await ctx.newPage();
          const started = Date.now();
          const diagnostic = (kind, detail) => {
            if (diagnostics.length < 2500)
              diagnostics.push({ who, ms: Date.now() - started, kind, detail });
          };
          page.on('pageerror', (error) => diagnostic('pageerror', error.message));
          page.on('console', (message) => {
            if (message.type() === 'error') diagnostic('console', message.text().slice(0, 350));
          });
          page.on('request', (request) => diagnostic('request', new URL(request.url()).pathname));
          page.on('response', (response) =>
            diagnostic('response', response.status() + ' ' + new URL(response.url()).pathname),
          );
          page.on('requestfailed', (request) =>
            diagnostic(
              'failed',
              new URL(request.url()).pathname + ' ' + request.failure()?.errorText,
            ),
          );
          page.setDefaultTimeout(60000);
          await page.goto(origin + '/support?case=' + caseId + '&caseTab=' + tab);
          const main = page.locator('main.rk-directory-page');
          await button(main, tab).waitFor();
          return main;
        };
        const checkpoint = (phase) => {
          if (out)
            writeFileSync(
              resolve(out, 'verified-progress.json'),
              JSON.stringify({ phase, ...evidence }, null, 2) + '\n',
            );
        };
        const capture = async (name, modal) => {
          const d = await measure(
            modal,
            out && resolve(out, name + '-' + width + '-' + theme + '.jpg'),
          );
          assert.equal(d.appearance, theme);
          if (width < 1200) assert.ok(d.buttons.every((b) => b.height >= 44));
          evidence.dialogs[name] = d;
          checkpoint(name);
        };
        const eventRows = async () => data(await f.call('GET', closed.path + '/events'));
        const selected = async () =>
          data(await f.call('GET', listPath)).find((c) => c.id === closed.id);
        const guard = async (main) => {
          await button(main, 'Call log').click({ noWaitAfter: true });
          const log = dialog(page, 'Case call log');
          await log.getByText('1 recorded call', { exact: false }).waitFor();
          return log;
        };
        try {
          let main;
          const scope = process.env.OPS_REOPEN_SCOPE ?? 'all';
          if (scope === 'all' || scope === 'fresh') {
            main = await visit('staff', closed.id, 'Conversation');
            const nonowner = await guard(main);
            assert.equal(await button(nonowner, 'Reopen to call').count(), 0);
            assert.equal(await nonowner.getByRole('link').count(), 0);
            await button(nonowner, 'Close').click();
            await button(main, 'Resolution').click();
            assert.equal(await button(main, 'Reopen case').count(), 0);
            main = await visit('owner', closed.id, 'Conversation');
            await button(main, 'Closed').click();
            const queueRow = main.locator('.rk-record').filter({ hasText: f.newCase.subject });
            await queueRow.getByText(f.newCase.subject, { exact: true }).waitFor();
            await queueRow.click();
            const log = await guard(main);
            await capture('closed-call-log', log);
            assert.equal(await button(log, 'Call again').count(), 0);
            await button(log, 'Reopen to call').click();
            let form = dialog(page, 'Reopen selected case');
            assert.ok(await button(form, 'Reopen selected case').isDisabled());
            await form.getByRole('textbox', { name: 'Reason', exact: true }).fill('   ');
            assert.ok(await button(form, 'Reopen selected case').isDisabled());
            await form.getByRole('textbox', { name: 'Reason', exact: true }).fill(newInformation);
            await capture('reopen-form', form);
            await button(form, 'Close').click();
            await log.waitFor();
            assert.equal(writes.length, 0);
            assert.equal((await selected()).closureNote, closureNote);
            await button(log, 'Close').click();
            await button(main, 'Resolution').click();
            await main.getByText(closureNote, { exact: true }).waitFor();
            await button(main, 'Reopen case').click();
            form = dialog(page, 'Reopen support case');
            await form.getByRole('textbox', { name: 'Reason', exact: true }).fill(newInformation);
            await form
              .getByRole('textbox', { name: 'Details', exact: true })
              .fill('New evidence came from the rider.');
            await button(form, 'Cancel').click();
            await button(main, 'Conversation').click();
            const again = await guard(main);
            await button(again, 'Reopen to call').click();
            form = dialog(page, 'Reopen selected case');
            await form.getByRole('textbox', { name: 'Reason', exact: true }).fill(newInformation);
            evidence.confirmedFrom = 'Reopen to call';
            const original = await selected();
            assert.ok(original.closedAt);
            assert.equal(original.ownerId, f.people.owner);
            if (theme === 'dark') loseReceipt = true;
            else failBefore = true;
            await button(form, 'Reopen selected case').click();
            const retry = page.getByRole('button', { name: 'Try again', exact: true });
            await retry.waitFor();
            if (theme === 'light') {
              assert.equal(writes.length, 0);
              assert.equal((await selected()).closedAt, original.closedAt);
            }
            await retry.click();
            const receipt = dialog(page, 'Case reopened');
            await receipt.getByText('Response restarted', { exact: true }).waitFor();
            await capture('reopen-receipt', receipt);
            if (theme === 'dark') {
              assert.equal(writes.length, 2);
              assert.equal(writes[0].key, writes[1].key);
              assert.equal(writes[0].body, writes[1].body);
              evidence.lostReceiptRetries = 1;
            }
            await button(receipt, 'Back to case').click();
            assert.ok(page.url().includes(closed.id));
            await button(main, 'Open').click();
            await queueRow.getByText(f.newCase.subject, { exact: true }).waitFor();
            await queueRow.getByText(/Reopened/).waitFor();
            assert.equal(await queueRow.getAttribute('aria-pressed'), 'true');
            await page.reload();
            await button(main, 'Timeline').click();
            const history = main.getByRole('list', { name: 'Case history' });
            const old = history
              .locator('li')
              .filter({ has: page.getByText('Case closed', { exact: true }) });
            const reopened = history
              .locator('li')
              .filter({ has: page.getByText('Case reopened', { exact: true }) });
            await old.getByText(closureNote, { exact: true }).waitFor();
            await reopened.getByText(newInformation, { exact: true }).waitFor();
            assert.ok((await reopened.innerText()).includes(closureNote));
            assert.ok((await reopened.innerText()).includes('Case owner'));
            const updated = await selected(),
              events = await eventRows(),
              proof = events.find((e) => e.action === 'reopened');
            assert.equal(events.length, 5);
            assert.equal(updated.closedAt, null);
            assert.equal(updated.ownerId, f.people.owner);
            assert.equal(proof.previousClosure.closedAt, original.closedAt);
            assert.equal(proof.previousClosure.ownerId, f.people.owner);
            assert.equal(proof.previousClosure.closureNote, closureNote);
            assert.equal(proof.reason, newInformation);
            await button(main, 'Conversation').click();
            await button(main, 'Call log').click({ noWaitAfter: true });
            await log.getByText('1 recorded call', { exact: false }).waitFor();
            assert.ok(await button(log, 'Call participant').isEnabled());
            assert.equal(await button(log, 'Reopen to call').count(), 0);
            await button(log, 'Call participant').click();
            const picker = dialog(page, 'Choose a participant');
            await picker.getByRole('link', { name: 'Call rider' }).waitFor();
            const callCount = data(await f.call('GET', closed.path + '/calls')).length;
            assert.equal(callCount, 1);
            evidence.preserved = {
              owner: 'original case owner',
              priorClosure: true,
              priorCalls: callCount,
              eventsAfterReload: 5,
              returnToSameCase: true,
            };
            checkpoint('call-history-reopen-retained');
            if (width === 1440 && theme === 'light') {
              const secondReason = 'Later pickup was resolved in a following shift.';
              const close = data(
                await f.call(
                  'POST',
                  closed.path + '/closure',
                  'owner',
                  { reason: secondReason },
                  updated.editToken,
                ),
              );
              main = await visit('owner', closed.id, 'Resolution');
              await button(main, 'Reopen case').click();
              const stale = dialog(page, 'Reopen support case');
              await stale
                .getByRole('textbox', { name: 'Reason', exact: true })
                .fill('Old tab still editing.');
              const concurrentReason = 'Additional evidence was verified in another session.';
              data(
                await f.call(
                  'POST',
                  closed.path + '/reopen',
                  'owner',
                  { reason: concurrentReason },
                  close.editToken,
                ),
              );
              const resp = page.waitForResponse(
                (r) =>
                  r.request().method() === 'POST' &&
                  new URL(r.url()).pathname === closed.path + '/reopen',
              );
              await button(stale, 'Confirm reopening').click();
              assert.equal((await resp).status(), 412);
              await page.getByRole('button', { name: 'Reload case', exact: true }).click();
              await page.reload();
              await button(main, 'Timeline').click();
              await main
                .getByRole('list', { name: 'Case history' })
                .getByText(concurrentReason, { exact: true })
                .waitFor();
              assert.equal(
                (await eventRows()).filter((e) => e.reason === 'Old tab still editing.').length,
                0,
              );
              const second = (await eventRows()).filter((e) => e.action === 'reopened');
              assert.equal(second.length, 2);
              assert.ok(second.some((e) => e.previousClosure.closureNote === secondReason));
              assert.ok(second.some((e) => e.previousClosure.closureNote === closureNote));
              evidence.staleTabStatus = 412;
              evidence.closureCycles = 2;
              checkpoint('stale-reopen-retained');
            }
          }
          if ((scope === 'all' || scope === 'authority') && width === 1440) {
            const inactive = data(
              await f.call('POST', listPath, 'second', {
                ...f.newCase,
                personId: f.other.userId,
                subject: 'Closed case from a previous supervisor',
              }),
              201,
            );
            const path = listPath + '/' + inactive.id;
            const claim = data(
              await f.call('POST', path + '/claim', 'second', undefined, inactive.editToken),
            );
            const previousReason = 'The earlier supervisor confirmed the first report.';
            data(
              await f.call(
                'POST',
                path + '/closure',
                'second',
                { reason: previousReason },
                claim.editToken,
              ),
            );
            await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
              f.people.second,
            ]);
            main = await visit('staff', inactive.id, 'Resolution');
            await main.getByText(previousReason, { exact: true }).waitFor();
            assert.equal(await button(main, 'Reopen case').count(), 0);
            main = await visit('lead', inactive.id, 'Resolution');
            await button(main, 'Reopen case').click();
            const recovery = dialog(page, 'Reopen support case');
            const recoveryReason =
              'Follow up the new request while the original supervisor is unavailable.';
            await recovery
              .getByRole('textbox', { name: 'Reason', exact: true })
              .fill(recoveryReason);
            await button(recovery, 'Confirm reopening').click();
            await recovery.waitFor({ state: 'hidden' });
            await page.reload();
            await button(main, 'Timeline').click();
            const retained = main.getByRole('list', { name: 'Case history' });
            await retained.getByText(recoveryReason, { exact: true }).waitFor();
            const after = data(await f.call('GET', listPath, 'lead')).find(
              (c) => c.id === inactive.id,
            );
            const previous = data(await f.call('GET', path + '/events', 'lead')).find(
              (e) => e.action === 'reopened',
            );
            assert.equal(after.closedAt, null);
            assert.equal(after.ownerId, f.people.second);
            assert.equal(after.ownerActive, false);
            assert.equal(previous.actorId, f.people.lead);
            assert.equal(previous.previousClosure.ownerId, f.people.second);
            assert.equal(previous.previousClosure.closureNote, previousReason);
            evidence.supervisorRecovery = {
              previousOwnerRetained: true,
              ordinaryColleagueReadOnly: true,
              implicitClaim: false,
            };
          }
          if ((scope === 'all' || scope === 'authority') && width === 390 && theme === 'dark') {
            const legacy = data(
              await f.call('POST', listPath, 'owner', {
                ...f.newCase,
                personId: f.other.userId,
                subject: 'Legacy closure with no recorded owner or resolution',
              }),
              201,
            );
            // Pre-audit historical rows can carry a closure date without a note or original owner.
            await f.owner.query(
              'UPDATE app.support_cases SET closed_at=clock_timestamp(), version=version+1 WHERE id=$1',
              [legacy.id],
            );
            main = await visit('lead', legacy.id, 'Resolution');
            await button(main, 'Reopen case').click();
            const historical = dialog(page, 'Reopen support case');
            const legacyReason = 'New information received about an archived case.';
            await historical
              .getByRole('textbox', { name: 'Reason', exact: true })
              .fill(legacyReason);
            await button(historical, 'Confirm reopening').click();
            await historical.waitFor({ state: 'hidden' });
            await page.reload();
            await button(main, 'Timeline').click();
            const historicalList = main.getByRole('list', { name: 'Case history' });
            await historicalList.getByText('Resolution · Not recorded', { exact: true }).waitFor();
            await historicalList
              .getByText('Previous owner · Unassigned', { exact: true })
              .waitFor();
            await historicalList.getByText(legacyReason, { exact: true }).waitFor();
            assert.equal(await historicalList.getByText('Case closed', { exact: true }).count(), 0);
            const prior = data(
              await f.call('GET', listPath + '/' + legacy.id + '/events', 'lead'),
            ).find((e) => e.action === 'reopened').previousClosure;
            assert.ok(prior.closedAt);
            assert.equal(prior.closureNote, null);
            assert.equal(prior.ownerId, null);
            evidence.historicalClosure = {
              closedAtRecorded: true,
              resolution: 'Not recorded',
              previousOwner: 'Unassigned',
              fabricatedCloseEvents: 0,
            };
          }
          if (scope === 'all' || scope === 'archive')
            await verifyArchivedReview({
              f,
              width,
              theme,
              evidence,
              visit,
              page: () => page,
              capture,
              setFault: (kind) => {
                if (kind === 'before') failBefore = true;
                else loseReceipt = true;
              },
              writes,
              button,
              dialog,
              data,
              listPath,
            });
          reports.push(evidence);
          if (out)
            writeFileSync(
              resolve(out, 'measurements.json'),
              JSON.stringify(reports, null, 2) + '\n',
            );
        } catch (error) {
          console.error(error);
          if (out)
            writeFileSync(
              resolve(out, 'diagnostics-' + width + '-' + theme + '.json'),
              JSON.stringify(diagnostics, null, 2) + '\n',
            );
          if (out && page)
            writeFileSync(
              resolve(out, 'failure-' + width + '-' + theme + '.txt'),
              await page
                .locator('body')
                .innerText({ timeout: 1500 })
                .catch(() => String(error)),
            );
          throw error;
        }
      });
    }
});
