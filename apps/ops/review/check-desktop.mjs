import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { checkCompanionWorkspaces } from './tests/companion-search.mjs';

// Exercise the compiled application in an isolated browser. The public geography
// fallback remains available when both the operational API and remote tiles are offline.
const server = await preview({
  configFile: 'review/vite.config.ts',
  preview: { host: '127.0.0.1', port: 0 },
});
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
const geometry = {
  '/': [
    ['Live runs and exceptions', 114, 228, 379, 764],
    ['Accra network live map', 509, 228, 904, 480],
    ['Selected trip', 509, 724, 904, 268],
  ],
  '/trips': [
    ['Current driver positions', 143, 274, 889, 707],
    ['Assignment queue', 1047, 274, 337, 707],
  ],
  '/platform': [
    ['Settings categories', 114, 228, 379, 764],
    ['Organisation configuration', 509, 228, 904, 480],
    ['Platform attention', 509, 724, 904, 268],
  ],
  '/standby': [
    ['Rider directory', 114, 228, 379, 764],
    ['Waitlist & offers', 509, 228, 904, 764],
  ],
  '/network': [
    ['Service routes', 114, 228, 379, 764],
    ['Route network · live', 509, 228, 904, 480],
    ['Route inspector', 509, 724, 904, 268],
  ],
  '/fleet': [['Fleet overview', 114, 228, 1299, 764]],
  '/riders': [
    ['Rider directory', 114, 228, 379, 764],
    ['Rider demand · live', 509, 228, 904, 480],
    ['Rider inspector', 509, 724, 904, 268],
  ],
  '/support': [
    ['Support queue', 114, 228, 379, 764],
    ['Incident hotspots · live', 509, 228, 904, 452],
    ['Case inspector', 509, 696, 904, 296],
  ],
  '/profile': [
    ['My profile', 114, 228, 379, 764],
    ['Personal details', 509, 228, 904, 374],
    ['Account controls', 509, 618, 904, 374],
  ],
  '/audit': [
    ['People with activity', 114, 228, 379, 764],
    ['Audit activity', 509, 228, 904, 764],
  ],
  '/payments': [
    ['Financial accounts', 114, 228, 379, 764],
    ['Accounts & commute plans', 509, 228, 904, 764],
  ],
  '/drivers': [
    ['Driver roster', 114, 228, 379, 764],
    ['Driver coverage · live', 509, 228, 904, 480],
    ['Driver inspector', 509, 724, 904, 268],
  ],
  '/people': [
    ['People & messages', 114, 104, 379, 888],
    ['Conversation', 509, 104, 904, 888],
  ],
  '/reports': [['Report library', 114, 228, 379, 764]],
  '/trips?view=console': [
    ['Trip overview', 114, 220, 410, 772],
    ['Rider manifest', 536, 220, 430, 772],
    ['Current assignment', 978, 220, 435, 772],
  ],
};
const allRoutes = {
  '/': 'Live operations',
  '/trips': 'Dispatch',
  '/trips?view=console': 'Trip console',
  '/network': 'Routes & stops',
  '/fleet': 'Fleets & vehicles',
  '/drivers': 'Drivers & readiness',
  '/riders': 'Riders & accounts',
  '/standby': 'Riders & accounts',
  '/support': 'Support command',
  '/reports': 'Reports & analytics',
  '/platform': 'Platform settings',
  '/profile': 'Profile & account',
  '/people': 'People & messages',
  '/audit': 'Audit log & roles',
  '/payments': 'Payments & subscriptions',
};
const differences = [];
async function checkProfileTiles(page, label) {
  const tiles = await page.locator('.rk-profile-content').evaluate((column) => {
    const limit = column.closest('main').getBoundingClientRect().bottom;
    return Array.from(column.children, (panel) => {
      const { height, bottom } = panel.getBoundingClientRect();
      return {
        height,
        inView: bottom <= limit + 1,
        overflow: panel.scrollHeight - panel.clientHeight,
      };
    });
  });
  assert.equal(tiles.length, 2, label + ' shows both profile tiles');
  assert.ok(Math.abs(tiles[0].height - tiles[1].height) <= 1, label + ' equal tile heights');
  assert.ok(
    tiles.every((tile) => tile.overflow === 0),
    label + ' no inner scrollbars',
  );
  assert.ok(tiles[1].inView, label + ' account controls in view');
}

async function checkDispatchScroll(page, label) {
  const panel = page.getByRole('main', { name: 'Dispatch' });
  const state = await panel.evaluate((main) => {
    const workspace = main.parentElement;
    const header = workspace.querySelector('header');
    const bounds = () => [workspace, header, main].map((el) => el.getBoundingClientRect().toJSON());
    const before = bounds();
    main.scrollTop = main.scrollHeight;
    return {
      before,
      after: bounds(),
      scrolled: main.scrollTop,
      maxScroll: main.scrollHeight - main.clientHeight,
      documentHeight: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
    };
  });
  const [frame, header, content] = state.before;
  assert.ok(header.bottom < content.top && content.bottom < frame.bottom, label + ' panel insets');
  assert.ok(state.documentHeight <= state.viewport, label + ' outer page must stay fixed');
  assert.ok(state.scrolled > 0, label + ' departure board must be reachable');
  assert.equal(state.scrolled, state.maxScroll, label + ' scroll to the end of the board');
  assert.deepEqual(state.after, state.before, label + ' only the contents should move');
}

const metric = async (locator, spec, label) => {
  const measured = await locator.boundingBox();
  assert.ok(measured, label + ' must be visible');
  for (const [index, property] of ['x', 'y', 'width', 'height'].entries()) {
    if (Math.abs(measured[property] - spec[index]) > 2)
      differences.push(
        label +
          ' ' +
          property +
          ' measured ' +
          measured[property] +
          ' px, expected ' +
          spec[index] +
          ' ±2',
      );
  }
};
try {
  browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME || undefined,
    headless: true,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1024 },
    colorScheme: 'light',
  });
  const setupNetwork = (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/bootstrap')
      return route.fulfill({ status: 503, body: 'Offline reference map test' });
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin)
      return route.abort();
    return route.continue();
  };
  await page.route('**/*', setupNetwork);
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 1440, height: 1024 });
    await page.goto(origin + '/#/drivers');
    await page
      .getByRole('heading', { name: 'Drivers & readiness', level: 1, exact: true })
      .waitFor();
    const appearance = page.getByRole('button', { name: 'Switch to ' + theme + ' appearance' });
    if (await appearance.count()) await appearance.click();
    await page
      .locator('[data-theme="' + theme + '"]')
      .first()
      .waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const [path, panels] of Object.entries(geometry)) {
      await page.goto(origin + '/#' + path);
      const first = page.getByRole('region', { name: panels[0][0], exact: true });
      await first.waitFor();
      await metric(page.getByRole('banner'), [112, 25, 1303, 63], theme + ' ' + path + ' header');
      await metric(
        page.locator('header.rk-command .rk-command-search'),
        [499, 35, 551, 41],
        theme + ' ' + path + ' header search',
      );
      if (path === '/support') {
        const unavailable = page.getByRole('region', { name: 'Support cases are unavailable' });
        await unavailable.getByRole('button', { name: 'Back to queue' }).click();
      }
      if (path === '/reports') {
        const schemes = await page
          .locator('main input[type="date"]')
          .evaluateAll((fields) => fields.map((field) => getComputedStyle(field).colorScheme));
        assert.deepEqual(schemes, [theme, theme], 'Report date picker icons follow the app theme');
        const reportBounds = theme === 'light' ? [509, 228, 888, 764] : [508, 224, 888, 764];
        await metric(
          page.getByRole('region', { name: 'Network performance', exact: true }),
          reportBounds,
          theme + ' report detail',
        );
      }
      for (const [label, ...rect] of panels)
        await metric(
          page.getByRole('region', { name: label, exact: true }),
          rect,
          theme + ' ' + path + ' ' + label,
        );
      if (path === '/profile') await checkProfileTiles(page, theme + ' ' + path);
    }
    await page.goto(origin + '/#/access');
    await page.getByRole('heading', { name: 'Sign in to Routekeeper HQ', exact: true }).waitFor();
    await metric(page.locator('.rk-access-canvas'), [15, 15, 1408, 992], theme + ' sign-in frame');
    // HQ follows the secure access bar even when it has fewer controls.
    await metric(page.locator('.rk-access-header'), [44, 41, 1353, 81], theme + ' sign-in header');
    const bar = await page.locator('.rk-access-bar').boundingBox();
    assert.ok(bar);
    await metric(
      page.locator('.rk-access-hq'),
      [bar.x - 12 - 81, 41, 81, 81],
      theme + ' sign-in HQ badge',
    );
    for (const [width, height] of [
      [1366, 768],
      [1440, 900],
      [1920, 1080],
      [2560, 1440],
    ]) {
      await page.setViewportSize({ width, height });
      for (const [path, heading] of Object.entries(allRoutes)) {
        await page.goto(origin + '/#' + path);
        await page.getByRole('heading', { name: heading, level: 1, exact: true }).waitFor();
        const label = theme + ' ' + path + ' at ' + width + '×' + height;
        if (path !== '/profile') {
          const active = page.locator('.rk-rail-link[aria-current="page"]');
          const fill = await active.evaluate((link) => ({
            background: getComputedStyle(link).backgroundColor,
            curve: getComputedStyle(link, '::before').backgroundImage,
          }));
          assert.notEqual(fill.background, 'rgba(0, 0, 0, 0)', label + ' selection fill');
          assert.notEqual(fill.curve, 'none', label + ' selection curve');
        }
        if (path === '/standby') {
          const applications = page.getByRole('region', { name: 'Waitlist & offers' });
          const next = applications.getByRole('button', { name: 'Next page' });
          await next.waitFor();
          // Even the empty queue used to clip its footer inside a flex child.
          const reachable = await next.evaluate((button) => {
            const pane = button.closest('.rk-directory-panel');
            const card = button.closest('.panel');
            pane.scrollTop = pane.scrollHeight;
            const rect = button.getBoundingClientRect();
            return [card, pane].every((parent) => {
              const bounds = parent.getBoundingClientRect();
              return (
                rect.top >= bounds.top && rect.bottom <= bounds.bottom && rect.right <= bounds.right
              );
            });
          });
          assert.ok(reachable, label + ' page controls must stay inside the scrollable panel');
        }
        if (path === '/trips') await checkDispatchScroll(page, label);
        if (path === '/profile') await checkProfileTiles(page, label);
        if (path === '/trips?view=console') {
          assert.equal(
            await page.locator('.rk-console-page').evaluate((el) => el.scrollTop),
            0,
            label,
          );
        }
        const size = await page.evaluate(() => ({
          client: document.documentElement.clientWidth,
          content: document.documentElement.scrollWidth,
        }));
        assert.ok(
          size.content <= size.client,
          theme + ' ' + path + ' overflows at ' + width + '×' + height,
        );
      }
    }
  }
  await checkCompanionWorkspaces(browser, origin, geometry, setupNetwork);
  assert.equal(differences.length, 0, differences.join('\n'));
  console.log(
    'Both themes passed the Figma panel coordinates at 1440×1024 and the 15 workspace overflow checks at four desktop sizes.',
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
