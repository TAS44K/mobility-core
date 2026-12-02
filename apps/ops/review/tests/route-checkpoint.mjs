import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { checkDraftMapOpening } from './route-editor-load.mjs';
import { join } from 'node:path';

export async function checkEditableDraft(page, origin, theme, touch = false) {
  // Only this page simulates an interrupted response after committing its checkpoint.
  // All remaining ops traffic is intercepted by the same regular-app fixture.
  let committed = null;
  let key = null;
  let writes = 0;
  const drafts = new Map();
  await page.route('**/v1/ops/route-patterns/*/working-draft', async (route) => {
    const req = route.request();
    const patternId = new URL(req.url()).pathname.split('/').at(-2);
    const empty = { patternId, revision: 0, savedAt: null, draft: null };
    if (req.method() === 'GET')
      return route.fulfill({ json: { data: drafts.get(patternId) ?? empty } });
    assert.equal(req.method(), 'POST');
    assert.equal(patternId, 'return');
    const body = req.postDataJSON(),
      token = req.headers()['idempotency-key'];
    if (body.expectedRevision === 1) {
      assert.deepEqual(body.draft.stopIds, committed.draft.stopIds);
      const old = committed.draft.camera,
        view = body.draft.camera;
      assert.ok(view);
      for (const [a, b] of [
        [old.zoom, view.zoom],
        [old.center.latitude, view.center.latitude],
        [old.center.longitude, view.center.longitude],
        [old.bearing, view.bearing],
        [old.pitch, view.pitch],
      ])
        assert.ok(Math.abs(a - b) < 0.00001, 'Reopened map view moved');
      writes++;
      return route.fulfill({ json: { data: { ...committed, revision: 2, draft: body.draft } } });
    }
    assert.equal(body.expectedRevision, 0);
    assert.ok(token);
    assert.deepEqual(body.draft.stopIds, ['west']);
    assert.deepEqual(body.draft.legs, []);
    assert.equal(body.draft.selectedStopId, 'East');
    assert.equal(body.draft.activeLeg, 0);
    assert.ok(body.draft.camera?.zoom > 0);
    writes++;
    if (!committed) {
      key = token;
      committed = {
        patternId,
        revision: 1,
        savedAt: '2026-12-02T10:00:00.000Z',
        draft: body.draft,
      };
      drafts.set(patternId, committed);
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Interrupted checkpoint response' } },
      });
    }
    assert.equal(key, token);
    assert.deepEqual(committed.draft, body.draft);
    return route.fulfill({ json: { data: committed } });
  });
  const nav = origin + '/network?step=patterns&route=one&pattern=return';
  const button = (name) => page.getByRole('button', { name, exact: true });
  const act = (target) => (touch ? target.tap() : target.click());
  const editor = page.getByRole('dialog', { name: 'Create pattern version' });
  await checkDraftMapOpening(
    page,
    editor,
    async () => {
      await page.goto(nav, { waitUntil: 'domcontentloaded' });
      await act(button('New version'));
    },
    touch,
  );
  await editor.getByLabel('Add stop occurrence').selectOption('west');
  await act(editor.getByRole('button', { name: 'Add to route', exact: true }));
  await act(
    page
      .getByRole('dialog', { name: 'Stop added to the draft' })
      .getByRole('button', { name: 'Return to draft' }),
  );
  await editor.getByLabel('Add stop occurrence').selectOption('East');
  await act(editor.getByRole('button', { name: 'Zoom in' }));
  const canvas = editor.locator('.route-draft-map canvas');
  async function stableMap() {
    await canvas.waitFor({ state: 'visible' });
    let previous;
    let repeats = 0;
    const until = Date.now() + 10000;
    do {
      const png = await canvas.screenshot();
      repeats = previous?.equals(png) ? repeats + 1 : 0;
      if (repeats >= 4) return png;
      previous = png;
      await new Promise((resolve) => setTimeout(resolve, 120));
    } while (Date.now() < until);
    assert.fail('Draft map did not settle');
  }
  const beforeReload = await stableMap();
  await act(editor.getByRole('button', { name: 'Save draft', exact: true }));
  await editor.getByRole('alert').filter({ hasText: 'Interrupted checkpoint response' }).waitFor();
  await act(editor.getByRole('button', { name: 'Save draft', exact: true }));
  const receipt = page.getByRole('dialog', { name: 'Draft saved', exact: true });
  await receipt.waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(await receipt.locator('dd').allTextContents(), [
    'Test corridor',
    'Saved as draft · Unpublished',
    'The live route and existing trips are unchanged.',
  ]);
  const box = await receipt.boundingBox();
  const width = page.viewportSize().width;
  if (!touch) {
    assert.deepEqual(box, { x: 380, y: 243.5, width: 680, height: 537 });
    const primary = await receipt.getByRole('button', { name: 'Continue editing' }).boundingBox();
    assert.deepEqual(primary, { x: 408, y: 710.5, width: 624, height: 42 });
  } else {
    assert.ok(box.x >= 0 && box.x + box.width <= width);
    const btn = await receipt.getByRole('button', { name: 'Continue editing' }).boundingBox();
    assert.ok(btn.height >= 44 && btn.y + btn.height <= page.viewportSize().height);
  }
  if (process.env.OPS_EVIDENCE_DIR)
    await receipt.screenshot({
      path: join(process.env.OPS_EVIDENCE_DIR, theme + '-editable-' + width + '.png'),
    });
  await act(receipt.getByRole('button', { name: 'Continue editing' }));
  assert.equal(await editor.getByLabel('Add stop occurrence').inputValue(), 'East');
  assert.equal(await editor.locator('.route-draft-stops li').count(), 1);
  await page.reload();
  await act(button('Resume draft'));
  assert.equal(await editor.getByLabel('Add stop occurrence').inputValue(), 'East');
  assert.equal(await editor.locator('.route-draft-stops li').count(), 1);
  const afterReload = await stableMap();
  if (process.env.OPS_EVIDENCE_DIR) {
    await writeFile(
      join(process.env.OPS_EVIDENCE_DIR, theme + '-camera-before-' + width + '.png'),
      beforeReload,
    );
    await writeFile(
      join(process.env.OPS_EVIDENCE_DIR, theme + '-camera-after-' + width + '.png'),
      afterReload,
    );
  }

  // Chromium snaps fractional element bounds to whole device pixels when capturing a canvas.
  // Register at most that one raster pixel; a separately saved camera guards its exact location.
  const difference = await page.evaluate(
    async (frames) => {
      const images = await Promise.all(
        frames.map(async (frame) => {
          const bytes = Uint8Array.from(atob(frame), (c) => c.charCodeAt(0));
          return createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        }),
      );
      const [first, second] = images;
      const width = Math.min(first.width, second.width);
      const height = Math.min(first.height, second.height);
      const sizeChange = Math.max(
        Math.abs(first.width - second.width),
        Math.abs(first.height - second.height),
      );
      const x = Math.floor(width * 0.15),
        y = Math.floor(height * 0.22);
      const w = Math.floor(width * 0.7),
        h = Math.floor(height * 0.55);
      const context = new OffscreenCanvas(
        Math.max(first.width, second.width),
        Math.max(first.height, second.height),
      ).getContext('2d');
      context.drawImage(first, 0, 0);
      const original = context.getImageData(x, y, w, h).data;
      context.drawImage(second, 0, 0);
      first.close();
      second.close();
      let best = { different: w * h + 1, dx: 0, dy: 0 };
      for (const dx of [0, -1, 1]) {
        for (const dy of [0, -1, 1]) {
          const restored = context.getImageData(x + dx, y + dy, w, h).data;
          let different = 0;
          for (let i = 0; i < original.length; i += 4) {
            if (
              [0, 1, 2].some(
                (channel) => Math.abs(original[i + channel] - restored[i + channel]) > 12,
              )
            )
              different++;
          }
          if (different < best.different) best = { different, dx, dy };
        }
      }
      return { ...best, total: w * h, sizeChange };
    },
    [beforeReload, afterReload].map((p) => p.toString('base64')),
  );
  console.log(theme, width, 'reopened draft map pixels', JSON.stringify(difference));

  await act(editor.getByRole('button', { name: 'Save draft', exact: true }));
  await receipt.waitFor();
  await act(receipt.getByRole('button', { name: 'Continue editing' }));
  await act(editor.getByRole('button', { name: 'Cancel', exact: true }));
  await page.goto(origin + '/network?step=patterns&route=one&pattern=outbound');
  await page.getByRole('heading', { name: 'outbound versions' }).waitFor();
  assert.equal(await button('Resume draft').count(), 0);
  assert.equal(writes, 3);
  assert.ok(difference.sizeChange <= 1, 'Reopening the checkpoint resized the map');
  assert.ok(
    difference.different / difference.total < 0.005,
    'Reopening the checkpoint moved the rendered map',
  );
  console.log(
    theme,
    width +
      'px editable draft: interrupted save replayed once, reloaded one stop, pending choice and current direction',
  );
}
