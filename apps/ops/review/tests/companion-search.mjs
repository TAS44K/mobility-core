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
          const trigger = page.locator('header.rk-command .rk-phone-search > button');
          const phone = width <= 650 || (width <= 950 && height <= 500);
          assert.equal(await trigger.isVisible(), phone, id + ' mobile search control');
          if (phone) {
            assert.equal(dimensions.field, null, id + ' search initially collapsed');
            if (path === '/') {
              const gaps = await page.locator('.rk-home').evaluate((home) => {
                const d = home.ownerDocument;
                const tiles = [
                  d.querySelector('header.rk-command'),
                  home.querySelector('.rk-metric.rk-active'),
                  home.querySelector('.rk-metric.rk-seats'),
                  ...home.querySelectorAll('.rk-home-board > *'),
                ].filter((e) => e && e.getClientRects().length);
                const boxes = tiles.map((tile) => tile.getBoundingClientRect());
                return boxes.slice(1).map((box, i) => box.top - boxes[i].bottom);
              });
              assert.ok(gaps.length >= 4, id + ' missing Home tiles');
              for (const gap of gaps) {
                assert.ok(Math.abs(gap - 8) < 1, id + ' has a ' + gap + 'px tile gap');
              }
              assert.ok(
                await page
                  .locator('header h1')
                  .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
                id + ' truncates the Home title',
              );
            }
            const row = await page.locator('header.rk-command').evaluate((el) =>
              [
                '.rk-directory-mobile',
                '.rk-identity',
                '.rk-phone-search > button',
                '.rk-command-actions > a.rk-icon-button',
                '.rk-account',
              ].map((selector) => {
                const control = el.querySelector(selector);
                const { x, width, y, height } = control.getBoundingClientRect();
                const style = getComputedStyle(control);
                const inset =
                  style.backgroundClip === 'padding-box' ? parseFloat(style.borderLeftWidth) : 0;
                return { x, width, height, inset, center: y + height / 2 };
              }),
            );
            const textCenter = await page.locator('header .rk-identity').evaluate((identity) => {
              const title = identity.querySelector('h1').getBoundingClientRect();
              const status = identity.querySelector('.rk-review-status');
              if (!status || !status.getClientRects().length) return (title.top + title.bottom) / 2;
              const lastLineBottom =
                status.getBoundingClientRect().top +
                parseFloat(getComputedStyle(status).lineHeight);
              return (title.top + lastLineBottom) / 2;
            });
            assert.ok(
              Math.abs(textCenter - row[0].center) < 1,
              id + ' header text sits off the menu center',
            );
            for (let i = 0; i < row.length; i++) {
              const item = row[i];
              assert.ok(
                item.width > 0 && Math.abs(item.center - row[0].center) < 2,
                id + ' header alignment',
              );
              if (i !== 1) assert.ok(item.width >= 44 && item.height >= 44, id + ' touch target');
              if (i)
                assert.ok(item.x >= row[i - 1].x + row[i - 1].width - 1, id + ' controls overlap');
              if (i >= 3) {
                const previous = row[i - 1];
                const gap = item.x - previous.x - previous.width + item.inset + previous.inset;
                assert.ok(
                  Math.abs(gap - 4) < 0.1,
                  id + ' right-hand button spacing is ' + gap + 'px',
                );
              }
            }
            if ((await trigger.getAttribute('aria-haspopup')) !== 'dialog') {
              await trigger.tap();
              const box = page.locator('header .rk-phone-search-field');
              await box.getByRole('searchbox').waitFor();
              const bar = await box.boundingBox();
              assert.ok(
                bar.y >= row[0].center + row[0].height / 2 + 6,
                id + ' search must open below the toolbar',
              );
              const toolbarWidth = row[4].x + row[4].width - row[0].x;
              const fieldWidth = Math.min(toolbarWidth * 0.8, 240);
              assert.ok(Math.abs(bar.width - fieldWidth) < 1, id + ' search field width');
              assert.ok(
                Math.abs(bar.x - row[0].x - (toolbarWidth - fieldWidth) / 2) < 1,
                id + ' search field should be centered',
              );
              const title = await page.locator('header .rk-identity').boundingBox();
              assert.ok(
                Math.abs(title.x - row[1].x) < 1 && Math.abs(title.width - row[1].width) < 1,
                id + ' opening search squeezed the title',
              );
              await trigger.tap();
              assert.equal(
                await box.isVisible(),
                false,
                id + ' search toggle should collapse the field',
              );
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
    const phone = width <= 650 || (width <= 950 && height <= 500);
    const openSearch = banner.getByRole('button', {
      name: 'Search drivers, routes or assignments',
      exact: true,
    });
    if (phone) {
      assert.equal(await search.isVisible(), false);
      await openSearch.tap();
      assert.equal(await search.evaluate((e) => e === document.activeElement), true);
    } else await search.tap();
    await search.fill('tRaNsPoRt CoMp');
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    await page.getByRole('button', { name: /Second driver/ }).waitFor({ state: 'hidden' });
    if (phone) {
      await banner.getByRole('button', { name: 'Close search' }).tap();
      await openSearch.waitFor();
      assert.equal(await openSearch.evaluate((el) => el === document.activeElement), true);
      await openSearch.tap();
      assert.equal(await search.inputValue(), 'tRaNsPoRt CoMp');
      await search.press('Escape');
      await openSearch.tap();
    }
    await search.fill('Second');
    await page.getByRole('button', { name: /Second driver/ }).waitFor();
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor({ state: 'hidden' });
    await search.fill('Unmatched driver on touch');
    await page.getByRole('heading', { name: 'No matching drivers', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('search'), 'Unmatched driver on touch');
    await page.getByRole('button', { name: 'Clear search', exact: true }).tap();
    await page.getByRole('button', { name: /Fixture Driver/ }).waitFor();
    await page.getByRole('button', { name: /Second driver/ }).waitFor();
    if (phone) assert.equal(await search.isVisible(), true, 'clearing results keeps search open');
    await page.waitForURL((url) => !url.searchParams.has('search'));
    await search.and(banner.locator('input:placeholder-shown')).waitFor();
    assert.equal(await search.inputValue(), '');
    if (phone) await banner.getByRole('button', { name: 'Close search' }).tap();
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
