import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const labels = ['Stop markers', 'Vehicle markers', 'Place labels'];
const smallScreens = [
  [320, 568],
  [390, 844],
  [844, 390],
  [768, 1024],
  [834, 1194],
  [1194, 834],
];

export async function checkRouteMapLayers(page, appearance, touch = false) {
  const trigger = page.getByRole('button', { name: 'Map layers', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Map layers', exact: true });
  const summary = page.getByRole('status', { name: 'Visible map layers' });
  await summary
    .filter({ hasText: 'Stop markers shown: 8. Vehicle markers shown: 2. Place labels shown' })
    .waitFor({ state: 'attached' });
  const workspace = page.getByRole('region', { name: 'Route network · live' });
  const direction = workspace.getByRole('combobox', { name: 'Map direction' });
  assert.equal(await direction.inputValue(), 'outbound');
  const writes = [];
  const record = (req) => {
    if (new URL(req.url()).pathname.startsWith('/v1/ops/') && req.method() !== 'GET')
      writes.push(req.method());
  };
  page.on('request', record);
  const act = (target) => (touch ? target.tap() : target.click());
  try {
    await direction.selectOption('');
    await summary
      .filter({ hasText: 'Stop markers shown: 3. Vehicle markers shown: 2' })
      .waitFor({ state: 'attached' });
    await direction.selectOption('outbound');
    await summary
      .filter({ hasText: 'Stop markers shown: 8. Vehicle markers shown: 2' })
      .waitFor({ state: 'attached' });
    const expand = workspace.getByRole('button', { name: 'Expand map' });
    await act(expand);
    const collapse = workspace.getByRole('button', { name: 'Collapse map' });
    assert.equal(await collapse.getAttribute('aria-pressed'), 'true');
    await act(collapse);
    assert.equal(await expand.getAttribute('aria-pressed'), 'false');
    for (const [width, height] of touch ? smallScreens : [[1440, 1024]]) {
      await page.setViewportSize({ width, height });
      await act(trigger);
      await dialog.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const measure = await dialog.evaluate((el) => {
        const rect = (node) => {
          const r = node.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height];
        };
        const rows = [...el.querySelectorAll('[role="switch"]')];
        const fits = rows.every((row) => {
          const caption = row.querySelector('.rk-route-layer-description').getBoundingClientRect();
          const badge = row.querySelector('.rk-route-layer-badge').getBoundingClientRect();
          const r = row.getBoundingClientRect();
          return (
            caption.right + 4 <= badge.left && caption.bottom <= r.bottom && badge.right <= r.right
          );
        });
        const body = el.querySelector('section');
        const footer = el.querySelector('footer');
        return {
          dialog: rect(el),
          rows: rows.map(rect),
          badge: rect(rows[0].querySelector('.rk-route-layer-badge')),
          footer: rect(footer),
          close: rect(el.querySelector(':scope > button')),
          fits,
          overflow: body.scrollWidth - body.clientWidth,
          background: getComputedStyle(el).backgroundColor,
          docWidth: document.documentElement.scrollWidth,
          footerFits: footer.getBoundingClientRect().bottom <= innerHeight,
        };
      });
      assert.ok(measure.fits && measure.footerFits && measure.overflow <= 1);
      assert.ok(measure.docWidth <= width + 1 && measure.dialog[0] >= 0 && measure.dialog[1] >= 0);
      assert.equal(
        measure.background,
        appearance === 'light' ? 'rgb(245, 235, 219)' : 'rgb(31, 26, 38)',
      );
      if (touch) {
        assert.ok(measure.close[2] >= 44 && measure.close[3] >= 44 && measure.footer[3] >= 44);
        assert.ok(measure.rows.every((r) => r[2] >= 44 && r[3] >= 44));
      } else {
        assert.deepEqual(measure.dialog, [380, 243.5, 680, 537]);
        assert.deepEqual(measure.rows, [
          [408, 353.5, 610, 75],
          [408, 442.5, 610, 75],
          [408, 531.5, 610, 75],
        ]);
        assert.deepEqual(measure.footer, [408, 710.5, 624, 42]);
        assert.deepEqual(measure.badge, [942, 376, 60, 36]);
      }
      if (process.env.OPS_EVIDENCE_DIR && [1440, 390, 834].includes(width)) {
        await dialog.screenshot({
          path: join(process.env.OPS_EVIDENCE_DIR, appearance + '-layers-' + width + '.png'),
        });
      }
      const switches = labels.map((name) => dialog.getByRole('switch', { name, exact: true }));
      for (const toggle of switches) {
        assert.equal(await toggle.getAttribute('aria-checked'), 'true');
        await act(toggle);
        assert.equal(await toggle.getAttribute('aria-checked'), 'false');
      }
      await act(dialog.getByRole('button', { name: 'Done', exact: true }));
      await dialog.waitFor({ state: 'hidden' });
      assert.match(
        await summary.textContent(),
        /Stop markers hidden. Vehicle markers hidden. Place labels hidden/,
      );
      assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
      await act(trigger);
      for (const toggle of switches)
        assert.equal(await toggle.getAttribute('aria-checked'), 'false');
      await act(dialog.getByRole('button', { name: 'Show all layers' }));
      assert.equal(await dialog.isVisible(), true);
      for (const toggle of switches)
        assert.equal(await toggle.getAttribute('aria-checked'), 'true');
      if (!touch) await dialog.press('Escape');
      else await act(dialog.getByRole('button', { name: 'Close map layers' }));
      await dialog.waitFor({ state: 'hidden' });
      assert.match(
        await summary.textContent(),
        /Stop markers shown: 8. Vehicle markers shown: 2. Place labels shown/,
      );
      console.log(appearance, width + '×' + height, 'route map layers', JSON.stringify(measure));
    }
    if (!touch) await inspectRenderedMap(page, appearance, dialog, trigger);
  } finally {
    page.off('request', record);
  }
  assert.deepEqual(writes, []);
}

async function inspectRenderedMap(page, appearance, dialog, trigger) {
  const canvas = page
    .getByRole('region', { name: 'Route network · live' })
    .locator('canvas.maplibregl-canvas');
  await canvas.waitFor({ state: 'visible' });
  const capture = async (name, ready) => {
    const until = Date.now() + 10000;
    let result;
    let previous;
    let stable = false;
    do {
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      const png = await canvas.screenshot({ timeout: 10000 });
      const measured = await page.evaluate(async (data) => {
        const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const surface = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = surface.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const rgba = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
        let stops = 0,
          vehicles = 0;
        for (let n = 0; n < rgba.length; n += 4) {
          const near = (r, g, b) =>
            Math.abs(rgba[n] - r) <= 2 &&
            Math.abs(rgba[n + 1] - g) <= 2 &&
            Math.abs(rgba[n + 2] - b) <= 2;
          if (near(102, 82, 124)) stops++;
          if (near(61, 103, 81)) vehicles++;
        }
        bitmap.close();
        return { stops, vehicles };
      }, png.toString('base64'));
      result = { ...measured, png };
      stable = ready(result) && previous?.equals(png);
      if (stable) break;
      previous = png;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < until);
    if (process.env.OPS_EVIDENCE_DIR)
      await writeFile(
        join(process.env.OPS_EVIDENCE_DIR, appearance + '-map-' + name + '.png'),
        result.png,
      );
    console.log(
      appearance,
      'rendered map',
      name,
      result.stops,
      'stop-colour pixels',
      result.vehicles,
      'vehicle-colour pixels',
    );
    assert.ok(stable && ready(result), 'Map pixels did not reach ' + name + ' appearance');
    return result;
  };
  const flip = async (name) => {
    await trigger.click();
    await dialog.getByRole('switch', { name, exact: true }).click();
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  };
  const all = await capture('all', (r) => r.stops > 30 && r.vehicles > 30);
  await flip('Stop markers');
  await capture('vehicles', (r) => r.stops < all.stops / 3 && r.vehicles > 30);
  await flip('Vehicle markers');
  await capture('none', (r) => r.stops < all.stops / 3 && r.vehicles < all.vehicles / 3);
  await flip('Stop markers');
  await capture('stops', (r) => r.stops > 30 && r.vehicles < all.vehicles / 3);
  await trigger.click();
  await dialog.getByRole('button', { name: 'Show all layers' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const restored = await capture('restored', (r) => r.stops > 30 && r.vehicles > 30);
  await flip('Place labels');
  const without = await capture('without-place-names', (r) => r.stops > 30 && r.vehicles > 30);
  await flip('Place labels');
  const namesBack = await capture('place-names-restored', (r) => r.stops > 30 && r.vehicles > 30);
  const differences = await page.evaluate(
    async (variants) => {
      const images = await Promise.all(
        variants.map(async (encoded) => {
          const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
          return createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        }),
      );
      const width = images[0].width,
        height = images[0].height;
      const context = new OffscreenCanvas(width, height).getContext('2d');
      const pixels = images.map((image) => {
        context.drawImage(image, 0, 0);
        image.close();
        // Ignore the map controls, edge treatment and attribution.
        return context.getImageData(12, 62, width - 24, height - 92).data;
      });
      return pixels.slice(1).map((image) => {
        let changed = 0;
        for (let i = 0; i < image.length; i += 4)
          if (
            Math.max(
              Math.abs(pixels[0][i] - image[i]),
              Math.abs(pixels[0][i + 1] - image[i + 1]),
              Math.abs(pixels[0][i + 2] - image[i + 2]),
            ) > 12
          )
            changed++;
        return changed;
      });
    },
    [restored, without, namesBack].map((result) => result.png.toString('base64')),
  );
  console.log(appearance, 'place-name changed pixels, hidden then restored:', ...differences);
  assert.ok(
    differences[0] > 32 && differences[1] < differences[0] / 3,
    'Place names must disappear and return on the rendered map',
  );
}
