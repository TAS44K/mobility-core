import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ops = fileURLToPath(new URL('../..', import.meta.url));
const out = process.env.OPS_EVIDENCE_DIR;
if (out) mkdirSync(out, { recursive: true });
const mime = {
  '.html': 'text/html',
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
async function serve(root) {
  const server = createServer(async (req, res) => {
    let path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (path !== root && !path.startsWith(root + '/')) {
      res.writeHead(404).end();
      return;
    }
    try {
      if (!(await stat(path)).isFile()) path = resolve(root, 'index.html');
    } catch {
      path = resolve(root, 'index.html');
    }
    res.setHeader('Content-Type', mime[extname(path)] ?? 'application/octet-stream');
    res.end(await readFile(path));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: 'http://127.0.0.1:' + server.address().port, server };
}
const actual = await serve(resolve(ops, 'dist')),
  visual = await serve(resolve(ops, 'review/dist'));
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.OPS_TEST_CHROME,
});
const summary = [];
function gate() {
  let open;
  const wait = new Promise((r) => (open = r));
  return { wait, open };
}
async function measure(page, sel, expected, theme) {
  const node = page.locator(sel).first();
  await node.waitFor({ state: 'visible' });
  const result = await node.evaluate((n) => ({
    text: n.innerText.trim(),
    background: getComputedStyle(n).backgroundColor,
    ink: getComputedStyle(n).color,
    marks: n.querySelectorAll('svg rect').length,
    iconWidth: n.querySelector('svg').getBoundingClientRect().width,
    role: n.getAttribute('role'),
  }));
  assert.equal(result.text, expected);
  assert.equal(result.marks, 12);
  assert.equal(result.iconWidth, 80);
  assert.equal(result.role, 'status');
  assert.equal(result.background, theme === 'dark' ? 'rgb(45, 40, 57)' : 'rgb(244, 239, 227)');
  assert.equal(result.ink, theme === 'dark' ? 'rgb(209, 200, 216)' : 'rgb(107, 99, 110)');
  return result;
}
try {
  for (const theme of ['light', 'dark'])
    for (const [surface, host] of [
      ['app', actual.url],
      ['visual', visual.url],
    ]) {
      const c = await browser.newContext({ viewport: { width: 1440, height: 1024 } });
      await c.addInitScript((t) => {
        localStorage.setItem('trotxi-ops-appearance', t);
        sessionStorage.setItem('trotxi.ops.refresh', 'disposable-opening-check');
      }, theme);
      let moduleGate = gate(),
        authGate = gate();
      await c.route('**/*', async (r) => {
        const url = new URL(r.request().url());
        if (url.origin === host) {
          if (
            (surface === 'visual' && url.pathname.startsWith('/ops-package-')) ||
            (surface === 'app' &&
              url.pathname.startsWith('/assets/index-') &&
              url.pathname.endsWith('.js'))
          )
            await moduleGate.wait;
          return r.continue();
        }
        if (
          surface === 'app' &&
          url.origin === 'http://127.0.0.1:4186' &&
          url.pathname === '/v1/auth/refresh'
        ) {
          await authGate.wait;
          return r.fulfill({
            status: 401,
            json: { error: { code: 'unauthenticated', message: 'Sign in to continue.' } },
          });
        }
        return r.abort();
      });
      const page = await c.newPage();
      page.setDefaultTimeout(8500);
      for (const stage of ['first load', 'refresh']) {
        moduleGate = gate();
        authGate = gate();
        if (stage === 'first load') await page.goto(host, { waitUntil: 'commit' });
        else await page.reload({ waitUntil: 'commit' });
        const selector = surface === 'visual' ? '#ops-start' : '.ops-opening';
        const opening = await measure(page, selector, 'Loading Routekeeper HQ…', theme);
        if (out && stage === 'refresh')
          await page.screenshot({ path: resolve(out, `${surface}-${theme}.png`) });
        moduleGate.open();
        if (surface === 'app') {
          await page.waitForFunction(
            () => !!document.querySelector('.ops-opening:not(:has(.ops-opening-name))'),
          );
          await measure(page, '.ops-opening', 'Loading Routekeeper HQ…', theme);
          authGate.open();
          await page.getByRole('heading', { name: 'Sign in to Routekeeper HQ' }).waitFor();
        } else await page.locator('#ops-start').waitFor({ state: 'detached' });
        summary.push({ surface, theme, stage, ...opening });
      }
      moduleGate.open();
      authGate.open();
      await c.close();
    }
  if (out)
    writeFileSync(resolve(out, 'opening-measurements.json'), JSON.stringify(summary, null, 2));
  console.log(
    'Verified first load and refresh in light and dark on both surfaces:',
    summary.length,
  );
} finally {
  await browser.close();
  actual.server.close();
  visual.server.close();
}
