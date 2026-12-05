import assert from 'node:assert/strict';

// Exercise the magnifier, editable field and actual Tab order on an already mounted app page.
export async function checkLocalSearch(page, selector, { touch, term, capture }) {
  const group = page.locator(selector);
  const input = group.locator(':scope > input');
  const lens = group.locator(':scope > :first-child');
  await input.waitFor();
  await group.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));

  async function measure() {
    return group.evaluate(async (el) => {
      await new Promise(requestAnimationFrame);
      await Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished));
      const lens = el.firstElementChild;
      const input = el.querySelector('input');
      const iconBox = lens.getBoundingClientRect();
      const fieldBox = input.getBoundingClientRect();
      const field = getComputedStyle(input);
      const icon = getComputedStyle(lens);
      return {
        gap: fieldBox.left - iconBox.right,
        width: el.getBoundingClientRect().width,
        height: fieldBox.height,
        centerOffset: Math.abs(
          iconBox.top + iconBox.height / 2 - fieldBox.top - fieldBox.height / 2,
        ),
        outline: field.outlineWidth,
        outerBorder: field.borderTopWidth,
        edge: field.borderTopColor,
        surface: field.backgroundColor,
        lensSurface: icon.backgroundColor,
        shadow: field.boxShadow,
        insideEdges: [icon.borderRightColor, field.borderLeftColor],
        insideRadii: [icon.borderTopRightRadius, field.borderTopLeftRadius],
        transition: getComputedStyle(el).transitionDuration,
        focused: document.activeElement === input,
      };
    });
  }

  const idle = await measure();
  assert.ok(idle.gap > 0 && idle.centerOffset < 0.6);
  if (touch) assert.ok(idle.height >= 44);
  if (capture) await capture('idle', group);
  if (touch) await lens.tap();
  else await lens.click();
  const focused = await measure();
  assert.ok(focused.focused, 'Selecting the magnifier must focus its field');
  assert.equal(focused.gap, 0);
  assert.deepEqual(focused.insideRadii, ['0px', '0px']);
  assert.deepEqual(focused.insideEdges, ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  assert.equal(focused.outerBorder, '1px');
  assert.equal(focused.outline, '0px');
  assert.equal(focused.shadow, 'none');
  assert.equal(focused.lensSurface, focused.surface);
  assert.equal(focused.width, idle.width);
  assert.equal(focused.height, idle.height);
  assert.ok(focused.centerOffset < 0.6);
  await input.pressSequentially(term);
  assert.equal(await input.inputValue(), term);
  if (capture) await capture('focused', group);
  await page.keyboard.press('Tab');
  assert.equal((await measure()).gap, idle.gap);
  await page.keyboard.press('Shift+Tab');
  const keyboard = await measure();
  assert.ok(keyboard.focused);
  assert.equal(keyboard.gap, 0);
  await page.keyboard.press('Tab');
  if (touch) await input.tap();
  else await input.click();
  const direct = await measure();
  assert.ok(direct.focused);
  assert.equal(direct.gap, 0);
  return { idle, focused, keyboard, direct };
}
