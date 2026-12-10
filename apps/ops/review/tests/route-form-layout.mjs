import assert from 'node:assert/strict';
import { join } from 'node:path';

async function measureDialog(dialog, theme, viewport, state) {
  await dialog.waitFor();
  const layout = await dialog.evaluate((element) => {
    const textBounds = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const surface = element.getBoundingClientRect();
    const close = element.querySelector(':scope > button').getBoundingClientRect();
    const heading = textBounds(element.querySelector('h2'));
    const context = textBounds(element.querySelector(':scope > p'));
    const section = element.querySelector('section');
    const footer = element.querySelector('footer');
    const boxes = [...footer.querySelectorAll('button')].map((button) => {
      const rect = button.getBoundingClientRect();
      const text = textBounds(button);
      return {
        width: rect.width,
        height: rect.height,
        fits:
          rect.left >= surface.left &&
          rect.right <= surface.right &&
          rect.bottom <= innerHeight &&
          text.left >= rect.left &&
          text.right <= rect.right &&
          text.top >= rect.top &&
          text.bottom <= rect.bottom,
      };
    });
    const field = section.querySelector('dl > div').getBoundingClientRect();
    return {
      surface: [surface.width, surface.height],
      documentWidth: document.documentElement.scrollWidth,
      withinViewport:
        surface.left >= 0 &&
        surface.top >= 0 &&
        surface.right <= innerWidth &&
        surface.bottom <= innerHeight,
      titleGap: Math.round(context.top - heading.bottom),
      closeTarget: [close.width, close.height],
      closeCentreOffset: Math.round(
        Math.abs((close.top + close.bottom - heading.top - heading.bottom) / 2),
      ),
      fieldGap: Math.round(field.top - context.bottom),
      contentOverflowX: section.scrollWidth - section.clientWidth,
      boxes,
    };
  });
  console.log(theme, viewport.width + '×' + viewport.height, state, JSON.stringify(layout));
  const name = theme + ' ' + viewport.width + ' ' + state;
  if (process.env.OPS_EVIDENCE_DIR) {
    // Capture the resting dialog after the originating control's native tap feedback fades.
    await new Promise((resolve) => setTimeout(resolve, 450));
    await dialog.screenshot({
      path: join(process.env.OPS_EVIDENCE_DIR, theme + '-' + state + '-' + viewport.width + '.png'),
    });
  }
  assert.ok(layout.withinViewport, name + ' dialog extends beyond the viewport');
  assert.ok(layout.documentWidth <= viewport.width + 1, name + ' page overflows horizontally');
  assert.ok(layout.titleGap >= 0, name + ' title overlaps its context');
  assert.ok(layout.fieldGap >= 0, name + ' context overlaps the fields');
  assert.ok(layout.contentOverflowX <= 1, name + ' fields require horizontal scrolling');
  assert.ok(
    layout.boxes.every((b) => b.fits),
    name + ' action text or controls are clipped',
  );
  assert.ok(
    layout.closeTarget.every((value) => value >= 44),
    name + ' close target is too small',
  );
  assert.ok(layout.closeCentreOffset <= 3, name + ' close control does not align with the heading');
  assert.ok(
    layout.boxes.every((b) => b.height >= 44 && b.width >= 44),
    name + ' footer target is too small',
  );
  await dialog.locator('section > p').scrollIntoViewIfNeeded();
  const lastFieldClearsFooter = await dialog.evaluate((element) => {
    const last = element.querySelector('section > p').getBoundingClientRect();
    const footer = element.querySelector('footer').getBoundingClientRect();
    return last.bottom <= footer.top + 1 && footer.bottom <= innerHeight;
  });
  assert.ok(lastFieldClearsFooter, name + ' last instruction is hidden behind the footer');
}

export async function checkRouteFormLayout(page, theme) {
  const workingRoute = page.getByLabel('Working route');
  await workingRoute
    .locator('option:checked')
    .filter({ hasText: 'Second corridor' })
    .waitFor({ state: 'attached' });
  const initial = await workingRoute.inputValue();
  assert.equal(
    await page.evaluate(
      () => matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0,
    ),
    true,
  );
  const form = page.getByRole('dialog', { name: 'Create route', exact: true });
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
    { width: 834, height: 1194 },
    { width: 1194, height: 834 },
  ]) {
    await page.setViewportSize(viewport);
    await page.getByRole('button', { name: 'New route', exact: true }).tap();
    const confirmation = page.getByRole('dialog', {
      name: 'Create a new route draft?',
      exact: true,
    });
    await measureDialog(confirmation, theme, viewport, 'confirm');
    await confirmation.getByRole('button', { name: 'Create draft' }).tap();
    const name = form.getByLabel('Name', { exact: true });
    const longName = 'North interchange via the industrial estate and the eastern transfer station';
    await name.fill(longName);
    await form.getByRole('button', { name: 'Use existing route settings' }).tap();
    const setup = page.getByRole('dialog', { name: 'Configure the new draft', exact: true });
    await measureDialog(setup, theme, viewport, 'setup');
    await page.keyboard.press('Escape');
    assert.equal(await name.inputValue(), longName);
    await form.getByRole('button', { name: 'Use existing route settings' }).tap();
    await setup.getByLabel('Source route').selectOption('one');
    await setup.getByText('Weekdays · 06:00–06:45').waitFor();
    await setup.getByRole('button', { name: 'Use route settings' }).tap();
    assert.equal(await form.getByLabel('Name', { exact: true }).inputValue(), 'Test corridor');
    await form.getByRole('button', { name: 'Cancel', exact: true }).tap();
    assert.equal(await workingRoute.inputValue(), initial);
  }
}
