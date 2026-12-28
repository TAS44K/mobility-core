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
    preview: {
      host: '127.0.0.1',
      port: 0,
      // As on staging, an inline theme script must not be needed.
      headers: {
        'Content-Security-Policy': "script-src 'self' https://accounts.google.com/gsi/client",
      },
    },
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
const landmarkPaint = {
  light: { ink: 'rgb(213, 182, 148)', opacity: 0.8, backdropOpacity: 0.8 },
  dark: { ink: 'rgb(92, 68, 95)', opacity: 0.45, backdropOpacity: 0.35 },
};

async function checkLoader(page, theme, label = 'Loading…') {
  const loader = page.getByRole('status', { name: label, exact: true });
  await loader.waitFor({ timeout: 7000 });
  const result = await loader.evaluate((root) => {
    const icon = root.querySelector('svg');
    const rect = icon.getBoundingClientRect();
    return {
      background: getComputedStyle(root).backgroundColor,
      text: root.textContent.trim(),
      strokes: icon.querySelectorAll('rect').length,
      centered:
        Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 1 &&
        Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 1,
      animated: getComputedStyle(icon.querySelector('rect')).animationName !== 'none',
      hasArtwork: Boolean(document.querySelector('.rk-launch, .rk-access')),
    };
  });
  assert.equal(result.text, '');
  assert.equal(result.hasArtwork, false);
  assert.equal(result.strokes, 12);
  assert.equal(result.centered, true);
  assert.equal(result.background, theme === 'dark' ? 'rgb(23, 21, 27)' : 'rgb(246, 241, 229)');
  assert.equal(
    result.animated,
    !(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)),
  );
  return result;
}

// Hold each distinct wait on a staff deep link. A fast local bundle can otherwise
// hide a flash of the sign-in illustration between two loading states.
async function checkSlowEntry() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => {
    localStorage.setItem('trotxi-ops-appearance', 'dark');
    sessionStorage.setItem('trotxi.ops.refresh', 'fixture');
  });
  const waits = [
    ['**/assets/App-*.js', 'Loading Routekeeper HQ…'],
    [
      '**/v1/auth/refresh',
      'Loading Routekeeper HQ…',
      {
        account: { id: 'staff', displayName: 'Test operator', role: 'admin' },
        accessToken: 'fixture',
        refreshToken: 'fixture',
      },
    ],
    [
      '**/v1/auth/passkeys',
      'Checking secure access',
      { registered: true, verified: true, passkeyCount: 1 },
    ],
    ['**/assets/Standby-*.js', 'Loading Routekeeper HQ…'],
    ['**/assets/SharedTripApp-*.js', 'Opening shared trip…'],
  ];
  const holds = waits.map(() => Promise.withResolvers());
  try {
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === actual.url ? route.continue() : route.abort(),
    );
    for (const [index, [pattern, , data]] of waits.entries()) {
      await page.route(pattern, async (route) => {
        await holds[index].promise;
        if (data) return route.fulfill({ json: { data } });
        return route.continue();
      });
    }
    for (const [index, [pattern, label]] of waits.entries()) {
      const request = page.waitForRequest(pattern, { timeout: 10000 });
      if (index === 0) await page.goto(actual.url + '/standby', { waitUntil: 'commit' });
      else if (label === 'Opening shared trip…')
        await page.goto(actual.url + '/shared-trip', { waitUntil: 'commit' });
      else holds[index - 1].resolve();
      await request;
      await checkLoader(page, 'dark', label);
    }
  } finally {
    for (const hold of holds) hold.resolve();
    await page.close();
  }
}

async function checkSplash(page, theme) {
  const splash = page.getByRole('status', { name: 'Preparing Routekeeper HQ' });
  await splash.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const result = await splash.evaluate(async (root) => {
    const box = (s) => root.querySelector(s).getBoundingClientRect();
    const logo = box('.rk-launch-wordmark');
    const brand = box('.rk-launch-brand');
    const footer = box('.rk-launch-footer');
    const badges = box('.rk-launch-badges');
    const headline = box('h1');
    const skyline = getComputedStyle(root.querySelector('.rk-launch-skyline'));
    const skylineBox = box('.rk-launch-skyline');
    const vanBox = box('.rk-launch-van');
    const assets = [
      getComputedStyle(root.querySelector('.rk-launch-wordmark')).backgroundImage,
      skyline.maskImage,
      getComputedStyle(root.querySelector('.rk-launch-van')).backgroundImage,
    ];
    const [, skylineRatio] = await Promise.all(
      assets.map(async (asset) => {
        const image = new Image();
        image.src = asset.match(/^url\("(.+)"\)$/)[1];
        await image.decode();
        return image.naturalWidth / image.naturalHeight;
      }),
    );
    const [, maskHeight] = skyline.maskSize.split(' ');
    const skylineHeight =
      skyline.maskSize === 'contain'
        ? Math.min(skylineBox.height, skylineBox.width / skylineRatio)
        : parseFloat(maskHeight) * (maskHeight.endsWith('%') ? skylineBox.height / 100 : 1);
    return {
      background: getComputedStyle(root).backgroundColor,
      skylineInk: skyline.backgroundColor,
      skylineOpacity: Number(skyline.opacity),
      artworkSize: [skylineHeight * skylineRatio, skylineHeight, vanBox.width, vanBox.height],
      width: logo.width,
      top: logo.top,
      overlap: brand.bottom > footer.top,
      gaps: [
        badges.top - logo.bottom,
        headline.top - badges.bottom,
        box('p').top - headline.bottom,
      ],
      assets,
    };
  });
  assert.ok(result.width > 100);
  assert.ok(result.top >= 0);
  assert.equal(result.overlap, false);
  const { width, height } = page.viewportSize();
  if (width <= 650 || (width <= 950 && height <= 480 && width > height)) {
    assert.ok(result.gaps.every((gap, i) => gap >= [12, 16, 8][i] - 0.1));
  }
  assert.equal(result.background, theme === 'dark' ? 'rgb(23, 21, 27)' : 'rgb(246, 241, 229)');
  assert.equal(result.skylineInk, landmarkPaint[theme].ink);
  assert.equal(result.skylineOpacity, landmarkPaint[theme].opacity);
  for (const asset of result.assets) assert.ok(asset.includes('/access/' + theme + '/'));
  return result;
}

async function checkSignInAlignment(formLocator, device) {
  const result = await formLocator.evaluate((form, device) => {
    const lines = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return Array.from(range.getClientRects());
    };
    const action = form.querySelector('.rk-access-continue') ?? form.querySelector('.auth-actions');
    const button = action.getBoundingClientRect();
    const intro = form.querySelector('.rk-access-intro');
    const leftOffsets = [...intro.children].flatMap((node) =>
      lines(node).map((line) => line.left - button.left),
    );
    const supportingOffsets = [...form.querySelectorAll('.auth-note, .rk-access-help')].flatMap(
      (node) =>
        lines(node).map((line) =>
          device === 'tablet'
            ? line.left - button.left
            : (line.left + line.right - button.left - button.right) / 2,
        ),
    );
    const scene = form.parentElement.querySelector('.rk-access-story');
    const road = scene.querySelector('.rk-access-vehicle');
    const roadRect = road.getBoundingClientRect();
    const roadStart = roadRect.left + parseFloat(getComputedStyle(road, '::before').left);
    const endCapRight = roadRect.right - parseFloat(getComputedStyle(road, '::after').right);
    const caption = lines(scene.querySelector('.rk-access-trust')).at(-1);
    const startOverhang = caption.left - roadStart;
    const { left, width } = scene.getBoundingClientRect();
    const van = scene.querySelector('.rk-access-van').getBoundingClientRect();
    const expectedRight = {
      phone: caption.right,
      tablet: left + 0.19 * width + Math.min(188, Math.max(120, 0.38 * width)),
      desktop: caption.right + startOverhang,
    }[device];
    return {
      leftOffsets,
      supportingOffsets,
      startOverhang,
      endOverhang: endCapRight - caption.right,
      vanOffset:
        device === 'desktop'
          ? (van.left + van.right - roadStart - endCapRight) / 2
          : van.left - left - 0.19 * width,
      endCapOffset: endCapRight - expectedRight,
    };
  }, device);
  if (device === 'desktop') assert.ok(result.startOverhang >= -1, JSON.stringify(result));
  const offsets = [
    ...result.leftOffsets,
    ...result.supportingOffsets,
    result.endCapOffset,
    result.vanOffset,
  ];
  assert.ok(
    offsets.every((offset) => Math.abs(offset) <= 1),
    JSON.stringify({ device, result }),
  );
  return result;
}

async function checkRailLogo(page) {
  await page.goto(visual.url + '/#/standby');
  const home = page.getByRole('link', { name: 'Trotxi operations home' });
  const mark = await home.evaluate(async (link) => {
    const img = link.querySelector('img');
    await img.decode();
    const box = img.getBoundingClientRect();
    const rail = link.getBoundingClientRect();
    return {
      radius: getComputedStyle(img).borderRadius,
      width: box.width,
      height: box.height,
      offsetX: (box.left + box.right - rail.left - rail.right) / 2,
      offsetY: (box.top + box.bottom - rail.top - rail.bottom) / 2,
      clearance: rail.bottom - box.bottom,
    };
  });
  // Keep the round backing off the SVG itself so the arrow and stem stay intact.
  assert.equal(mark.radius, '0px');
  assert.equal(mark.width, 30);
  assert.ok(mark.height > 31 && mark.height <= 32, JSON.stringify(mark));
  assert.ok(Math.abs(mark.offsetX) < 1 && Math.abs(mark.offsetY) < 1, JSON.stringify(mark));
  assert.ok(mark.clearance >= 10, JSON.stringify(mark));
}

try {
  await checkSlowEntry();
  for (const [width, height, device] of [
    [320, 568, 'phone'],
    [394, 896, 'phone'],
    [568, 320, 'phone'],
    [896, 414, 'phone'],
    [650, 844, 'phone'],
    [651, 844, 'tablet'],
    [768, 1024, 'tablet'],
    [850, 900, 'tablet'],
    [851, 900, 'desktop'],
    [1366, 768, 'desktop'],
    [1440, 1024, 'desktop'],
  ]) {
    for (const theme of ['light', 'dark']) {
      // Splash art is still available on its dedicated design review route.
      const preview = await browser.newPage({ viewport: { width, height } });
      await preview.addInitScript((t) => localStorage.setItem('trotxi-ops-appearance', t), theme);
      await preview.goto(visual.url + '/review/access/live/splash.html');
      const splash = await checkSplash(preview, theme);
      if (out) await preview.screenshot({ path: resolve(out, `splash-${width}-${theme}.png`) });
      if (device === 'desktop') await checkRailLogo(preview);
      await preview.close();
      for (const [name, host] of [
        ['app', actual.url],
        ['visual', visual.url],
      ]) {
        const context = await browser.newContext({
          viewport: { width, height },
          reducedMotion: width === 320 ? 'reduce' : 'no-preference',
        });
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
          const loader = await checkLoader(page, theme);
          if (out && name === 'app')
            await page.screenshot({ path: resolve(out, `loading-${width}-${theme}.png`) });
          resume();
          await page.getByRole('heading', { name: 'Sign in to Routekeeper HQ' }).waitFor();
          await page.evaluate(() => document.fonts.ready);
          const signedOut = await page.locator('.rk-access').evaluate((el) => {
            const rect = (s) => el.querySelector(s).getBoundingClientRect();
            const story = rect('.rk-access-story');
            const form = rect('.rk-access-form');
            const van = rect('.rk-access-van');
            const storyCopy = rect('.rk-access-story-copy');
            const compact = matchMedia(
              '(max-width: 850px), (max-width: 950px) and (max-height: 480px) and (orientation: landscape)',
            ).matches;
            const visibleImages = [...el.querySelectorAll('img')].filter(
              (i) => i.getClientRects().length,
            );
            const landmarks = getComputedStyle(
              el.querySelector('.rk-access-landmarks'),
              '::before',
            );
            const atmosphere = getComputedStyle(
              el.querySelector('.rk-access-atmosphere'),
              '::before',
            );
            return {
              overflow: document.documentElement.scrollWidth > window.innerWidth,
              assets: visibleImages.every((i) => i.complete && i.naturalWidth > 0),
              theme: el.closest('[data-theme]').getAttribute('data-theme'),
              landmarks: landmarks.maskImage,
              landmarkInks: [landmarks.backgroundColor, atmosphere.backgroundColor],
              landmarkOpacities: [Number(landmarks.opacity), Number(atmosphere.opacity)],
              backdropMask: getComputedStyle(el.querySelector('.rk-access-atmosphere')).maskImage,
              artworkSize: [
                parseFloat(landmarks.width),
                parseFloat(landmarks.height),
                van.width,
                van.height,
              ],
              artClearOfForm: compact ? story.top >= form.bottom - 1 : story.right <= form.left,
              vanInScene:
                van.width > 0 &&
                van.left >= story.left &&
                van.right <= story.right &&
                van.top >= Math.max(story.top, storyCopy.bottom) &&
                van.bottom <= story.bottom,
            };
          });
          assert.equal(signedOut.overflow, false);
          assert.equal(signedOut.assets, true);
          assert.equal(signedOut.theme, theme);
          assert.ok(signedOut.landmarks.includes('/access/' + theme + '/'));
          assert.ok(signedOut.landmarkInks.every((ink) => ink === splash.skylineInk));
          assert.deepEqual(signedOut.landmarkOpacities, [
            splash.skylineOpacity,
            landmarkPaint[theme].backdropOpacity,
          ]);
          if (theme === 'light') assert.equal(signedOut.backdropMask, 'none');
          if (device === 'phone') {
            assert.ok(
              signedOut.artworkSize.every(
                (size, i) => Math.abs(size - splash.artworkSize[i]) < 0.1,
              ),
              JSON.stringify({
                width,
                height,
                theme,
                splash: splash.artworkSize,
                signIn: signedOut.artworkSize,
              }),
            );
          }
          assert.ok(signedOut.artClearOfForm && signedOut.vanInScene);
          const alignment = await checkSignInAlignment(page.locator('.rk-access-sign-in'), device);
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

          measurements.push({
            name,
            width,
            height,
            device,
            theme,
            loader,
            splash,
            signedOut,
            alignment,
          });
        } finally {
          resume();
          await context.close();
        }
      }
    }
  }
  // The gallery scales an iframe. Its selected device controls the design even on a different host screen.
  const gallery = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  await gallery.goto(visual.url + '/review/access/phone/sign-in.html');
  for (const device of ['phone', 'desktop']) {
    if (device === 'desktop') {
      await gallery.setViewportSize({ width: 394, height: 896 });
      await gallery.getByLabel('Device').selectOption('desktop');
      await gallery.waitForURL('**/desktop/sign-in.html');
    }
    const form = gallery.frameLocator('iframe').locator('.rk-access-sign-in');
    await form.waitFor();
    await form.evaluate(() => document.fonts.ready);
    await checkSignInAlignment(form, device);
  }
  await gallery.getByRole('link', { name: 'Splash', exact: true }).click();
  await gallery.waitForURL('**/desktop/splash.html');
  await gallery.getByLabel('Device').selectOption('phone');
  await gallery.waitForURL('**/phone/splash.html');
  assert.equal(
    await gallery.getByRole('link', { name: 'Open full screen' }).getAttribute('href'),
    '/review/access/live/splash.html',
  );
  // A stale or unsupported device option can only select a supported preview.
  await gallery
    .getByLabel('Device')
    .evaluate((select) => select.add(new Option('Tablet', 'tablet')));
  await gallery.getByLabel('Device').selectOption('tablet');
  await gallery.waitForURL('**/desktop/splash.html');
  await gallery
    .frameLocator('iframe')
    .getByRole('status', { name: 'Preparing Routekeeper HQ' })
    .waitFor();
  await gallery.close();
  if (out)
    await writeFile(
      resolve(out, 'opening-measurements.json'),
      JSON.stringify(measurements, null, 2),
    );
  console.log(
    'Verified spinner-only loads, splash gallery, sign-in and appearance switching in',
    measurements.length,
    'layouts.',
  );
} finally {
  await browser.close();
  await Promise.all([actual.close(), visual.close()]);
}
