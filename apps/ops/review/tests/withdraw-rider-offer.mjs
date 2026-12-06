import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

test('OPS-RIDER-OFFER-03 previews a sample withdrawal without sending a command', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const server = await preview({
    root,
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME,
    headless: true,
  });
  t.after(() => browser.close());
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 834, height: 1194 },
    { width: 1440, height: 1024 },
  ]) {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport });
      await page.addInitScript(
        (mode) => localStorage.setItem('trotxi-ops-appearance', mode),
        theme,
      );
      const commands = [];
      page.on('request', (request) => {
        if (request.method() !== 'GET' || new URL(request.url()).pathname.startsWith('/v1/')) {
          commands.push(request.method() + ' ' + request.url());
        }
      });
      await page.goto(origin + '/#/standby-withdrawal');
      const dialog = page.getByRole('dialog', { name: 'Withdraw service offer?' });
      await dialog.getByText('Sample rider · Standby preview').waitFor();
      assert.equal(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), 0);
      await dialog.getByRole('button', { name: 'Keep offer' }).click();
      await page.getByRole('button', { name: 'Preview withdrawal' }).click();
      await dialog.getByRole('button', { name: 'Preview withdrawal' }).click();
      await page.getByRole('heading', { name: 'Offer withdrawn · Preview' }).waitFor();
      assert.deepEqual(commands, []);
      await page.close();
    }
  }
});
