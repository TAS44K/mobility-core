import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { checkVersionReturn } from './route-version-return.mjs';
import { checkEditableDraft } from './route-checkpoint.mjs';
import { checkRouteMapLayers } from './route-map-layers.mjs';
import { checkRouteFormLayout } from './route-form-layout.mjs';

// Use the regular Ops build pointed at this loopback fixture origin.
const api = 'http://127.0.0.1:4186';
process.env.VITE_API_BASE_URL = api;
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.OPS_TEST_CHROME,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
    const patterns = ['outbound', 'return'].map((direction) => ({
      id: direction,
      direction,
      routeId: 'one',
      publishedVersionId: direction + '-v1',
    }));
    const schedules = ['06:00', '06:15', '06:45'].map((localDeparture) => ({
      patternId: 'outbound',
      patternVersionId: 'outbound-v1',
      serviceWindow: 'morning',
      weekdays: [1, 2, 3, 4, 5],
      localDeparture,
      effectiveFrom: '2020-01-01',
      effectiveTo: null,
    }));
    let returnAvailable = false;
    let incidentsAvailable = false;
    let boardAvailable = true;
    let description = 'Original description';
    let patchCount = 0;
    let newRouteKey;
    let createdRoute;
    let newRouteRequests = 0;
    let versionKey;
    let savedDraft;
    let versionRequests = 0;
    const publications = new Map();
    let publishRequests = 0;
    const trips = [
      { tripId: 'active-a', vehicleId: 'first', capacity: 24, confirmed: 17, status: 'active' },
      { tripId: 'active-b', vehicleId: 'second', capacity: 32, confirmed: 32, status: 'active' },
      { tripId: 'later', vehicleId: 'first', capacity: 24, confirmed: 25, status: 'scheduled' },
      {
        tripId: 'cancelled',
        vehicleId: 'excluded',
        capacity: 80,
        confirmed: 0,
        status: 'cancelled',
      },
    ].map((run, i) => ({
      ...run,
      patternId: 'outbound',
      driverId: 'assigned',
      vehiclePlate: 'Map fixture ' + (i + 1),
      lastPosition: { latitude: 5.58 + i * 0.026, longitude: -0.205 + i * 0.036 },
    }));
    const restoreFixtureSession = (appearance) => {
      sessionStorage.setItem('trotxi.ops.refresh', 'local-test-only');
      localStorage.setItem('trotxi-ops-appearance', appearance);
    };
    const fixtureResponse = async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.origin !== api) return route.abort();
      if (url.pathname === '/v1/ops/audit/access-options')
        return route.fulfill({
          json: {
            data: {
              routePermissions: [
                { scope: 'edit_route_drafts', currentAccess: 'granted' },
                { scope: 'publish_routes', currentAccess: 'granted' },
              ],
            },
          },
        });
      if (url.pathname === '/v1/ops/routes' && route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        const key = route.request().headers()['idempotency-key'];
        assert.ok(key);
        assert.deepEqual(body, {
          name: 'Second corridor',
          description: 'Updated in isolated fixture',
          acceptsDriverRequests: true,
        });
        newRouteRequests++;
        if (!newRouteKey) {
          newRouteKey = key;
          createdRoute = {
            ...body,
            id: 'second-corridor',
            archived: false,
            patternIds: [],
            editToken: 'fixture-new-route',
          };
          return route.fulfill({
            status: 503,
            json: { error: { message: 'Route creation response interrupted' } },
          });
        }
        assert.equal(key, newRouteKey);
        return route.fulfill({ status: 201, json: { data: createdRoute } });
      }
      const versionsPath = '/v1/ops/route-patterns/return/versions';
      if (url.pathname === versionsPath && route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        const key = route.request().headers()['idempotency-key'];
        assert.ok(key);
        assert.deepEqual(
          body.stops.map((s) => s.stopId),
          ['west', 'East'],
        );
        assert.ok(body.geometry.stopDistancesMeters[1] > 0);
        versionRequests++;
        if (!versionKey) {
          versionKey = key;
          savedDraft = {
            id: 'saved',
            patternId: 'return',
            state: 'draft',
            revision: 7,
            editToken: 'fixture-draft-7',
            createdAt: '2026-11-01T09:00:00Z',
            stops: body.stops.map((s, ordinal) => ({ ...s, id: 'occ-' + ordinal, ordinal })),
          };
          return route.fulfill({
            status: 503,
            json: { error: { message: 'Fixture response interrupted' } },
          });
        }
        assert.equal(key, versionKey);
        return route.fulfill({ status: 201, json: { data: savedDraft } });
      }
      if (
        url.pathname === versionsPath + '/' + savedDraft?.id + '/publish' &&
        route.request().method() === 'POST'
      ) {
        const body = route.request().postDataJSON();
        const headers = route.request().headers();
        assert.equal(headers['if-match'], 'fixture-draft-' + savedDraft.revision);
        assert.equal(body.reason, 'Isolated publication check');
        assert.equal(body.effectiveFrom, '2032-01-05T08:00:00.000Z');
        const key = headers['idempotency-key'];
        assert.ok(key);
        publishRequests++;
        if (!publications.has(key)) {
          assert.equal(savedDraft.state, 'draft');
          savedDraft = {
            ...savedDraft,
            state: 'published',
            effectiveFrom: body.effectiveFrom,
            updatedAt: '2026-12-01T08:30:00Z',
          };
          publications.set(key, savedDraft);
          if (publishRequests === 1)
            return route.fulfill({
              status: 503,
              json: { error: { message: 'Publication response interrupted' } },
            });
        }
        return route.fulfill({ json: { data: publications.get(key) } });
      }
      if (url.pathname === versionsPath)
        return route.fulfill({ json: { data: savedDraft ? [savedDraft] : [] } });
      if (savedDraft && url.pathname === versionsPath + '/' + savedDraft.id)
        return route.fulfill({ json: { data: savedDraft } });
      if (url.pathname === '/v1/ops/routes/one' && route.request().method() === 'PATCH') {
        assert.equal(route.request().headers()['if-match'], 'fixture-version-1');
        assert.ok(route.request().headers()['idempotency-key']);
        description = route.request().postDataJSON().description;
        patchCount++;
        return route.fulfill({ json: { data: { id: 'one' } } });
      }
      if (url.pathname === '/v1/ops/incidents' && incidentsAvailable) {
        const next = url.searchParams.get('cursor');
        const open = url.searchParams.get('status') === 'open';
        const data = open
          ? next
            ? [{ id: 'another-route', tripId: 'elsewhere', status: 'open' }]
            : [{ id: 'first-case', tripId: 'active-a', status: 'open' }]
          : [{ id: 'second-case', tripId: 'active-a', status: 'acknowledged' }];
        return route.fulfill({
          json: { data, page: { nextCursor: open && !next ? 'next-page' : null } },
        });
      }
      if (
        url.pathname.match(/^\/v1\/ops\/route-patterns\/[^/]+\/working-draft$/) &&
        route.request().method() === 'GET'
      )
        return route.fulfill({
          json: {
            data: {
              patternId: url.pathname.split('/').at(-2),
              revision: 0,
              savedAt: null,
              draft: null,
            },
          },
        });
      const responses = {
        '/v1/auth/refresh': {
          account: { id: 'fixture', role: 'admin', name: 'Test operator' },
          accessToken: 'test',
          refreshToken: 'test',
        },
        '/v1/auth/passkeys': { registered: true, verified: true },
        '/v1/ops/routes': [
          {
            id: 'one',
            name: 'Test corridor',
            description,
            patternIds: ['outbound', 'return'],
            archived: false,
            acceptsDriverRequests: true,
            editToken: 'fixture-version-1',
          },
          // The older catalog projection has no pattern count for this route.
          { id: 'two', name: 'Unscheduled route', archived: false, acceptsDriverRequests: false },
          ...(createdRoute ? [createdRoute] : []),
        ],
        '/v1/ops/route-patterns': patterns,
        '/v1/ops/service-schedules': [
          ...['06:00', '06:25'].map((localDeparture) => ({
            ...schedules[0],
            localDeparture,
            patternId: 'return',
            patternVersionId: 'next-draft',
            effectiveFrom: '2032-01-01',
          })),
          ...schedules,
          { ...schedules[0], localDeparture: '03:00', effectiveTo: '2020-01-02' },
          { ...schedules[0], patternVersionId: 'retired', localDeparture: '23:00' },
        ],
        '/v1/ops/stops': [
          { id: 'inactive', name: 'Archived fixture', archived: true },
          {
            id: 'west',
            name: 'West interchange',
            archived: false,
            location: { latitude: 5.61, longitude: -0.19 },
          },
          ...['East', 'North'].map((name, i) => ({
            id: name,
            name,
            archived: false,
            location: { latitude: 5.63 + i / 100, longitude: -0.2 },
          })),
        ],
        '/v1/ops/commute-slots': [],
        '/v1/ops/network/service-day': {
          date: new Date().toISOString().slice(0, 10),
          routes: [
            { routeId: 'one', stopIds: [], completed: 3, measuredArrivals: 2, onTimeArrivals: 1 },
          ],
        },
        ...(boardAvailable ? { '/v1/ops/overview': { trips } } : {}),
        '/v1/route-geometries/outbound-path': {
          id: 'outbound-path',
          patternVersionId: 'outbound-v1',
          points: [
            { latitude: 5.565, longitude: -0.22 },
            { latitude: 5.59, longitude: -0.196 },
            { latitude: 5.635, longitude: -0.15 },
          ],
        },
        '/v1/ops/route-patterns/outbound/versions/outbound-v1': {
          id: 'outbound-v1',
          patternId: 'outbound',
          geometryId: 'outbound-path',
          state: 'published',
          stops: [
            { ordinal: 7, stopId: 'last', id: 'last-visit', name: 'Terminus' },
            ...Array.from({ length: 5 }, (_, i) => ({
              ordinal: i + 2,
              stopId: 'loop',
              id: 'loop-' + i,
              name: 'Loop interchange',
            })),
            { ordinal: 1, id: 'mid-visit', stopId: 'mid', name: 'Midpoint' },
            { ordinal: 0, id: 'first-visit', stopId: 'first', name: 'Origin station' },
          ].map((stop) => ({
            ...stop,
            location: {
              latitude: 5.565 + stop.ordinal / 100,
              longitude: -0.22 + stop.ordinal / 100,
            },
          })),
        },
        ...(returnAvailable
          ? {
              '/v1/ops/route-patterns/return/versions/return-v1': {
                id: 'return-v1',
                patternId: 'return',
                state: 'published',
                geometryId: null,
                stops: [],
              },
            }
          : {}),
      };
      if (!Object.hasOwn(responses, url.pathname))
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Unavailable in fixture' } },
        });
      return route.fulfill({ json: { data: responses[url.pathname] } });
    };
    for (const options of [
      { viewport: { width: 1440, height: 1024 } },
      ...[
        [320, 568],
        [390, 844],
        [844, 390],
        [768, 1024],
        [834, 1194],
        [1194, 834],
      ].map(([width, height]) => ({
        viewport: { width, height },
        hasTouch: true,
        isMobile: true,
      })),
    ]) {
      const checkpointPage = await browser.newPage(options);
      await checkpointPage.addInitScript(restoreFixtureSession, theme);
      await checkpointPage.route('**/*', fixtureResponse);
      await checkEditableDraft(checkpointPage, origin, theme, !!options.hasTouch);
      await checkVersionReturn(checkpointPage, origin, theme, !!options.hasTouch);
      await checkpointPage.close();
    }
    await page.addInitScript(restoreFixtureSession, theme);
    await page.route('**/*', fixtureResponse);
    await page.goto(origin + '/network');
    const region = (name) => page.getByRole('region', { name, exact: true });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const box = async (target, expected, label) => {
      await target.waitFor();
      const actual = await target.boundingBox();
      assert.ok(actual, label);
      console.log(theme, label, JSON.stringify(actual));
      for (const [i, key] of ['x', 'y', 'width', 'height'].entries()) {
        assert.ok(Math.abs(actual[key] - expected[i]) <= 2, label + ' ' + key);
      }
    };
    await checkRouteMapLayers(page, theme);
    const inspector = region('Test corridor');
    const selectTab = (name) => inspector.getByRole('button', { name, exact: true }).click();
    // All actions must stay inside the selected route without clipping.
    // Measure rendered content because route names and control widths vary.
    const checkInspector = async (tab) => {
      await page.evaluate(() => document.fonts.ready);
      const result = await inspector.evaluate((panel) => {
        const rect = panel.getBoundingClientRect();
        const cards = Array.from(panel.querySelectorAll('dl > div'));
        const actions = Array.from(panel.querySelectorAll('.rk-actions > *'));
        const bounds = [...cards, ...actions].map((el) => el.getBoundingClientRect());
        return {
          overflow: Math.max(
            panel.scrollWidth - panel.clientWidth,
            panel.scrollHeight - panel.clientHeight,
          ),
          inside: bounds.every(
            (r) =>
              r.width > 0 &&
              r.height > 0 &&
              r.left >= rect.left &&
              r.right <= rect.right &&
              r.top >= rect.top &&
              r.bottom <= rect.bottom,
          ),
          overlap: bounds.some((r, i) =>
            bounds
              .slice(i + 1)
              .some(
                (other) =>
                  r.left < other.right &&
                  other.left < r.right &&
                  r.top < other.bottom &&
                  other.top < r.bottom,
              ),
          ),
          visible: rect.bottom <= innerHeight,
          cardCount: cards.length,
          actionCount: actions.length,
        };
      });
      assert.deepEqual(
        result,
        {
          overflow: 0,
          inside: true,
          overlap: false,
          visible: true,
          cardCount: tab === 'overview' ? 6 : 3,
          actionCount: 4,
        },
        tab + ' inspector',
      );
    };
    for (const [width, height] of [
      [1366, 768],
      [1920, 945],
      [1440, 1024],
    ]) {
      await page.setViewportSize({ width, height });
      await checkInspector('overview');
    }
    const checkCards = async (tab, values) => {
      for (const [index, value] of values.entries()) {
        await inspector.locator('dd').nth(index).filter({ hasText: value }).waitFor();
      }
      assert.deepEqual(await inspector.locator('dd').allTextContents(), values);
      await checkInspector(tab);
      if (process.env.OPS_EVIDENCE_DIR)
        await inspector.screenshot({
          path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-' + tab + '.png',
        });
    };
    const launchStops = inspector.getByRole('button', { name: 'View stops' });
    const drawer = page.getByRole('dialog', { name: 'Route stops' });
    await launchStops.click();
    await drawer.getByText('Test corridor · 8 stops').waitFor();
    await drawer.getByText('Operating window 06:00–06:45').waitFor();
    const list = drawer.getByRole('region', { name: 'Ordered stops' });
    const rows = list.getByRole('listitem');
    assert.deepEqual(await rows.locator('strong').allTextContents(), [
      'Origin station',
      'Midpoint',
      ...Array(5).fill('Loop interchange'),
      'Terminus',
    ]);
    await box(drawer, [880, 150, 500, 800], 'route stops drawer');
    await box(drawer.locator('input'), [904, 250, 452, 44], 'stop search');
    await box(rows.first(), [904, 362, 436, 80], 'first stop');
    await box(drawer.getByRole('link', { name: 'Edit stops' }), [1066, 886, 290, 40], 'edit stops');
    if (process.env.OPS_EVIDENCE_DIR)
      await drawer.screenshot({ path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-drawer.png' });
    const drawerDirection = drawer.getByRole('combobox', { name: 'Stop list direction' });
    assert.equal(await drawerDirection.inputValue(), 'outbound');
    assert.equal(await rows.first().locator('small').textContent(), 'Departure');
    assert.equal(await rows.nth(2).locator('small').textContent(), 'Intermediate stop');
    assert.equal(await rows.last().locator('small').textContent(), 'Arrival');
    await rows.last().scrollIntoViewIfNeeded();
    assert.ok(await list.evaluate((el) => el.scrollTop > 0));
    const search = drawer.getByRole('searchbox');
    await search.fill(' INTERCHANGE ');
    assert.deepEqual(await rows.locator(':scope > span').allTextContents(), [
      '03',
      '04',
      '05',
      '06',
      '07',
    ]);
    await search.fill('unmatched');
    await drawer.getByText('No matching stops.').waitFor();
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden', timeout: 3500 });
    assert.equal(await launchStops.evaluate((el) => el === document.activeElement), true);
    await launchStops.click();
    assert.equal(await search.inputValue(), '');
    await drawer.getByRole('button', { name: 'Close', exact: true }).click();
    await selectTab('Stops');
    await checkCards('stops', ['8', 'Origin station', 'Terminus']);
    await inspector.getByLabel('Direction').selectOption('return');
    await button('Retry stop details').waitFor();
    assert.deepEqual(await inspector.locator('dd').allTextContents(), ['—', '—', '—']);
    await launchStops.click();
    await drawer.getByText('Test corridor · — stops').waitFor();
    await drawer.getByText('Stop details unavailable.').waitFor();
    returnAvailable = true;
    await drawer.getByRole('button', { name: 'Retry stop details' }).click();
    await drawer.getByText('Test corridor · 0 stops').waitFor();
    await drawer.getByText('No stops on this published direction.').waitFor();
    await drawer.getByText('No current timetable').waitFor();
    await search.fill('unmatched');
    await drawerDirection.selectOption('outbound');
    await rows.nth(7).waitFor();
    assert.equal(await search.inputValue(), '');
    assert.equal(await list.evaluate((el) => el.scrollTop), 0);
    assert.ok(
      (await drawer.getByRole('link', { name: 'Edit stops' }).getAttribute('href')).endsWith(
        'pattern=outbound',
      ),
    );
    await drawerDirection.selectOption('return');
    await drawer.getByText('No stops on this published direction.').waitFor();
    await drawer.getByRole('button', { name: 'Close route stops' }).click();
    await inspector.getByText('0', { exact: true }).waitFor();
    assert.deepEqual(await inspector.locator('dd').allTextContents(), ['0', '—', '—']);
    await launchStops.click();
    await drawer.getByRole('link', { name: 'Edit stops' }).click();
    await page.waitForURL('**/network?step=patterns&route=one&pattern=return');
    await page.getByRole('heading', { name: 'return versions' }).waitFor();
    await button('New version').click();
    const editorForm = page.getByRole('dialog', { name: 'Create pattern version' });
    const addStop = editorForm.getByRole('button', { name: 'Add to route' });
    const draftList = editorForm.locator('.route-draft-stops li');
    const notice = async (title, state) => {
      const surface = page.getByRole('dialog', { name: title, exact: true });
      assert.equal(
        await surface.evaluate((el) => getComputedStyle(el).backgroundColor),
        theme === 'dark' ? 'rgb(31, 26, 38)' : 'rgb(245, 235, 219)',
      );
      await box(surface, [380, 243.5, 680, 537], state + ' feedback');
      await box(surface.locator('dl > div').first(), [408, 353.5, 610, 75], state + ' first field');
      await box(surface.locator('footer'), [408, 710.5, 624, 42], state + ' footer');
      if (state === 'new-confirm' || state === 'new-setup') {
        const heading = await surface.locator('h2').evaluate((el) => {
          const style = getComputedStyle(el);
          return [style.fontFamily.split(',')[0], style.fontWeight, style.fontSize, style.color];
        });
        assert.deepEqual(heading, [
          'Poppins',
          '600',
          '24px',
          theme === 'dark' ? 'rgb(250, 249, 252)' : 'rgb(23, 20, 31)',
        ]);
        const actions = surface.locator('footer button');
        await box(actions.first(), [408, 710.5, 208, 42], state + ' secondary action');
        await box(actions.last(), [628, 710.5, 404, 42], state + ' primary action');
        const glass = await surface.locator('footer').evaluate((footer) => {
          const style = getComputedStyle(footer, '::before');
          return [style.width, style.height, style.backdropFilter, style.borderTopLeftRadius];
        });
        assert.deepEqual(glass, ['660px', '90px', 'blur(16px)', '38px']);
      }
      if (process.env.OPS_EVIDENCE_DIR)
        await surface.screenshot({
          path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-' + state + '.png',
        });
      return surface;
    };
    await addStop.click();
    const required = await notice('Select a stop first', 'selection');
    await required.getByRole('button', { name: 'Back', exact: true }).click();
    assert.equal(await draftList.count(), 0);
    await addStop.click();
    await required.getByRole('button', { name: 'Select West interchange' }).click();
    assert.equal(await editorForm.getByLabel('Add stop occurrence').inputValue(), 'west');
    await addStop.click();
    const added = await notice('Stop added to the draft', 'added');
    await added.getByText('The draft now contains 1 stop occurrence.').waitFor();
    await added.getByRole('button', { name: 'Return to draft' }).click();
    await page.goBack();
    await inspector.waitFor();
    await page.goForward();
    await button('Resume unsaved edits').click();
    await draftList.first().waitFor();
    assert.match(await draftList.first().innerText(), /West interchange/);
    assert.equal(versionRequests, 0);
    await editorForm.getByLabel('Add stop occurrence').selectOption('west');
    await addStop.click();
    const duplicate = await notice('This stop is already added', 'duplicate');
    await duplicate.getByRole('button', { name: 'Return to draft' }).click();
    assert.equal(await draftList.count(), 1);
    await addStop.click();
    await duplicate.getByRole('button', { name: 'Add repeat visit' }).click();
    await added.getByText('The draft now contains 2 stop occurrences.').waitFor();
    await added.getByRole('button', { name: 'Close stop details' }).click();
    assert.equal(await draftList.count(), 2);
    for (const id of ['East', 'North']) {
      await editorForm.getByLabel('Add stop occurrence').selectOption(id);
      await addStop.click();
      await added.getByRole('button', { name: 'Return to draft' }).click();
    }
    const leg = editorForm.getByLabel('Draw leg');
    await leg.selectOption('2');
    await editorForm.getByLabel('Latitude', { exact: true }).fill('5.635');
    await editorForm.getByLabel('Longitude', { exact: true }).fill('-0.202');
    await editorForm.getByRole('button', { name: 'Add waypoint by coordinates' }).click();
    await editorForm
      .getByRole('button', { name: 'Confirm this leg follows the planned road' })
      .click();
    const secondVisit = editorForm.getByRole('button', {
      name: 'Remove occurrence 2: West interchange',
    });
    const removal = page.getByRole('dialog', { name: 'Remove this stop?', exact: true });
    await secondVisit.click();
    await removal.getByText('3 stops · Revalidate after removal').waitFor();
    await box(removal, [415, 212, 650, 600], 'remove confirmation');
    await box(removal.locator('.rk-removal-impact'), [443, 320, 594, 104], 'draft impact');
    await box(
      removal.getByRole('button', { name: 'Remove stop', exact: true }),
      [675, 710, 362, 42],
      'remove action',
    );
    assert.equal(
      await removal
        .locator('.rk-removal-impact')
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      theme === 'light' ? 'rgb(255, 240, 241)' : 'rgb(50, 29, 36)',
    );
    if (process.env.OPS_EVIDENCE_DIR)
      await removal.screenshot({
        path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-remove.png',
      });
    await removal.getByRole('button', { name: 'Keep stop' }).click();
    assert.equal(await draftList.count(), 4);
    await secondVisit.click();
    await page.keyboard.press('Escape');
    await removal.waitFor({ state: 'hidden' });
    await secondVisit.click();
    await removal.getByRole('button', { name: 'Remove stop', exact: true }).click();
    await editorForm.getByRole('status').filter({ hasText: 'West interchange removed.' }).waitFor();
    assert.deepEqual(await draftList.locator('span:first-child').allTextContents(), [
      'West interchange',
      'East',
      'North',
    ]);
    assert.match(await leg.locator('option').first().innerText(), /0 waypoints, needs review/);
    assert.match(await leg.locator('option').last().innerText(), /1 waypoint, confirmed/);
    for (const remaining of [2, 1, 0]) {
      await draftList.last().getByRole('button').click();
      await removal
        .getByText(
          remaining + ' ' + (remaining === 1 ? 'stop' : 'stops') + ' · Revalidate after removal',
        )
        .waitFor();
      await removal.getByRole('button', { name: 'Remove stop', exact: true }).click();
      assert.equal(await draftList.count(), remaining);
    }
    const createVersion = editorForm.getByRole('button', { name: 'Save version', exact: true });
    await createVersion.click();
    const invalidDraft = await notice('Draft changes need review', 'review-required');
    await invalidDraft.getByText('Add at least two stop occurrences.').waitFor();
    await invalidDraft.getByText('—', { exact: true }).waitFor();
    await invalidDraft.getByRole('button', { name: 'Continue editing' }).click();
    for (const stop of ['North', 'west']) {
      await editorForm.getByLabel('Add stop occurrence').selectOption(stop);
      await addStop.click();
      await added.getByRole('button', { name: 'Return to draft' }).click();
    }
    await editorForm
      .getByRole('button', { name: 'Confirm this leg follows the planned road' })
      .click();
    await editorForm.getByRole('button', { name: 'Import stops' }).click();
    const fileDialog = page.getByRole('dialog', { name: 'Choose an import file' });
    const fileInput = fileDialog.getByLabel('Route stops CSV');
    const upload = async (csv) =>
      fileInput.setInputFiles({
        name: 'corridor.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csv),
      });
    await fileDialog.getByRole('button', { name: 'View CSV template' }).click();
    const format = await notice('Route-stop import template', 'import-template');
    const downloading = page.waitForEvent('download');
    await format.getByRole('link', { name: 'Download CSV template' }).click();
    const download = await downloading;
    assert.equal(download.suggestedFilename(), 'route-stops.csv');
    assert.equal(await readFile(await download.path(), 'utf8'), 'sequence,stop_name\r\n');
    await format.getByRole('button', { name: 'Back to import' }).click();
    await upload('sequence,stop_name,planned_time\n1,North,08:00');
    await fileDialog.getByText(/This import saves stop order only/).waitFor();
    const reviewFile = fileDialog.getByRole('button', { name: 'Review file' });
    assert.equal(await reviewFile.isDisabled(), true);
    await upload('sequence,stop_name\n');
    await fileDialog.getByText(/0 rows · 0 valid · 0 skipped/).waitFor();
    assert.equal(await reviewFile.isDisabled(), true);
    const csv =
      '\uFEFFsequence,stop_name\r\n1,West interchange\r\n2,Unavailable stop\r\n3,"East"\r\n';
    await upload(csv);
    await fileDialog.getByText(/3 rows · 2 valid · 1 skipped/).waitFor();
    await notice('Choose an import file', 'import-choose');
    await reviewFile.click();
    const replacement = await notice('Replace draft stops?', 'import-review');
    await replacement.getByText('1 skipped row', { exact: true }).click();
    await replacement.getByText(/Row 3 · Unavailable stop/).waitFor();
    await replacement.getByText('2 ordered stops', { exact: true }).click();
    assert.deepEqual(await replacement.locator('ol').first().locator('li').allTextContents(), [
      'West interchange',
      'East',
    ]);
    await replacement.getByRole('button', { name: 'Back', exact: true }).click();
    await fileDialog.getByRole('button', { name: 'Cancel' }).click();
    assert.deepEqual(await draftList.locator('span:first-child').allTextContents(), [
      'North',
      'West interchange',
    ]);
    await editorForm.getByRole('button', { name: 'Import stops' }).click();
    await upload(csv);
    await reviewFile.click();
    await replacement.getByRole('button', { name: 'Import 2 valid stops' }).click();
    const imported = await notice('Stops imported', 'import-done');
    await imported.getByRole('button', { name: 'Return to draft' }).click();
    assert.deepEqual(await draftList.locator('span:first-child').allTextContents(), [
      'West interchange',
      'East',
    ]);
    assert.match(await leg.locator('option').first().innerText(), /0 waypoints, needs review/);
    assert.equal(versionRequests, 0);
    await createVersion.click();
    await invalidDraft.getByText('Review leg 1 from West interchange to East.').waitFor();
    await page.keyboard.press('Escape');
    await editorForm
      .getByRole('button', { name: 'Confirm this leg follows the planned road' })
      .click();
    await createVersion.click();
    const saveReview = await notice('Save a route version?', 'save-review');
    await saveReview.getByText('2 ordered stops · 1 reviewed leg', { exact: false }).waitFor();
    await saveReview.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(versionRequests, 0);
    await createVersion.click();
    await saveReview.getByRole('button', { name: 'Save version' }).click();
    await editorForm.getByText('Fixture response interrupted').waitFor();
    await createVersion.click();
    await saveReview.getByRole('button', { name: 'Save version' }).click();
    const saved = await notice('Route version saved', 'version-saved');
    await saved.getByText('Saved version · Unpublished · Revision 7').waitFor();
    await saved.getByRole('button', { name: 'Continue editing' }).click();
    await editorForm.waitFor();
    assert.equal(await draftList.count(), 2);
    assert.match(await draftList.first().innerText(), /West interchange/);
    assert.match(await draftList.last().innerText(), /East/);
    await createVersion.click();
    await saveReview.getByText('2 ordered stops · 1 reviewed leg', { exact: false }).waitFor();
    await saveReview.getByRole('button', { name: 'Close version review' }).click();
    assert.equal(versionRequests, 2);
    await createVersion.click();
    await saveReview.getByRole('button', { name: 'Save version' }).click();
    await saved.getByRole('button', { name: 'Close saved version' }).click();
    assert.equal(await draftList.count(), 2);
    assert.equal(versionRequests, 2);
    await editorForm.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: /Revision 7/ }).waitFor();
    assert.equal(versionRequests, 2);
    for (const destination of ['console', 'directory']) {
      if (destination === 'directory') {
        savedDraft = {
          ...savedDraft,
          id: 'next-draft',
          state: 'draft',
          revision: 8,
          editToken: 'fixture-draft-8',
        };
        await page.goto(origin + '/network?step=patterns&route=one&pattern=return');
        await page.getByRole('button', { name: /Revision 8/ }).click();
      }
      await button('Publish revision').click();
      const publishForm = page.getByRole('dialog', { name: 'Publish pattern version' });
      await publishForm.getByLabel('Effective from (Accra time, GMT)').fill('2032-01-05T08:00');
      if (destination === 'console') {
        await publishForm.getByRole('button', { name: 'Publish', exact: true }).click();
        await publishForm.getByRole('alert').waitFor();
        assert.equal(publishRequests, 0);
      }
      await publishForm.getByLabel('Reason').fill('Isolated publication check');
      const review = page.getByRole('dialog', { name: 'Publish this route?', exact: true });
      await publishForm.getByRole('button', { name: 'Publish', exact: true }).click();
      const before = publishRequests;
      await review.getByRole('button', { name: 'Return to route' }).click();
      assert.equal(
        await publishForm.getByLabel('Reason').inputValue(),
        'Isolated publication check',
      );
      assert.equal(publishRequests, before);
      await publishForm.getByRole('button', { name: 'Publish', exact: true }).click();
      await review.getByRole('button', { name: 'Close publication review' }).click();
      await publishForm.getByRole('button', { name: 'Publish', exact: true }).click();
      const expectedService =
        destination === 'console'
          ? 'Recurring departures: 0 · Headway: —'
          : 'Recurring departures: 2 · Headway: 25 min';
      await review.getByText(expectedService, { exact: true }).waitFor();
      await box(review, [415, 237, 650, 550], 'publication confirmation');
      await box(
        review.locator('.rk-pub-card').first(),
        [443, 345, 594, 120],
        'publication summary',
      );
      await box(review.locator('footer'), [443, 709, 594, 42], 'publication actions');
      if (destination === 'console' && process.env.OPS_EVIDENCE_DIR)
        await review.screenshot({
          path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-publish.png',
        });
      await review.getByRole('button', { name: 'Publish route' }).click();
      if (destination === 'console') {
        await publishForm.getByText('Publication response interrupted').waitFor();
        await publishForm.getByRole('button', { name: 'Publish', exact: true }).click();
        await review.getByRole('button', { name: 'Publish route' }).click();
      }
      const receipt = page.getByRole('dialog', { name: 'Route published', exact: true });
      await receipt.getByText(/return · Effective .*2032/).waitFor();
      await receipt.getByText(/Published .*2026/).waitFor();
      await receipt.getByText(expectedService, { exact: true }).waitFor();
      await box(receipt, [415, 242, 650, 540], 'publication receipt');
      await box(receipt.locator('.rk-pub-card').first(), [443, 441, 594, 124], 'receipt summary');
      await box(receipt.locator('footer'), [443, 707, 594, 42], 'receipt actions');
      if (destination === 'console' && process.env.OPS_EVIDENCE_DIR)
        await receipt.screenshot({
          path: process.env.OPS_EVIDENCE_DIR + '/' + theme + '-published.png',
        });
      await receipt
        .getByRole('button', {
          name: destination === 'console' ? 'View route console' : 'Return to routes',
        })
        .click();
      if (destination === 'console') await page.waitForURL('**/network?step=routes&route=one');
    }
    assert.equal(publishRequests, 3);
    assert.equal(publications.size, 2);
    await selectTab('Schedule');
    await checkCards('schedule', ['Weekdays', '06:00–06:45', '22.5 min']);
    await selectTab('Vehicles');
    await checkCards('vehicles', ['—', '2', '28 seats']);
    await inspector.getByText('Live', { exact: true }).waitFor();
    await inspector.getByRole('button', { name: 'Edit route' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit route' });
    await editor.getByLabel('Description').fill('Updated in isolated fixture');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: /Test corridor Updated in isolated fixture/ }).waitFor();
    assert.equal(patchCount, 1);
    await selectTab('Alerts');
    await button('Retry incident count').waitFor();
    assert.deepEqual(await inspector.locator('dd').allTextContents(), [
      '—',
      'Late arrival recorded',
      'Over capacity',
    ]);
    incidentsAvailable = true;
    await button('Retry incident count').click();
    await checkCards('alerts', ['2', 'Late arrival recorded', 'Over capacity']);
    await page.getByRole('button', { name: /Unscheduled route/ }).click();
    const noRuns = region('Unscheduled route');
    await noRuns.getByText('No active service', { exact: true }).waitFor();
    assert.deepEqual(await noRuns.locator('dd').allTextContents(), ['0', '—', '—']);
    await noRuns.getByRole('button', { name: 'Vehicles', exact: true }).click();
    await noRuns.getByText('Active fleet', { exact: true }).waitFor();
    assert.deepEqual(await noRuns.locator('dd').allTextContents(), ['—', '0', '—']);
    await noRuns.getByRole('button', { name: 'Schedule', exact: true }).click();
    const other = region('Unscheduled route');
    await other.getByText('None scheduled', { exact: true }).waitFor();
    assert.deepEqual(await other.locator('dd').allTextContents(), ['None scheduled', '—', '—']);
    await other.getByRole('link', { name: 'Manage departures', exact: true }).click();
    await page.waitForURL('**/network?step=schedules&route=two');
    await page.getByRole('heading', { name: 'Recurring departures' }).waitFor();
    await page.getByRole('link', { name: 'Back to routes' }).click();
    await page.waitForURL('**/network?route=two');
    await other.getByRole('link', { name: 'Open route console' }).waitFor();
    boardAvailable = false;
    await page.goto(origin + '/network');
    await page
      .getByRole('status', { name: 'Visible map layers' })
      .filter({ hasText: 'Stop markers shown: 8. Vehicle markers unavailable' })
      .waitFor({ state: 'attached' });
    await selectTab('Vehicles');
    await inspector.getByText('Active fleet', { exact: true }).waitFor();
    assert.deepEqual(await inspector.locator('dd').allTextContents(), ['—', '—', '—']);
    await button('Add route').click();
    const newDraft = await notice('Create a new route draft?', 'new-confirm');
    await newDraft.getByText('0 stops · add or import after creation').waitFor();
    await newDraft.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(newRouteRequests, 0);
    await button('Add route').click();
    await newDraft.getByRole('button', { name: 'Create draft', exact: true }).click();
    const routeForm = page.getByRole('dialog', { name: 'Create route', exact: true });
    const nameField = routeForm.getByLabel('Name', { exact: true });
    assert.equal(await nameField.inputValue(), '');
    await nameField.fill('Temporary name');
    await routeForm.getByRole('button', { name: 'Use existing route settings' }).click();
    const setup = await notice('Configure the new draft', 'new-setup');
    const source = setup.getByLabel('Source route');
    assert.equal(await source.inputValue(), 'one');
    await setup.getByText('Weekdays · 06:00–06:45').waitFor();
    await source.selectOption('two');
    await setup.getByText('No scheduled departures', { exact: true }).waitFor();
    await source.selectOption('');
    await setup.getByText('—', { exact: true }).waitFor();
    assert.equal(
      await setup.getByRole('button', { name: 'Use route settings' }).isDisabled(),
      true,
    );
    await page.keyboard.press('Escape');
    await setup.waitFor({ state: 'hidden' });
    assert.equal(await nameField.inputValue(), 'Temporary name');
    await routeForm.getByRole('button', { name: 'Use existing route settings' }).click();
    await setup.getByRole('button', { name: 'Use route settings' }).click();
    assert.equal(await nameField.inputValue(), 'Test corridor');
    assert.equal(
      await routeForm.getByLabel('Description').inputValue(),
      'Updated in isolated fixture',
    );
    assert.equal(
      await routeForm.getByLabel('Accept driver route-change requests').isChecked(),
      true,
    );
    assert.equal(newRouteRequests, 0);
    await nameField.fill('Second corridor');
    await routeForm.getByRole('button', { name: 'Create', exact: true }).click();
    await routeForm.getByText('Route creation response interrupted').waitFor();
    assert.equal(await nameField.isDisabled(), true);
    await routeForm.getByRole('button', { name: 'Cancel', exact: true }).click();
    await button('Add route').click();
    assert.equal(await nameField.inputValue(), 'Second corridor');
    assert.equal(await nameField.isDisabled(), true);
    await routeForm.getByRole('button', { name: 'Create', exact: true }).click();
    await page.waitForURL('**/network?step=routes&route=second-corridor');
    await page
      .getByLabel('Working route')
      .locator('option:checked')
      .filter({ hasText: 'Second corridor' })
      .waitFor({ state: 'attached' });
    assert.equal(newRouteRequests, 2);
    assert.deepEqual(createdRoute.patternIds, []);
    const corridors = page.getByRole('table').filter({ hasText: 'Driver requests' });
    assert.equal(
      await corridors
        .getByRole('row')
        .filter({ hasText: 'Second corridor' })
        .getByRole('cell')
        .nth(1)
        .innerText(),
      '0',
    );
    assert.equal(
      await corridors
        .getByRole('row')
        .filter({ hasText: 'Unscheduled route' })
        .getByRole('cell')
        .nth(1)
        .innerText(),
      '—',
    );
    await button('New route').click();
    await newDraft.getByRole('button', { name: 'Close new route confirmation' }).click();
    assert.equal(await page.getByLabel('Working route').inputValue(), 'second-corridor');
    await page.close();
    const companion = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await companion.addInitScript(restoreFixtureSession, theme);
    await companion.route('**/*', fixtureResponse);
    boardAvailable = true;
    await companion.goto(origin + '/network');
    await checkRouteMapLayers(companion, theme, true);
    await companion.getByRole('button', { name: /Unscheduled route/ }).click();
    await companion
      .getByRole('status', { name: 'Visible map layers' })
      .filter({ hasText: 'Stop markers shown: 3. Vehicle markers shown: 0' })
      .waitFor({ state: 'attached' });
    // Open the console from the bottom of the phone directory. The new
    // workspace should start at its heading with the same route selected.
    await companion.setViewportSize({ width: 390, height: 844 });
    await companion
      .getByRole('button', { name: /Test corridor Updated in isolated fixture/ })
      .tap();
    const openConsole = companion.getByRole('link', { name: 'Open route console' });
    await openConsole.scrollIntoViewIfNeeded();
    assert.ok(await companion.evaluate(() => scrollY > 0));
    await openConsole.tap();
    const workingRoute = companion.getByLabel('Working route');
    await workingRoute.waitFor();
    assert.equal(await workingRoute.inputValue(), 'one');
    assert.equal(await companion.evaluate(() => scrollY), 0);
    for (const width of [320, 390]) {
      await companion.setViewportSize({ width, height: 844 });
      const fits = await companion
        .locator('.network-grid .data-table')
        .evaluate(
          (table) =>
            table.scrollWidth <= table.parentElement.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth,
        );
      assert.ok(fits, 'Route actions must fit on a phone');
    }
    await companion.getByLabel('Setup step').selectOption('schedules');
    const week = companion.getByRole('region', { name: 'Weekly timetable' });
    await week.waitFor();
    await week.getByRole('button', { name: 'Next week' }).tap();
    await week.getByRole('button', { name: 'This week' }).tap();
    await companion.getByRole('button', { name: 'Copy schedule' }).first().tap();
    const create = companion.getByRole('dialog', { name: 'Create schedule' });
    await create.getByLabel('Departure', { exact: true }).fill('18:40');
    await create.getByText(/Check the morning window/).waitFor();
    await create.getByRole('button', { name: 'Cancel' }).tap();
    await workingRoute.selectOption('two');
    await companion.waitForURL((url) => url.searchParams.get('route') === 'two');
    await week.waitFor({ state: 'detached' });
    assert.equal(await week.count(), 0);
    assert.equal(await companion.getByRole('button', { name: 'New schedule' }).isDisabled(), true);
    await workingRoute.selectOption('one');
    await companion.waitForURL((url) => url.searchParams.get('route') === 'one');
    await week.waitFor();
    await companion.getByRole('button', { name: 'New schedule' }).tap();
    assert.equal(await create.getByLabel('Departure', { exact: true }).inputValue(), '06:30');
    assert.equal(await create.getByLabel('Published pattern version').inputValue(), '');
    await create.getByRole('button', { name: 'Cancel' }).tap();
    await companion.goto(origin + '/network?step=routes&route=second-corridor');
    await checkRouteFormLayout(companion, theme);
    assert.equal(newRouteRequests, 2);
    await companion.close();
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
