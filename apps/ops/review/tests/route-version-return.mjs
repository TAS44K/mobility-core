import assert from 'node:assert/strict';
import { join } from 'node:path';

export async function checkVersionReturn(page, origin, theme, touch) {
  const width = page.viewportSize().width;
  const height = page.viewportSize().height;
  const act = (element) => (touch ? element.tap() : element.click());
  const button = (parent, name) => parent.getByRole('button', { name, exact: true });
  const draft = {
    stopIds: ['west', 'East'],
    selectedStopId: 'North',
    activeLeg: 0,
    legs: [{ waypoints: [{ latitude: 5.62, longitude: -0.196 }], reviewed: true }],
    waypointLatitude: '5.621',
    waypointLongitude: '-0.195',
    camera: { center: { latitude: 5.621, longitude: -0.195 }, zoom: 12, bearing: 0, pitch: 0 },
  };
  let checkpoint = { patternId: 'return', revision: 3, savedAt: '2031-01-03T08:00:00Z', draft };
  let requests = 0,
    key,
    payload,
    saved;
  await page.route('**/v1/ops/route-patterns/return/working-draft', (route) => {
    assert.equal(route.request().method(), 'GET');
    return route.fulfill({ json: { data: checkpoint } });
  });
  await page.route('**/v1/ops/route-patterns/return/versions', async (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { data: saved ? [saved] : [], page: { nextCursor: null } } });
    assert.equal(route.request().method(), 'POST');
    requests++;
    const body = route.request().postDataJSON();
    const token = route.request().headers()['idempotency-key'];
    assert.ok(token);
    if (requests === 1) {
      assert.equal(body.workingDraftRevision, 3);
      assert.deepEqual(
        body.stops.map((s) => s.stopId),
        draft.stopIds,
      );
      assert.ok(body.geometry.stopDistancesMeters[1] > 0);
      key = token;
      payload = body;
      saved = {
        id: 'return-snapshot',
        patternId: 'return',
        state: 'draft',
        revision: 5,
        editToken: 'fixture-version-five',
        createdAt: '2031-01-03T08:15:00Z',
        stops: body.stops.map((s, i) => ({ ...s, id: 'stop-' + i, ordinal: i })),
      };
      checkpoint = { patternId: 'return', revision: 4, savedAt: null, draft: null };
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Interrupted version confirmation' } },
      });
    }
    if (requests === 2) {
      assert.equal(token, key);
      assert.deepEqual(body, payload);
    } else {
      assert.equal(requests, 3);
      assert.notEqual(token, key);
      assert.equal(body.workingDraftRevision, undefined);
      assert.notDeepEqual(body.geometry, payload.geometry);
      saved = {
        ...saved,
        id: 'next-return-snapshot',
        revision: 6,
        editToken: 'fixture-version-six',
      };
    }
    return route.fulfill({ status: 201, json: { data: saved } });
  });
  await page.goto(origin + '/network?step=patterns&route=one&pattern=return');
  await act(button(page, 'Resume draft'));
  const editor = page.getByRole('dialog', { name: 'Create pattern version' });
  const review = page.getByRole('dialog', { name: 'Save a route version?' });
  const receipt = page.getByRole('dialog', { name: 'Route version saved' });
  const assertEditor = async () => {
    assert.deepEqual(await editor.locator('.route-draft-stops li > span').allTextContents(), [
      'West interchange',
      'East',
    ]);
    assert.equal(await editor.getByLabel('Add stop occurrence').inputValue(), 'North');
    assert.equal(await editor.getByLabel('Latitude', { exact: true }).inputValue(), '5.621');
    assert.equal(await editor.getByLabel('Longitude', { exact: true }).inputValue(), '-0.195');
    assert.match(
      await editor.getByLabel('Draw leg').locator('option:checked').innerText(),
      /1 waypoint, confirmed/,
    );
  };
  const fit = async (dialog, state) => {
    await dialog.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const box = await dialog.boundingBox();
    const actions = dialog.locator('footer button');
    const targets = [];
    for (const action of await actions.all()) targets.push(await action.boundingBox());
    assert.ok(
      box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height,
    );
    for (const target of targets)
      assert.ok(target.height >= (touch ? 44 : 42) && target.y + target.height <= height);
    const overflow = await dialog.evaluate((el) => ({
      dialog: el.scrollWidth - el.clientWidth,
      fields: el.querySelector('section').scrollWidth - el.querySelector('section').clientWidth,
    }));
    assert.equal(overflow.dialog, 0);
    assert.equal(overflow.fields, 0);
    if (!touch) {
      assert.deepEqual(box, { x: 380, y: 243.5, width: 680, height: 537 });
      const bounds = targets.map((b) =>
        [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 10) / 10),
      );
      assert.deepEqual(
        bounds,
        state === 'review'
          ? [
              [408, 710.5, 208, 42],
              [628, 710.5, 404, 42],
            ]
          : [[408, 710.5, 624, 42]],
      );
    }
    console.log(theme, width, height, 'save version ' + state, JSON.stringify({ box, targets }));
    if (process.env.OPS_EVIDENCE_DIR)
      await dialog.screenshot({
        path: join(
          process.env.OPS_EVIDENCE_DIR,
          theme + '-snapshot-' + state + '-' + width + '.png',
        ),
      });
  };
  await assertEditor();
  const save = button(editor, 'Save version');
  await act(save);
  await fit(review, 'review');
  await act(button(review, 'Cancel'));
  await assertEditor();
  await act(save);
  await act(button(review, 'Close version review'));
  assert.equal(requests, 0);
  await act(save);
  await act(button(review, 'Save version'));
  await editor.getByText('Interrupted version confirmation').waitFor();
  await assertEditor();
  await act(save);
  await act(button(review, 'Save version'));
  await fit(receipt, 'saved');
  await receipt.getByText('Saved version · Unpublished · Revision 5').waitFor();
  await act(button(receipt, 'Continue editing'));
  await assertEditor();
  await act(save);
  await act(button(review, 'Save version'));
  await act(button(receipt, 'Close saved version'));
  await assertEditor();
  assert.equal(requests, 2);
  await act(button(editor, 'Add waypoint by coordinates'));
  await act(button(editor, 'Confirm this leg follows the planned road'));
  await act(save);
  await act(button(review, 'Save version'));
  await receipt.getByText('Saved version · Unpublished · Revision 6').waitFor();
  await page.keyboard.press('Escape');
  await editor.waitFor();
  assert.match(
    await editor.getByLabel('Draw leg').locator('option:checked').innerText(),
    /2 waypoints, confirmed/,
  );
  assert.equal(requests, 3);
  await act(button(editor, 'Cancel'));
  await button(page, 'New version').waitFor();
  assert.equal(await button(page, 'Resume draft').count(), 0);
  console.log(
    theme,
    width,
    height,
    'continued saved version with exact stop order, reviewed leg, pending coordinates and a new revision only after geometry changed',
  );
}
