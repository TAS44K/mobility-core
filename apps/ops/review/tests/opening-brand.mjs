import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const ops = fileURLToPath(new URL('../..', import.meta.url));
const out = process.env.OPS_EVIDENCE_DIR;
if (out) await mkdir(out, { recursive: true });

async function serve(root) {
  const server = await preview({
    root,
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
  });
  return {
    url: 'http://127.0.0.1:' + server.httpServer.address().port,
    close: () => server.close(),
  };
}

const actual = await serve(ops);
const visual = await serve(resolve(ops, 'review'));
const browser = await chromium.launch({ executablePath: process.env.OPS_TEST_CHROME });
const measurements = [];

async function checkSplash(page, theme) {
  const splash = page.getByRole('status', { name: 'Preparing Routekeeper HQ' });
  await splash.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const result = await splash.evaluate((root) => {
    const box = (s) => root.querySelector(s).getBoundingClientRect();
    const logo = box('.rk-launch-wordmark');
    const brand = box('.rk-launch-brand');
    const footer = box('.rk-launch-footer');
    const assets = ['.rk-launch-wordmark', '.rk-launch-skyline', '.rk-launch-van'].map(
      (s) => getComputedStyle(root.querySelector(s)).backgroundImage,
    );
    return {
      background: getComputedStyle(root).backgroundColor,
      width: logo.width,
      overlap: brand.bottom > footer.top,
      assets,
    };
  });
  assert.ok(result.width > 100);
  assert.equal(result.overlap, false);
  assert.equal(result.background, theme === 'dark' ? 'rgb(23, 21, 27)' : 'rgb(246, 241, 229)');
  for (const asset of result.assets) assert.ok(asset.includes('/access/' + theme + '/'));
  return result;
}
try {
  for (const [width, height] of [
    [320, 568],
    [394, 896],
    [768, 1024],
    [1440, 1024],
  ]) {
    for (const theme of ['light', 'dark']) {
      for (const [name, host] of [
        ['app', actual.url],
        ['visual', visual.url],
      ]) {
        const context = await browser.newContext({ viewport: { width, height } });
        await context.addInitScript((t) => localStorage.setItem('trotxi-ops-appearance', t), theme);
        const page = await context.newPage();
        let resume;
        const pending = new Promise((r) => {
          resume = r;
        });
        try {
          await page.route('**/assets/index-*.js', async (route) => {
            await pending;
            await route.continue();
          });
          await page.goto(host + (name === 'visual' ? '/#/access' : '/'), { waitUntil: 'commit' });
          const splash = await checkSplash(page, theme);
          if (out && name === 'app')
            await page.screenshot({ path: resolve(out, `splash-${width}-${theme}.png`) });
          resume();
          await page.getByRole('heading', { name: 'Sign in to Routekeeper HQ' }).waitFor();
          await page.evaluate(() => document.fonts.ready);
          const signedOut = await page.locator('.rk-access').evaluate((el) => {
            const visibleImages = [...el.querySelectorAll('img')].filter(
              (i) => i.getClientRects().length,
            );
            return {
              overflow: document.documentElement.scrollWidth > window.innerWidth,
              assets: visibleImages.every((i) => i.complete && i.naturalWidth > 0),
              theme: el.closest('[data-theme]').getAttribute('data-theme'),
            };
          });
          assert.equal(signedOut.overflow, false);
          assert.equal(signedOut.assets, true);
          assert.equal(signedOut.theme, theme);
          if (out && name === 'visual')
            await page.screenshot({ path: resolve(out, `sign-in-${width}-${theme}.png`) });
          await page
            .getByRole('button', {
              name: theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode',
            })
            .click();
          await page
            .getByRole('button', {
              name: theme === 'light' ? 'Switch to light mode' : 'Switch to dark mode',
            })
            .waitFor();

          measurements.push({ name, width, height, theme, splash, signedOut });
        } finally {
          resume();
          await context.close();
        }
      }
    }
  }
  if (out)
    await writeFile(
      resolve(out, 'opening-measurements.json'),
      JSON.stringify(measurements, null, 2),
    );
  console.log(
    'Verified branded splash, sign-in and appearance switching in',
    measurements.length,
    'layouts.',
  );
} finally {
  await browser.close();
  await Promise.all([actual.close(), visual.close()]);
}
