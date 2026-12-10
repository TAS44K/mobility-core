import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';

export async function checkDraftMapOpening(page, editor, open, touch) {
  // Hold only the lazy renderer on this local test page. Other resources use the normal fixture.
  const assets = await readdir(new URL('../../dist/assets/', import.meta.url));
  const renderer =
    assets.find((file) => /^InteractiveMap-[\w-]+\.js$/.test(file)) ??
    assets.find((file) => /^LiveMap-[\w-]+\.js$/.test(file));
  assert.ok(renderer, 'Missing built map renderer');
  const modules = '**/assets/' + renderer;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const handler = async (route) => {
    await gate;
    await route.fallback();
  };
  await page.route(modules, handler);
  const read = () =>
    editor.evaluate(async (el) => {
      const locate = () =>
        [
          el,
          el.querySelector('.route-draft-map'),
          ...[...el.querySelectorAll('button')].filter((button) =>
            ['Add to route', 'Save draft'].includes(button.textContent.trim()),
          ),
        ].map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        });
      await document.fonts.ready;
      let previous = '',
        stable = 0;
      const began = performance.now();
      while (performance.now() - began < 3500) {
        await new Promise((done) => requestAnimationFrame(done));
        const current = locate(),
          key = JSON.stringify(current);
        stable = key === previous ? stable + 1 : 0;
        if (stable >= 4) return current;
        previous = key;
      }
      throw Error('Route editing controls did not settle');
    });
  try {
    await open();
    await editor.locator('.map-loading, .rk-map-preview').first().waitFor();
    const before = await read();
    release();
    await editor.locator('.route-draft-map canvas').waitFor();
    const after = await read();
    assert.equal(before.length, 4);
    assert.equal(after.length, 4);
    const maxShift = Math.max(
      ...before.flatMap((box, i) =>
        ['x', 'y', 'width', 'height'].map((k) => Math.abs(box[k] - after[i][k])),
      ),
    );
    assert.ok(
      maxShift <= 1,
      'Loading the editor map displaced the form by ' + maxShift + ' CSS px',
    );
    for (const control of after.slice(2)) assert.ok(!touch || control.height >= 44);
    console.log(
      page.viewportSize().width,
      'px route editor delayed map',
      JSON.stringify({
        maxShift,
        mapHeight: after[1].height,
        addHeight: after[2].height,
        saveHeight: after[3].height,
      }),
    );
  } finally {
    release();
    await page.unroute(modules, handler);
  }
}
