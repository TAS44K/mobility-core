import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '../generated/api';
import { trotxiLight } from '../theme';
import { Overview } from './Overview';

type OverviewData = components['schemas']['OpsOverview'];
const query = vi.hoisted(() => ({ current: {} as object }));
const api = vi.hoisted(() => ({ GET: vi.fn() }));
const session = vi.hoisted(() => ({ client: api }));

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
vi.mock('../hooks/useQuery', () => ({
  useQuery: (_: unknown, dependencies: unknown[]) =>
    ['morning', 'evening'].includes(String(dependencies[1]))
      ? query.current
      : { data: null, retry: vi.fn(), loading: false, error: '' },
}));
vi.mock('../components/LiveMap', () => ({
  LiveMap: ({ line }: { line: unknown[] }) => (
    <div>
      Map mounted <span>Line points {line.length}</span>
    </div>
  ),
}));

function data(status: 'scheduled' | 'active', positioned: boolean): OverviewData {
  return {
    generatedAt: '2026-09-25T06:00:00Z',
    window: 'morning',
    serviceDate: '2026-09-25',
    staleFixAfterSeconds: 300,
    tiles: {
      trips: 1,
      inProgress: status === 'active' ? 1 : 0,
      completed: 0,
      cancelled: 0,
      seatCapacity: 18,
      seatsConfirmed: 0,
      boarded: 0,
      noShows: 0,
      awaitingResolution: 0,
      staleGps: 0,
      unassigned: 0,
    },
    trips: [
      {
        tripId: 'test-trip',
        scheduledAt: '2026-09-25T06:30:00Z',
        status,
        patternId: 'test-pattern',
        patternVersionId: 'test-version',
        routeName: 'Circle - Madina',
        driverId: 'test-driver',
        driverName: 'Test Driver',
        vehicleId: 'test-vehicle',
        vehicleLabel: 'Test Bus',
        vehiclePlate: 'GT-1234',
        capacity: 18,
        confirmed: 0,
        boarded: 0,
        noShow: 0,
        reserved: 0,
        lastFixAt: positioned ? '2026-09-25T06:32:00Z' : null,
        fixAgeSeconds: positioned ? 0 : null,
        lastPosition: positioned ? { latitude: 5.6, longitude: -0.2 } : null,
        badge: 'on_time',
      },
    ],
  };
}

function show(overview: OverviewData | null, error = '') {
  query.current = { data: overview, loading: false, error, retry: vi.fn() };
  return render(
    <FluentProvider theme={trotxiLight} data-theme="light">
      <MemoryRouter>
        <Overview />
      </MemoryRouter>
    </FluentProvider>,
  );
}

describe('live operations density', () => {
  beforeEach(() => {
    api.GET.mockReset();
    api.GET.mockResolvedValue({
      data: {
        data: {
          geometryId: null,
          stops: [
            { ordinal: 1, location: { latitude: 5.6, longitude: -0.2 } },
            { ordinal: 2, location: { latitude: 5.7, longitude: -0.21 } },
          ],
        },
      },
    });
  });
  it('keeps the network map visible and routes healthy scheduled departures to Dispatch', () => {
    show(data('scheduled', false));
    expect(screen.getByText(/No buses are running or need attention/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View scheduled departures/ })).toHaveAttribute(
      'href',
      '/trips?date=2026-09-25',
    );
    expect(screen.getByRole('region', { name: 'Accra network live map' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Find a trip or driver' })).toBeInTheDocument();
  });

  it('shows the map and Ghana time once a driver reports on an active run', async () => {
    show(data('active', true));
    expect(await screen.findByText('Map mounted')).toBeInTheDocument();
    expect(screen.getByText('Seats occupied')).toBeInTheDocument();
    expect(screen.queryByText('Seats confirmed')).not.toBeInTheDocument();
    expect(screen.getByText(/06:30 am GMT/)).toBeInTheDocument();
    expect(screen.getAllByText('Circle - Madina')).toHaveLength(2);
    expect(screen.getByLabelText('Service date')).toHaveValue('2026-09-25');
    expect(screen.getByRole('link', { name: 'Open trip console' })).toHaveAttribute(
      'href',
      '/trips?date=2026-09-25&search=test-trip&trip=test-trip',
    );
  });

  it('keeps a map and explicit no-fix state for an active bus with no position', async () => {
    show(data('active', false));
    expect(screen.getByText('Map mounted')).toBeInTheDocument();
    expect(screen.getAllByText('No GPS fix')).toHaveLength(2);
    await waitFor(() => expect(screen.getByText('Line points 2')).toBeInTheDocument());
    expect(screen.getByText(/Showing the ordered stops/)).toBeInTheDocument();
  });

  it('loads the selected published geometry and falls back to stops if it fails', async () => {
    api.GET.mockImplementation(async (path: string) =>
      path === '/v1/route-geometries/{id}'
        ? {
            data: {
              data: {
                points: [
                  { latitude: 5.6, longitude: -0.2 },
                  { latitude: 5.65, longitude: -0.205 },
                  { latitude: 5.7, longitude: -0.21 },
                ],
              },
            },
          }
        : { data: { data: { geometryId: 'geometry', stops: [] } } },
    );
    const view = show(data('active', true));
    await waitFor(() => expect(screen.getByText('Line points 3')).toBeInTheDocument());
    expect(api.GET).toHaveBeenCalledTimes(2);
    view.unmount();

    api.GET.mockImplementation(async (path: string) =>
      path === '/v1/route-geometries/{id}'
        ? { error: { error: { message: 'geometry_unavailable' } } }
        : {
            data: {
              data: {
                geometryId: 'geometry',
                stops: [
                  { ordinal: 2, location: { latitude: 5.7, longitude: -0.21 } },
                  { ordinal: 1, location: { latitude: 5.6, longitude: -0.2 } },
                ],
              },
            },
          },
    );
    show(data('active', true));
    await waitFor(() => expect(screen.getByText('Line points 2')).toBeInTheDocument());
    expect(screen.getByText(/Showing the ordered stops/)).toBeInTheDocument();
  });

  it.each([
    { status: 'scheduled' as const, delay: 60_000 },
    { status: 'active' as const, delay: 15_000 },
  ])('refreshes $status trips quietly at the staggered cadence', ({ status, delay }) => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      show(data(status, false));
      const retry = (query.current as { retry: ReturnType<typeof vi.fn> }).retry;
      act(() => vi.advanceTimersByTime(10_000));
      expect(retry).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(delay * 1.1 - 10_000));
      expect(retry).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('keeps the last map visible if a later overview refresh fails', () => {
    show(data('active', true), 'Temporarily unavailable');
    expect(screen.getByText('Temporarily unavailable')).toBeInTheDocument();
    expect(screen.getByText('Map mounted')).toBeInTheDocument();
  });
});

it('previews an unassigned route before a driver starts sending GPS', async () => {
  const overview = data('scheduled', false);
  overview.trips[0].driverId = null;
  overview.trips[0].badge = 'unassigned';
  show(overview);
  expect(await screen.findByText('Map mounted')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Route preview' })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText('Line points 2')).toBeInTheDocument());
  expect(screen.getByText(/no live bus location/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open trip console' })).toHaveAttribute(
    'href',
    '/trips?date=2026-09-25&search=test-trip&trip=test-trip',
  );
});

it('lets Ops open the basemap even when no trips need monitoring', async () => {
  show(data('scheduled', false));
  expect(await screen.findByText('Map mounted')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Hide map' }));
  expect(screen.queryByText('Map mounted')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show map' }));
  expect(await screen.findByText('Map mounted')).toBeInTheDocument();
});

it('keeps the same map mounted during a background refresh', async () => {
  const overview = data('active', true);
  const view = show(overview);
  const map = await screen.findByText('Map mounted');
  await waitFor(() => expect(screen.getByText('Line points 2')).toBeInTheDocument());
  query.current = { ...query.current, loading: true };
  view.rerender(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Overview />
      </MemoryRouter>
    </FluentProvider>,
  );
  expect(screen.getByText('Map mounted')).toBe(map);
  expect(screen.queryByLabelText('Loading')).not.toBeInTheDocument();
});

it('does not poll a historical service day and keeps manual refresh available', () => {
  vi.useFakeTimers();
  try {
    show(data('active', false));
    const retry = (query.current as { retry: ReturnType<typeof vi.fn> }).retry;
    fireEvent.change(screen.getByLabelText('Service date'), {
      target: { value: '2000-01-01' },
    });
    act(() => vi.advanceTimersByTime(120_000));
    expect(retry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(retry).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('shows the reviewable workspace and distinguishes unavailable measurements from zero', async () => {
  show(null, 'Records unavailable');
  for (const name of ['Active trips', 'On-time', 'Seats occupied', 'Needs attention']) {
    expect(within(screen.getByRole('group', { name })).getByText('—')).toBeInTheDocument();
  }
  expect(await screen.findByText('Map mounted')).toBeInTheDocument();
  expect(screen.queryByText(/0 active/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
  expect(screen.getByText(/view its timeline/)).toBeInTheDocument();
});
