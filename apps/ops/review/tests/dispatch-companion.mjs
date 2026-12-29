import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const api = 'http://127.0.0.1:4186';
process.env.VITE_API_BASE_URL = api;
const reviewUrl = process.env.OPS_REVIEW_URL;
const before = process.env.OPS_BEFORE === '1';
const output = process.env.OPS_EVIDENCE_DIR;
if (output) mkdirSync(output, { recursive: true });
const sizes = [
  [320, 568],
  [390, 844],
  [430, 932],
  [600, 900],
  [768, 1024],
  [834, 1194],
  [844, 390],
  [1024, 768],
  [1194, 834],
  [1280, 800],
  [1366, 768],
  [1440, 1024],
];
const labels = ['Unassigned trips', 'Ready to depart', 'Available drivers', 'Schedule conflicts'];
const db = new DatabaseSync(':memory:');
db.exec(
  'CREATE TABLE drivers(id TEXT PRIMARY KEY,name TEXT,available INTEGER,archived INTEGER); CREATE TABLE trips(id TEXT PRIMARY KEY,driver TEXT,bus TEXT,route TEXT,start TEXT); CREATE TABLE manifest(trip TEXT,rider TEXT);',
);
db.exec(`INSERT INTO drivers VALUES ('east-driver','Fixture East',1,0),('west-driver','Fixture West',1,0),('off-duty','Fixture Off Duty',0,0),('former','Fixture Archived',1,1);
  INSERT INTO trips VALUES ('west-run','west-driver','bus-1','west','06:00'),('east-run','east-driver','bus-2','east','06:00'),('unmatched',NULL,NULL,'west','06:20'),
    ('overlap-1','west-driver','shared','west','10:00'),('overlap-2','east-driver','shared','west','10:00');
  INSERT INTO manifest VALUES ('west-run','West fixture rider'),('east-run','East fixture rider');`);
const date = '2026-12-03';
const apiWrites = [];
const manifestReads = [];
function fixture(path, state) {
  if (path === '/v1/auth/refresh')
    return {
      account: { id: 'fixture', role: 'admin', name: 'Review operator' },
      accessToken: 'fixture',
      refreshToken: 'fixture',
    };
  if (path === '/v1/auth/passkeys') return { registered: true, verified: true };
  if (path === '/v1/ops/overview') return { trips: [] };
  if (path === '/v1/ops/trips')
    return (state === 'empty' ? [] : db.prepare('SELECT * FROM trips ORDER BY rowid').all()).map(
      (r) => ({
        id: r.id,
        routeId: r.route,
        status: 'scheduled',
        direction: 'outbound',
        runNumber: 1,
        scheduledAt: date + 'T' + r.start + ':00Z',
        serviceDate: date,
        assignedDriverId: r.driver,
        vehicleId: r.bus,
        vehiclePlate: r.bus && (r.bus === 'shared' ? 'SHARED-BUS' : 'FIXTURE-BUS'),
        scheduleConflict: { driver: false, vehicle: r.bus === 'shared' },
        stops: [],
      }),
    );
  if (path === '/v1/ops/drivers')
    return (state === 'empty' ? [] : db.prepare('SELECT * FROM drivers ORDER BY rowid').all()).map(
      (r) => ({
        id: r.id,
        name: r.name,
        archived: !!r.archived,
        availableNow:
          ['partial', 'partial-zero'].includes(state) && r.id === 'west-driver'
            ? null
            : state === 'partial-zero'
              ? false
              : !!r.available,
        fleetOperator:
          r.id === 'east-driver' ? { id: 'fixture-company', name: 'Fixture company' } : null,
        availability: r.available
          ? { from: date + 'T04:00:00Z', until: date + 'T13:00:00Z' }
          : null,
      }),
    );
  if (path === '/v1/ops/routes')
    return ['East', 'West'].map((name) => ({
      id: name.toLowerCase(),
      name: name + ' corridor',
      archived: false,
    }));
  if (
    path === '/v1/ops/vehicles' ||
    path === '/v1/ops/service-schedules' ||
    path === '/v1/ops/route-patterns'
  )
    return [];
  const match = path.match(/^\/v1\/ops\/trips\/([^/]+)\/manifest$/);
  if (match) {
    manifestReads.push(match[1]);
    return {
      generatedAt: date + 'T05:30:00Z',
      riders: db
        .prepare('SELECT rider FROM manifest WHERE trip=?')
        .all(match[1])
        .map((r, i) => ({
          reservationId: 'fixture-' + i,
          displayName: r.rider,
          status: 'pending',
          journeyConfirmed: true,
        })),
    };
  }
}

async function geometry(page, selector = '.rk-dispatch .rk-metrics') {
  return page.locator(selector).evaluate((grid) => {
    const box = (el) => el.getBoundingClientRect();
    const cards = [...grid.querySelectorAll('.rk-metric')];
    const intersections = [];
    const bleed = cards.flatMap((card) => {
      const outer = box(card);
      const art = box(card.querySelector('.rk-metric-field img'));
      return [...card.querySelector('.rk-metric-copy').children].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rect = range.getBoundingClientRect();
        for (const line of range.getClientRects()) {
          const dx = Math.min(line.right, art.right) - Math.max(line.left, art.left);
          const dy = Math.min(line.bottom, art.bottom) - Math.max(line.top, art.top);
          intersections.push(Math.max(0, Math.min(dx, dy)));
        }
        return Math.max(
          0,
          outer.top - rect.top,
          rect.bottom - outer.bottom,
          outer.left - rect.left,
          rect.right - outer.right,
        );
      });
    });
    return {
      cards: cards.map((el) => [box(el).width, box(el).height].map((n) => +n.toFixed(1))),
      maxTextOutsidePx: +Math.max(...bleed).toFixed(1),
      maxTextArtOverlapPx: +Math.max(0, ...intersections).toFixed(1),
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      rowGapPx:
        box(cards[2]).top > box(cards[0]).top
          ? +(box(cards[2]).top - box(cards[0]).bottom).toFixed(1)
          : null,
      pageOverflowPx: document.documentElement.scrollWidth - innerWidth,
    };
  });
}
const server = reviewUrl ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = server && 'http://127.0.0.1:' + server.httpServer.address().port;
const appUrl = reviewUrl || origin + '/trips?date=' + date;
const browser = await chromium.launch({
  executablePath: process.env.OPS_TEST_CHROME,
  headless: true,
});
try {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    });
    let state = 'reported';
    await context.addInitScript(
      ({ theme, live }) => {
        localStorage.setItem('trotxi-ops-appearance', theme);
        if (live) sessionStorage.setItem('trotxi.ops.refresh', 'fixture');
      },
      { theme, live: !reviewUrl },
    );
    if (!reviewUrl)
      await context.route('**/*', async (route) => {
        const req = route.request(),
          u = new URL(req.url());
        if (u.origin === origin) return route.continue();
        if (u.origin !== api) return route.abort();
        if (!['GET', 'HEAD'].includes(req.method()) && u.pathname !== '/v1/auth/refresh') {
          apiWrites.push([req.method(), u.pathname]);
          return route.abort();
        }
        const result =
          state === 'unavailable' && u.pathname.startsWith('/v1/ops/')
            ? undefined
            : fixture(u.pathname, state);
        if (Array.isArray(result) && u.pathname === '/v1/ops/drivers') {
          const start = Number(u.searchParams.get('cursor') || 0);
          const limit = Number(u.searchParams.get('limit') || 200);
          return route.fulfill({
            json: {
              data: result.slice(start, start + limit),
              page: { nextCursor: start + limit < result.length ? String(start + limit) : null },
            },
          });
        }
        return result === undefined
          ? route.fulfill({
              status: 503,
              json: { error: { message: 'Unavailable in isolated review' } },
            })
          : route.fulfill({ json: { data: result, page: { nextCursor: null } } });
      });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const kpi = (name) => page.getByRole('group', { name, exact: true }).locator('strong');
    const values = () => page.locator('.rk-metrics .rk-metric-copy strong').allTextContents();
    const queue = page.locator('.rk-dispatch-queue');
    const expectQueue = async (label) => {
      const h = queue.getByRole('heading', { name: label, exact: true });
      await h.waitFor();
      await page.waitForFunction(
        (name) =>
          document.activeElement?.id === 'dispatch-queue-title' &&
          document.activeElement.textContent === name,
        label,
      );
      await page.waitForFunction(() => {
        const el = document.activeElement;
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
        );
      });
      const b = await h.boundingBox();
      assert.ok(
        b.y >= -1 && b.y + b.height <= page.viewportSize().height,
        'visible queue: ' + JSON.stringify(b),
      );
      return h;
    };
    await page.goto(appUrl);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.locator('.rk-dispatch .rk-metrics').waitFor();
      if (!reviewUrl)
        await page
          .getByRole('group', { name: 'Unassigned trips', exact: true })
          .getByText('1', { exact: true })
          .waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [...document.querySelectorAll('.rk-metrics img')].map((i) => i.decode().catch(() => {})),
        );
      });
      const m = await geometry(page);
      console.log(JSON.stringify({ kind: 'layout', theme, width, height, ...m }));
      if (output && [320, 390, 834, 1194, 1440].includes(width))
        await page
          .locator('.rk-dispatch .rk-metrics')
          .screenshot({ path: output + '/' + theme + '-' + width + '-cards.png' });
      if (before) continue;
      assert.ok(m.maxTextOutsidePx <= 1, 'text outside a card ' + JSON.stringify(m));
      assert.equal(m.pageOverflowPx, 0);
      if (!reviewUrl) {
        // Page overflow misses independently scrolling tables. Inspect the actual actions.
        const board = page.getByRole('table', { name: 'Departures' });
        await board.waitFor();
        const layout = await board.evaluate((table) => {
          const frame = table.parentElement;
          const { left, right } = frame.getBoundingClientRect();
          const actions = [...table.querySelectorAll('tbody button')].map((b) =>
            b.getBoundingClientRect(),
          );
          return {
            clipped:
              frame.scrollWidth > frame.clientWidth + 1 ||
              actions.some(
                (b) =>
                  b.left < left - 1 || b.right > right + 1 || b.left < 0 || b.right > innerWidth,
              ),
            count: actions.length,
            smallest: Math.min(...actions.map((b) => b.height)),
            narrow: frame.clientWidth < 720,
          };
        });
        assert.equal(layout.count, 5);
        assert.equal(layout.clipped, false, 'Departure action outside board at ' + width);
        if (layout.narrow) assert.ok(layout.smallest >= 44);
      }
      assert.ok(m.maxTextArtOverlapPx <= 1, 'art covers text ' + JSON.stringify(m));
      if (width <= 1050) {
        assert.equal(m.columns, 2);
        assert.ok(m.rowGapPx >= 8);
      }
      await btn('Timeline').click();
      for (const [index, title] of [
        [1, labels[1]],
        [2, labels[2]],
        [3, labels[3]],
        [0, 'Assignment queue'],
      ]) {
        await btn('Show ' + labels[index].toLowerCase()).click();
        await expectQueue(title);
        assert.equal(
          await btn('Show ' + labels[index].toLowerCase()).getAttribute('aria-pressed'),
          'true',
        );
      }
      if (width <= 1194) {
        const heights = await page
          .locator(
            '.rk-departure-tools button,.rk-planning-bar button,.rk-queue-actions :is(a,button)',
          )
          .evaluateAll((items) => items.map((e) => e.getBoundingClientRect().height));
        assert.ok(Math.min(...heights) >= 44, 'touch target' + JSON.stringify(heights));
      }
    }
    if (before) {
      await context.close();
      continue;
    }
    // Exercise the stateful destinations at both archived companion sizes in each appearance.
    for (const [width, height] of [
      [390, 844],
      [834, 1194],
    ]) {
      await page.setViewportSize({ width, height });
      if (!reviewUrl) {
        if (width === 390) {
          // Reopen the directory with a real focus trap after the keyboard shortcut.
          const directory = page.getByRole('dialog');
          await page.keyboard.press('Control+k');
          await directory.getByRole('button', { name: 'Close navigation' }).click();
          await directory.waitFor({ state: 'hidden' });
          await btn('Open navigation').click();
          const box = directory.getByRole('searchbox', { name: 'Search workspaces and settings' });
          for (const alias of ['standby', 'offers', 'waitlist']) {
            await box.fill(alias);
            const link = directory.getByRole('link', { name: 'Waitlist & offers' });
            await link.waitFor({ timeout: 5000 });
            assert.equal(await link.getAttribute('href'), '/standby');
          }
          await page.keyboard.press('Escape');
          await directory.waitFor({ state: 'hidden' });
        }
        const search = page.getByRole('textbox', { name: 'Search trips' });
        // The table filters optimistically. Wait for the header to reflect the
        // committed router state before opening a trip or switching queues.
        const waitForHeaderSearch = (value) =>
          page.waitForFunction(
            (text) => document.querySelector('.rk-workspace-query input')?.value === text,
            value,
            { timeout: 5000 },
          );
        await search.fill('East corridor');
        await waitForHeaderSearch('East corridor');
        const open = page
          .getByRole('table', { name: 'Departures' })
          .getByRole('button', { name: 'Open' });
        await open.click();
        await btn('Back to dispatch').click();
        await open.waitFor();
        assert.equal(await search.inputValue(), 'East corridor');
        await page.waitForFunction(
          () => {
            const el = document.activeElement;
            if (!el?.matches('.rk-departure-table button')) return false;
            const b = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
          },
          undefined,
          { timeout: 5000 },
        );
        await search.fill('');
        await waitForHeaderSearch('');
        await page.waitForURL((url) => !url.searchParams.has('search'), { timeout: 5000 });
        await page.waitForFunction(
          () => document.querySelectorAll('.rk-departure-table tbody tr').length === 5,
          undefined,
          { timeout: 5000 },
        );
      }
      await btn('Show available drivers').focus();
      await page.keyboard.press('Enter');
      await expectQueue(labels[2]);
      if (!reviewUrl) {
        assert.deepEqual(await values(), ['1', '2', '2', '2']);
        assert.equal(await queue.locator('.rk-queue-row').count(), 2);
        if (output)
          await page.screenshot({ path: output + '/' + theme + '-' + width + '-drivers.png' });
        assert.ok(await queue.getByText('Fixture company', { exact: false }).isVisible());
        await queue.getByRole('link', { name: /Fixture East/ }).click();
        await page.waitForURL('**/drivers?search=east-driver');
        await page
          .getByRole('searchbox', { name: 'Find a driver' })
          .waitFor({ timeout: 6000 })
          .catch((e) => {
            throw new Error(e.message + ' ' + errors.join(' | '));
          });
        await page.goBack();
        await queue.getByRole('heading', { name: labels[2] }).waitFor();
      } else {
        assert.deepEqual(await values(), ['—', '—', '—', '—']);
        await queue.getByText('Driver availability is unavailable.', { exact: true }).waitFor();
      }
      await queue.getByRole('link', { name: 'Open driver roster' }).click();
      await page
        .getByRole('searchbox', { name: 'Find a driver' })
        .waitFor({ timeout: 6000 })
        .catch(async (e) => {
          throw new Error(
            e.message +
              ' ' +
              page.url() +
              ' ' +
              errors.join(' | ') +
              ' ' +
              (await page.locator('body').innerText()).slice(0, 360),
          );
        });
      await page.goBack();
      await btn('Show ready to depart').click();
      await expectQueue(labels[1]);
      if (!reviewUrl) {
        assert.equal(await queue.locator('.rk-queue-row').count(), 2);
        assert.equal(await queue.getByText(/SHARED-BUS/).count(), 0);
      }
      await btn('Open manifests').click();
      await expectQueue('Choose a departure manifest');
      if (!reviewUrl) {
        if (output)
          await page.screenshot({ path: output + '/' + theme + '-' + width + '-manifests.png' });
        const prior = manifestReads.length;
        await queue.getByRole('button', { name: /East corridor/ }).click();
        const manifest = page.getByRole('region', { name: 'Rider manifest', exact: true });
        await manifest.getByText('East fixture rider', { exact: true }).waitFor();
        assert.equal(await manifest.getByText('West fixture rider').count(), 0);
        assert.deepEqual(manifestReads.slice(prior), ['east-run']);
        await page.waitForFunction(() => document.activeElement?.textContent === 'Rider manifest');
        const manifestBox = await manifest.getByRole('heading').boundingBox();
        assert.ok(manifestBox.y >= -1 && manifestBox.y + manifestBox.height <= height);
        const visibleManifest = await manifest.getByRole('heading').evaluate((el) => {
          const box = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
          );
        });
        assert.ok(visibleManifest, 'manifest heading covered by the header');
        const consoleLayout = await geometry(page, '.rk-trip-console .rk-metrics');
        assert.equal(consoleLayout.maxTextOutsidePx, 0);
        assert.equal(consoleLayout.maxTextArtOverlapPx, 0);
        console.log(JSON.stringify({ kind: 'trip-console', theme, width, ...consoleLayout }));
        if (output)
          await page
            .locator('.rk-trip-console .rk-metrics')
            .screenshot({ path: output + '/' + theme + '-' + width + '-console.png' });
        await btn('Back to dispatch').click();
        await expectQueue('Choose a departure manifest');
      }
      await btn('Back to ready departures').click();
      await expectQueue(labels[1]);
      await btn('Open departure board').click();
      await page.getByRole('heading', { name: 'Departure timeline' }).waitFor();
    }
    if (!reviewUrl) {
      for (const [next, expected] of [
        ['partial', ['1', '2', '—', '2']],
        ['partial-zero', ['1', '2', '—', '2']],
        ['empty', ['0', '0', '0', '0']],
        ['unavailable', ['—', '—', '—', '—']],
      ]) {
        state = next;
        await page.goto(appUrl);
        await btn('Show available drivers').click();
        const msg = next.startsWith('partial')
          ? 'Availability is unreported for some drivers.'
          : next === 'empty'
            ? 'No drivers are currently confirmed available.'
            : 'Driver availability is unavailable.';
        await queue.getByText(msg, { exact: true }).waitFor();
        assert.deepEqual(await values(), expected);
        assert.equal(await queue.locator('.rk-queue-row').count(), next === 'partial' ? 1 : 0);
        assert.equal(await queue.locator('.rk-count').count(), next === 'empty' ? 1 : 0);
        await btn('Show ready to depart').click();
        await btn('Open manifests').click();
        if (next === 'empty')
          await queue.getByText('No departures on this page are ready.').waitFor();
        if (next === 'unavailable')
          await queue.getByText('Departure records are unavailable.').waitFor();
      }
    }
    if (!reviewUrl) {
      // Exercise a three-digit page count and a four-digit driver count from paginated reads.
      db.exec('SAVEPOINT large_roster');
      try {
        db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<998)
          INSERT INTO drivers SELECT 'load-'||i,'Review driver '||i,1,0 FROM n;
          WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<195)
          INSERT INTO trips SELECT 'extra-'||i,NULL,NULL,'east','06:30' FROM n;`);
        state = 'large';
        await page.setViewportSize({ width: 320, height: 568 });
        await page.goto(appUrl);
        await kpi('Available drivers').filter({ hasText: '1000' }).waitFor();
        assert.deepEqual(await values(), ['196', '2', '1000', '2']);
        const large = await geometry(page);
        assert.equal(large.maxTextOutsidePx, 0);
        assert.equal(large.maxTextArtOverlapPx, 0);
        console.log(JSON.stringify({ kind: 'large', theme, counts: await values(), ...large }));
      } finally {
        db.exec('ROLLBACK TO large_roster; RELEASE large_roster;');
      }
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(apiWrites, []);
    console.log(
      JSON.stringify({
        kind: 'interactions',
        theme,
        source: reviewUrl ? 'review package' : 'app with in-memory SQLite fixtures',
        result: 'passed',
      }),
    );
    await context.close();
  }
} finally {
  await browser.close();
  await server?.close();
  db.close();
}
