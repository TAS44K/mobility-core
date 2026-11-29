import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// Exercise the compiled application in an isolated browser. The public geography
// fallback remains available when both the operational API and remote tiles are offline.
const server = await preview({
  configFile: 'review/vite.config.ts',
  preview: { host: '127.0.0.1', port: 0 },
});
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
const geometry = {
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
const metric = async (locator, spec, label) => {
  const rect = await locator.boundingBox();
  assert.ok(rect, label + ' must be visible');
  for (const [i, key] of ['x', 'y', 'width', 'height'].entries())
    assert.ok(
      Math.abs(rect[key] - spec[i]) <= 2,
      label + ' ' + key + ' measured ' + rect[key] + ' px; expected ' + spec[i] + ' ±2',
    );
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
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/bootstrap')
      return route.fulfill({ status: 503, body: 'Offline reference map test' });
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin)
      return route.abort();
    return route.continue();
  });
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
      for (const [label, ...rect] of panels)
        await metric(
          page.getByRole('region', { name: label, exact: true }),
          rect,
          theme + ' ' + path + ' ' + label,
        );
    }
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
  console.log(
    'Both themes passed the Figma panel coordinates at 1440×1024 and the 15 workspace overflow checks at four desktop sizes.',
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
