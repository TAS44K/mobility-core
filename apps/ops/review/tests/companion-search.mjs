import assert from 'node:assert/strict';

const sizes = [
  [320, 568],
  [390, 844],
  [844, 390],
  [768, 1024],
  [834, 1194],
  [1194, 834],
];

export async function checkCompanionWorkspaces(browser, origin, geometry, setupNetwork) {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({
      isMobile: true,
      hasTouch: true,
      colorScheme: theme,
    });
    try {
      await context.route('**/*', setupNetwork);
      await context.addInitScript(
        (value) => localStorage.setItem('trotxi-ops-appearance', value),
        theme,
      );
      const page = await context.newPage();
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        for (const [path, panels] of Object.entries(geometry)) {
          await page.goto(origin + '/#' + path);
          // Riders and Waitlist share a title and directory. Wait for the route-specific panel.
          const [panel] = path === '/standby' ? panels[1] : panels[0];
          await page.getByRole('region', { name: panel, exact: true }).waitFor();
          await page
            .locator('[data-theme="' + theme + '"]')
            .first()
            .waitFor();
          await page.evaluate(() => document.fonts.ready);
          const dimensions = await page.evaluate(() => {
            const visible = (e) =>
              e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
            const bounds = (e) => e.getBoundingClientRect();
            const textBounds = (e) => {
              const range = document.createRange();
              range.selectNodeContents(e);
              return range.getBoundingClientRect();
            };
            const outside = (box, area) => box.left < area.left - 2 || box.right > area.right + 2;
            const viewport = { left: 0, right: document.documentElement.clientWidth };
            const header = document.querySelector('header.rk-command');
            const field = header.querySelector('input[type=search]');
            const regions = [
              ...document.querySelectorAll('main section[aria-label],main [role=region]'),
            ].filter(visible);
            const tabs = [...document.querySelectorAll('main [role=tab]')].filter(visible);
            const headings = [...document.querySelectorAll('h1,h2,h3')].filter(
              (e) => visible(e) && e.textContent.trim(),
            );
            return {
              width: document.documentElement.scrollWidth,
              field: field && visible(field) ? [bounds(field).width, bounds(field).height] : null,
              controls: [...header.querySelectorAll('button,a,input')]
                .filter(visible)
                .filter((e) => outside(bounds(e), bounds(header)))
                .map((e) => e.getAttribute('aria-label') || e.textContent),
              regions: regions
                .filter((e) => outside(bounds(e), viewport))
                .map((e) => e.getAttribute('aria-label')),
              tabs: tabs.filter((e) => outside(textBounds(e), bounds(e))).map((e) => e.innerText),
              headings: headings
                .filter((e) => {
                  const container = e.closest(
                    '[role=region],section[aria-label],header,.rk-workspace',
                  );
                  return container && outside(textBounds(e), bounds(container));
                })
                .map((e) => e.innerText),
            };
          });
          const id = theme + ' ' + width + '×' + height + ' ' + path;
          assert.ok(dimensions.width <= width + 1, id + ' needs horizontal scrolling');
          for (const target of ['controls', 'regions', 'tabs', 'headings']) {
            assert.deepEqual(dimensions[target], [], id + ' clips ' + target);
          }
          if (path === '/support' || path === '/payments') {
            const list = page.locator('main:visible .rk-queue-tabs');
            await list.waitFor();
            const overflow = await list.evaluate((element) => {
              const container = element.getBoundingClientRect();
              return [...element.querySelectorAll('[role="tab"]')]
                .filter((tab) => {
                  const box = tab.getBoundingClientRect();
                  return (
                    box.left < container.left - 1 ||
                    box.right > container.right + 1 ||
                    box.top < container.top - 1 ||
                    box.bottom > container.bottom + 1
                  );
                })
                .map((tab) => tab.textContent);
            });
            assert.deepEqual(overflow, [], id + ' queue tabs extend beyond the card navigation');
            const first = await list.getByRole('tab', { selected: true }).innerText();
            const labels = await list.getByRole('tab').allInnerTexts();
            for (const name of [...labels.filter((label) => label !== first), first]) {
              await list.getByRole('tab', { name, exact: true }).tap();
              await list.getByRole('tab', { name, exact: true, selected: true }).waitFor();
            }
          }
          if (dimensions.field) {
            const [w, h] = dimensions.field;
            assert.ok(w >= 100 && h >= 40, id + ' search input is ' + w + ' × ' + h);
          }
        }
      }
    } finally {
      await context.close();
    }
  }
  console.log(
    '15 workspaces × 6 touch viewports × 2 appearances passed header, panel, tab and title fit.',
  );
}

export async function checkCompanionDriverSearch(page, origin, theme) {
  const writes = [];
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname.startsWith('/v1/ops/') &&
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method())
    )
      writes.push(request.method());
  });
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto(origin + '/drivers');
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    const banner = page.getByRole('banner');
    const search = banner.getByRole('searchbox', {
      name: 'Search drivers, routes or assignments',
      exact: true,
    });
    if (width <= 650) {
      await banner.locator('.rk-workspace-query > img').tap();
      assert.equal(await search.evaluate((e) => e === document.activeElement), true);
    } else await search.tap();
    await search.fill('tRaNsPoRt CoMp');
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    await page.getByRole('button', { name: /Second driver/ }).waitFor({ state: 'hidden' });
    await search.fill('Second');
    await page.getByRole('button', { name: /Second driver/ }).waitFor();
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor({ state: 'hidden' });
    await search.fill('Unmatched driver on touch');
    await page.getByRole('heading', { name: 'No matching drivers', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('search'), 'Unmatched driver on touch');
    await page.getByRole('button', { name: 'Clear search', exact: true }).tap();
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    await page.getByRole('button', { name: /Second driver/ }).waitFor();
    assert.equal(await search.inputValue(), '');
    await banner
      .getByRole('button', {
        name: width <= 850 ? 'Open navigation' : 'Search settings and workspaces',
        exact: true,
      })
      .tap();
    const directory = page.getByRole('dialog', { name: 'Workspaces and settings', exact: true });
    await directory.getByRole('searchbox').fill('Payments');
    await directory
      .getByRole('navigation', { name: 'Workspace directory' })
      .getByRole('link', { name: 'Payments', exact: true })
      .tap();
    await page
      .getByRole('heading', { name: 'Payments & subscriptions', level: 1, exact: true })
      .waitFor();
    assert.equal(new URL(page.url()).pathname, '/payments');
    assert.equal(new URL(page.url()).searchParams.has('search'), false);
    console.log(
      theme,
      width + '×' + height,
      'filtered and cleared the seeded roster; workspace directory opened Payments.',
    );
  }
  assert.deepEqual(writes, []);
}
