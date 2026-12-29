import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Network } from './Network';
const { get, post, session, account } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  return {
    get,
    post,
    account: { role: 'admin', isSuperadmin: false },
    session: { client: { GET: get, POST: post } },
  };
});
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session, account }) }));
vi.mock('../components/LiveMap', () => ({ LiveMap: () => <div>Map mounted</div> }));
function Location() {
  const location = useLocation(),
    navigate = useNavigate();
  return (
    <>
      <output aria-label="Workspace location">{location.search}</output>
      <button onClick={() => navigate(-1)}>Go back</button>
    </>
  );
}
function show(url = '/network') {
  return render(
    <FluentProvider theme={trotxiLight} data-theme="light">
      <MemoryRouter initialEntries={[url]}>
        <Location />
        <Network />
      </MemoryRouter>
    </FluentProvider>,
  );
}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
beforeEach(() => {
  account.isSuperadmin = false;
  get.mockReset().mockResolvedValue({ data: { data: [] } });
});
describe('Route setup', () => {
  it.each([false, true])(
    'keeps pricing visible and separates finance access from publishing (superadmin %s)',
    async (elevated) => {
      account.isSuperadmin = elevated;
      get.mockImplementation(async (path) => {
        const data: Record<string, unknown> = {
          '/v1/ops/audit/access-options': {
            routePermissions: [{ scope: 'publish_routes', currentAccess: 'granted' }],
          },
          '/v1/ops/routes': [{ id: 'a', name: 'Test corridor', archived: false }],
          '/v1/ops/plan-pricing': [
            {
              plan: 'monthly',
              ridesPerPeriod: 40,
              priceMultiplierBp: 10000,
              takeRateBp: 0,
              creditPerRide: { amountMinor: 100, currency: 'GHS' },
            },
          ],
        };
        return { data: { data: data[path] ?? [] } };
      });
      show('/network?route=a&step=fares');
      await screen.findByText('No fare has been published for this corridor.');
      const fare = screen.getByRole('button', { name: 'New fare' });
      if (elevated) expect(fare).toBeEnabled();
      else {
        expect(fare).toBeDisabled();
        expect(screen.getByText(/Only superadmins/)).toBeVisible();
      }
      fireEvent.click(screen.getByText('Advanced and previous settings'));
      fireEvent.click(screen.getByRole('button', { name: 'Legacy plan pricing' }));
      expect(await screen.findByText('monthly')).toBeVisible();
      const edit = screen.getByRole('button', { name: 'Edit' });
      if (elevated) expect(edit).toBeEnabled();
      else expect(edit).toBeDisabled();
    },
  );

  it('keeps shared tools available and defers legacy pricing and the map', async () => {
    show('/network?step=routes');
    expect(screen.getByText('Build the route')).toBeInTheDocument();
    expect(screen.getByText('Set the offer')).toBeInTheDocument();
    expect(screen.queryByText('Map mounted')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show map' }));
    expect(await screen.findByText('Map mounted')).toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith('/v1/ops/plan-pricing', expect.anything());
    expect(
      screen.getByText('Advanced and previous settings').closest('details'),
    ).not.toHaveAttribute('open');
  });
  it('persists the route and step in the URL, scopes departures and keeps failed legacy reads separate', async () => {
    get.mockImplementation(async (path: string) =>
      path === '/v1/ops/plan-pricing'
        ? { error: { error: { message: 'Legacy unavailable' } } }
        : {
            data: {
              data:
                path === '/v1/ops/routes'
                  ? [
                      { id: 'a', name: 'Madina to Circle', patternIds: ['pa'], archived: false },
                      { id: 'b', name: 'Adenta to Airport', patternIds: ['pb'], archived: false },
                    ]
                  : path === '/v1/ops/route-patterns'
                    ? [
                        { id: 'pa', routeId: 'a', direction: 'outbound', publishedVersionId: 'va' },
                        { id: 'pb', routeId: 'b', direction: 'outbound', publishedVersionId: 'vb' },
                      ]
                    : path === '/v1/ops/service-schedules'
                      ? [
                          {
                            id: 'sa',
                            patternId: 'pa',
                            serviceWindow: 'morning',
                            localDeparture: '06:30',
                            weekdays: [1],
                            effectiveFrom: '2020-01-01',
                          },
                          {
                            id: 'sb',
                            patternId: 'pb',
                            serviceWindow: 'evening',
                            localDeparture: '17:00',
                            weekdays: [1],
                            effectiveFrom: '2020-01-01',
                          },
                        ]
                      : [],
            },
          },
    );
    show('/network?route=a&step=schedules');
    expect(await screen.findByText('06:30')).toBeInTheDocument();
    expect(screen.queryByText('17:00')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Working route')).toHaveValue('a');
    expect(screen.getByLabelText('Route setup checklist')).toHaveTextContent(
      'Both directions publishedReview',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fares' }));
    expect(screen.getByLabelText('Workspace location')).toHaveTextContent('route=a&step=fares');
    fireEvent.click(screen.getByText('Advanced and previous settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Legacy plan pricing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Legacy unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Departures' }));
    expect(await screen.findByText('06:30')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Working route'), { target: { value: 'b' } });
    expect(await screen.findByText('17:00')).toBeInTheDocument();
    expect(screen.queryByText('06:30')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    await waitFor(() => expect(screen.getByLabelText('Working route')).toHaveValue('a'));
  });
});

describe('Service periods', () => {
  const current = {
    id: 'jan',
    departureId: 'bus',
    patternId: 'out',
    patternVersionId: 'current',
    serviceWindow: 'morning',
    localDeparture: '06:30',
    weekdays: [1, 3, 5],
    timeZone: 'Africa/Accra',
    plannedDurationMinutes: 45,
    effectiveFrom: '2031-12-01',
    effectiveTo: '2031-12-31' as string | null,
  };
  const next = { ...current, id: 'newer', effectiveFrom: '2032-01-01', effectiveTo: '2032-01-31' };
  function setup({
    publish = true,
    archived = false,
    version = 'current',
    rows = [current],
    concurrent = false,
  } = {}) {
    post.mockReset().mockImplementation(async (_, { body }) => ({
      response: { status: 201 },
      data: {
        data: { ...body, id: 'saved', departureId: body.departure.departureId ?? 'new-bus' },
      },
    }));
    get.mockImplementation(async (path, options) => {
      const query = options.params.query;
      const data: Record<string, unknown> = {
        '/v1/ops/audit/access-options': {
          routePermissions: [
            { scope: publish ? 'publish_routes' : 'edit_route_drafts', currentAccess: 'granted' },
          ],
        },
        '/v1/ops/routes': [{ id: 'a', name: 'Madina to Circle', archived }],
        '/v1/ops/route-patterns': [
          { id: 'out', routeId: 'a', direction: 'outbound', publishedVersionId: version },
          { id: 'back', routeId: 'a', direction: 'return', publishedVersionId: 'back-version' },
        ],
        '/v1/ops/service-schedules': query?.cursor ? [next] : rows,
      };
      return {
        data: {
          data: data[path] ?? [],
          page: { nextCursor: concurrent && query?.routeId && !query.cursor ? 'added' : null },
        },
      };
    });
    show('/network?route=a&step=schedules');
  }
  async function open() {
    fireEvent.click(await screen.findByRole('button', { name: 'Add next period' }));
    const start = await screen.findByLabelText('First service date');
    const end = screen.getByLabelText('Last service date (inclusive)');
    const save = screen.getByRole('button', { name: 'Save period' });
    return { start, end, save };
  }

  it.each([
    ['morning', 'Review'],
    ['evening', 'Configured'],
  ])('checks a morning outbound paired with a %s return', async (serviceWindow, expected) => {
    const out = { ...current, effectiveFrom: '2020-01-01', effectiveTo: null };
    setup({
      rows: [
        out,
        {
          ...out,
          id: 'other',
          departureId: 'other-bus',
          patternId: 'back',
          patternVersionId: 'back-version',
          serviceWindow,
          localDeparture: serviceWindow === 'morning' ? '08:00' : '17:30',
        },
      ],
    });
    const departure = await screen.findByText('06:30');
    expect(departure.closest('td')).toHaveTextContent('06:30 Accra · 45 min to terminal');
    expect(screen.getByLabelText('Route setup checklist')).toHaveTextContent(
      'Morning and evening departures in opposite directions' + expected,
    );
  });

  async function newSchedule() {
    await screen.findByText('06:30');
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }));
    return await screen.findByLabelText('Published pattern version');
  }

  it('suggests evening returns, respects manual changes and blocks empty service ranges', async () => {
    setup();
    const version = await newSchedule();
    expect(screen.getByText(/Set an end date if you plan/)).toBeVisible();
    const time = screen.getByLabelText('Departure');
    const window = screen.getByLabelText('Service window');
    fireEvent.change(version, { target: { value: 'back-version' } });
    expect(window).toHaveValue('evening');
    expect(time).toHaveValue('17:30');
    fireEvent.change(time, { target: { value: '18:30' } });
    fireEvent.change(version, { target: { value: 'current' } });
    expect(window).toHaveValue('evening');
    expect(time).toHaveValue('18:30');
    fireEvent.change(screen.getByLabelText('Effective from (service date)'), {
      target: { value: '2032-01-03' },
    });
    const end = screen.getByLabelText('Effective to (optional)');
    const create = screen.getByRole('button', { name: 'Create' });
    fireEvent.change(end, { target: { value: '2032-01-02' } });
    expect(create).toBeDisabled();
    fireEvent.change(end, { target: { value: '2032-01-04' } });
    expect(screen.getByText(/Include at least one operating day/)).toBeVisible();
    expect(create).toBeDisabled();
    fireEvent.change(end, { target: { value: '2032-01-05' } });
    expect(create).toBeEnabled();
    for (const name of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
      fireEvent.click(screen.getByRole('checkbox', { name }));
    expect(create).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps one new departure across a lost receipt, closing, reopening and retrying', async () => {
    setup();
    post.mockRejectedValueOnce(new Error('Lost response')).mockResolvedValueOnce({
      response: { status: 201 },
      data: { data: { id: 'wrong' } },
    });
    const version = await newSchedule();
    fireEvent.change(version, { target: { value: 'back-version' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await screen.findByText('Lost response');
    expect(version).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await newSchedule()).toHaveValue('back-version');
    expect(screen.getByLabelText('Departure')).toHaveValue('17:30');
    const retry = screen.getByRole('button', { name: 'Retry schedule' });
    fireEvent.click(retry);
    await screen.findByText(/No matching receipt/);
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).toHaveBeenCalledTimes(3);
    const original = post.mock.calls[0]![1];
    expect(original.params.header['Idempotency-Key']).toBeTruthy();
    expect(original.body.departure).toEqual({ kind: 'new' });
    for (const [, retry] of post.mock.calls.slice(1))
      expect(retry).toMatchObject({ params: original.params, body: original.body });
  });

  it('unlocks a rejected new departure and allows corrected terms', async () => {
    setup();
    post.mockResolvedValueOnce({
      response: { status: 400 },
      error: { error: { message: 'Invalid schedule' } },
    });
    const version = await newSchedule();
    fireEvent.change(version, { target: { value: 'current' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await screen.findByText('Invalid schedule');
    expect(version).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Departure'), { target: { value: '06:45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post.mock.calls[1]![1].params.header['Idempotency-Key']).not.toEqual(
      post.mock.calls[0]![1].params.header['Idempotency-Key'],
    );
    expect(post.mock.calls[1]![1].body.localDeparture).toBe('06:45');
  });

  it('removes stale last-date errors for open-ended service and rejects a different receipt', async () => {
    setup();
    post.mockResolvedValueOnce({ response: { status: 201 }, data: { data: next } });
    const { end, save } = await open();
    const ongoing = screen.getByRole('checkbox', { name: 'No end date' });
    fireEvent.blur(end, { relatedTarget: ongoing });
    expect(await screen.findByText(/Check these fields/)).toBeVisible();
    fireEvent.click(ongoing);
    expect(screen.queryByText(/Check these fields/)).toBeNull();
    fireEvent.click(save);
    await screen.findByText(/No matching receipt/);
    expect(screen.queryByText(/saved from/)).toBeNull();
  });

  it('keeps the bus and operating details, blocks overlaps and checks inclusive operating dates', async () => {
    setup();
    const { start, end, save } = await open();
    expect(start).toHaveValue('2032-01-01');
    expect(save).toBeDisabled();
    fireEvent.change(start, { target: { value: '2031-12-31' } });
    fireEvent.change(end, { target: { value: '2032-01-31' } });
    expect(save).toBeDisabled();
    fireEvent.change(start, { target: { value: '2032-01-01' } });
    fireEvent.change(end, { target: { value: '2032-01-01' } });
    expect(await screen.findByText(/Include at least one operating day/)).toBeVisible();
    expect(save).toBeDisabled();
    fireEvent.change(start, { target: { value: '2032-01-02' } });
    expect(save).toBeDisabled();
    fireEvent.change(end, { target: { value: '2032-01-02' } });
    expect(save).toBeEnabled();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(save);
    expect(await screen.findByText(/saved from 2032-01-02 through 2032-01-02/)).toBeVisible();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toBe('/v1/ops/service-schedules');
    expect(post.mock.calls[0]![1].body).toEqual({
      departure: { kind: 'existing', departureId: 'bus' },
      patternVersionId: 'current',
      serviceWindow: 'morning',
      localDeparture: '06:30',
      weekdays: [1, 3, 5],
      plannedDurationMinutes: 45,
      timeZone: 'Africa/Accra',
      effectiveFrom: '2032-01-02',
      effectiveTo: '2032-01-02',
    });
  });

  it('checks the last page for a newly created period before saving', async () => {
    setup({ concurrent: true });
    const { end, save } = await open();
    fireEvent.change(end, { target: { value: '2032-01-31' } });
    fireEvent.click(save);
    expect(await screen.findByText(/departure periods changed/)).toBeVisible();
    expect(get).toHaveBeenCalledWith(
      '/v1/ops/service-schedules',
      expect.objectContaining({
        params: expect.objectContaining({ query: { routeId: 'a', cursor: 'added', limit: 200 } }),
      }),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('ends an uncertain retry when the API confirms another period overlaps', async () => {
    setup();
    const message = 'This departure already has a period covering those dates.';
    post.mockRejectedValueOnce(new Error('Lost response')).mockResolvedValueOnce({
      response: { status: 409 },
      error: { error: { code: 'schedule_period_overlap', message } },
    });
    const { start, end, save } = await open();
    fireEvent.change(end, { target: { value: '2032-01-31' } });
    fireEvent.click(save);
    await screen.findByText('Lost response');
    fireEvent.click(screen.getByRole('button', { name: 'Retry same period' }));
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByText(/Save unconfirmed/)).toBeNull();
    expect(screen.queryByText(/saved from/)).toBeNull();
    expect(start).toBeEnabled();
    expect(end).toBeEnabled();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]![1].params).toEqual(post.mock.calls[0]![1].params);
    fireEvent.change(end, { target: { value: '2032-02-01' } });
    expect(screen.queryByText(message)).toBeNull();
  });

  it('only continues the latest period and retries an open-ended save with one key', async () => {
    setup({ rows: [next, current] });
    post.mockRejectedValueOnce(new Error('Lost response'));
    const { start, end, save } = await open();
    expect(start).toHaveValue('2032-02-01');
    fireEvent.click(screen.getByRole('checkbox', { name: 'No end date' }));
    expect(end).toBeDisabled();
    fireEvent.click(save);
    expect(await screen.findByText('Lost response')).toBeVisible();
    expect(start).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry same period' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    const [first, second] = post.mock.calls.map((c) => c[1]);
    expect(first.params.header['Idempotency-Key']).toBeTruthy();
    expect(first.body.effectiveTo).toBeNull();
    expect(second).toMatchObject({ params: first.params, body: first.body });
    await screen.findByText(/saved from 2032-02-01 onward/);
  });

  it.each([
    ['draft access only', { publish: false }],
    ['archived route', { archived: true }],
    ['superseded direction', { version: 'replacement' }],
    ['ongoing service', { rows: [{ ...current, effectiveTo: null }] }],
  ] as const)('does not create another period for %s', async (_, options) => {
    setup('rows' in options ? { rows: [...options.rows] } : options);
    expect(await screen.findByText('06:30')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Add next period' })).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });
});
