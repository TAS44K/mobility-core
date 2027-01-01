import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Trips } from './Trips';
import { dispatchDate, dispatchLink } from './dispatch-context';

const { get, session } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  return { get, session: { client: { GET: get, POST: post, PUT: vi.fn() } } };
});
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
vi.mock('../components/LiveMap', () => ({ LiveMap: () => <div>Map</div> }));

function NavigateAgain() {
  const navigate = useNavigate();
  return (
    <button onClick={() => navigate('/trips?date=2026-09-24&direction=outbound')}>
      Another window
    </button>
  );
}

function show(url: string) {
  return render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter initialEntries={[url]}>
        <NavigateAgain />
        <Trips />
      </MemoryRouter>
    </FluentProvider>,
  );
}

describe('dispatch navigation context', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (path: string) => ({
      data: {
        data:
          path === '/v1/ops/overview'
            ? { trips: [] }
            : path === '/v1/ops/trips/{id}/manifest'
              ? { riders: [] }
              : [],
      },
    }));
  });

  it('honors an explicit direction, including another date without remounting', async () => {
    show('/trips?date=2026-09-25&direction=return&search=old-trip');
    expect(screen.getByLabelText('From')).toHaveValue('2026-09-25');
    expect(screen.getByLabelText('To')).toHaveValue('2026-09-25');
    expect(screen.getByRole('tab', { name: 'Return' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Search trips' })).toHaveValue('old-trip');
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith(
        '/v1/ops/trips',
        expect.objectContaining({
          params: expect.objectContaining({
            query: { fromDate: '2026-09-25', toDate: '2026-09-25', limit: 200 },
          }),
        }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Another window' }));
    await waitFor(() => expect(screen.getByLabelText('From')).toHaveValue('2026-09-24'));
    expect(screen.getByLabelText('To')).toHaveValue('2026-09-24');
    expect(screen.getByRole('tab', { name: 'Outbound' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Search trips' })).toHaveValue('');
  });

  it('ignores malformed URL filters and preserves the normal dispatch defaults', async () => {
    show('/trips?date=2026-02-30&direction=wrong');
    const today = new Date().toISOString().slice(0, 10);
    expect(screen.getByLabelText('From')).toHaveValue(today);
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith(
        '/v1/ops/trips',
        expect.objectContaining({
          params: expect.objectContaining({ query: expect.objectContaining({ fromDate: today }) }),
        }),
      ),
    );
  });

  it.each([
    { direction: 'return', time: '06:30', status: 'active' },
    { direction: 'outbound', time: '17:30', status: 'scheduled' },
  ])('keeps $time $direction trips visible from Overview links', async (trip) => {
    get.mockImplementation(async (path: string) => ({
      data: {
        data:
          path === '/v1/ops/overview'
            ? { trips: [] }
            : path === '/v1/ops/trips/{id}/manifest'
              ? { riders: [] }
              : path === '/v1/ops/trips'
                ? [
                    {
                      id: 'cross-direction-trip',
                      serviceDate: '2026-09-25',
                      scheduledAt: `2026-09-25T${trip.time}:00Z`,
                      direction: trip.direction,
                      status: trip.status,
                      assignedDriverId: 'driver',
                      vehicleId: 'vehicle',
                      vehiclePlate: 'TEST-CROSS-DIRECTION',
                      stops: [],
                    },
                  ]
                : [],
      },
    }));
    const view = show(dispatchLink('2026-09-25', 'cross-direction-trip'));
    const detail = await screen.findByRole('region', { name: 'Trip detail' });
    expect(within(detail).getByText('TEST-CROSS-DIRECTION')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    view.unmount();
    show(dispatchLink('2026-09-25'));
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect((await screen.findAllByText('TEST-CROSS-DIRECTION'))[0]).toBeInTheDocument();
  });

  it.each([
    ['scheduled', 'on_time', null, 'Not started'],
    ['scheduled', 'unassigned', null, 'Unassigned'],
    ['active', 'stale_gps', null, 'No GPS fix'],
    ['active', 'on_time', 0, 'GPS · 0 sec old'],
    ['active', 'stale_gps', 420, 'GPS stale · 7 min old'],
    ['completed', 'on_time', null, 'Ended'],
    ['cancelled', 'on_time', null, 'Cancelled'],
  ] as const)(
    'shows observed service health for %s / %s / %s',
    async (status, badge, age, expected) => {
      const trip = {
        id: 'observed-trip',
        serviceDate: '2026-09-25',
        scheduledAt: '2026-09-25T06:30:00Z',
        direction: 'outbound',
        status,
        assignedDriverId: 'assigned',
        vehicleId: 'van',
        stops: [],
      };
      const run = {
        tripId: trip.id,
        status,
        badge,
        fixAgeSeconds: age,
        lastPosition: age === null ? null : { latitude: 5.6, longitude: -0.2 },
      };
      get.mockImplementation(async (path: string) => ({
        data: {
          data:
            path === '/v1/ops/overview'
              ? { trips: [run] }
              : path === '/v1/ops/trips'
                ? [trip]
                : path.endsWith('/manifest')
                  ? { riders: [] }
                  : [],
        },
      }));
      show(dispatchLink(trip.serviceDate, trip.id));
      const metric = await screen.findByRole('group', { name: 'Service health' });
      expect(await within(metric).findByText(expected)).toBeInTheDocument();
    },
  );

  it('validates calendar dates and safely encodes the trip link without a direction', () => {
    expect(dispatchDate('2026-02-30')).toBeNull();
    expect(dispatchDate('2026-9-2')).toBeNull();
    expect(dispatchDate('2028-02-29')).toBe('2028-02-29');
    expect(dispatchLink('2026-09-25', 'trip&other')).toBe(
      '/trips?date=2026-09-25&search=trip%26other&trip=trip%26other',
    );
  });
});

it('allocates an already-confirmed journey to the selected bus through Ops', async () => {
  const trip = {
    id: 'bus-run-2',
    serviceDate: '2026-09-25',
    scheduledAt: '2026-09-25T06:00:00Z',
    direction: 'outbound',
    status: 'scheduled',
    assignedDriverId: null,
    vehicleId: 'bus',
    vehiclePlate: 'EXTRA',
    stops: [],
    editToken: '"trip:1"',
  };
  get.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/trips'
          ? [trip]
          : path === '/v1/ops/trips/{id}/manifest'
            ? {
                riders: [
                  {
                    reservationId: 'waiting-rider',
                    displayName: 'Confirmed rider',
                    status: 'pending',
                    journeyConfirmed: true,
                  },
                ],
              }
            : path === '/v1/ops/overview'
              ? { trips: [] }
              : path === '/v1/ops/trips/{id}/manifest'
                ? { riders: [] }
                : [],
    },
  }));
  session.client.POST.mockResolvedValue({ data: { data: {} } });
  show('/trips?date=2026-09-25');
  fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Allocate to this bus' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(session.client.POST).toHaveBeenCalledWith(
      '/v1/ops/reservations/{id}/allocation',
      expect.objectContaining({
        params: expect.objectContaining({ path: { id: 'waiting-rider' } }),
        body: { tripId: 'bus-run-2' },
      }),
    ),
  );
});

it('opens a linked departure without depending on its map or assignment', async () => {
  get.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/trips'
          ? [
              {
                id: 'unassigned',
                serviceDate: '2026-09-25',
                scheduledAt: '2026-09-25T06:00:00Z',
                direction: 'outbound',
                status: 'scheduled',
                stops: [],
                routeId: 'route',
              },
            ]
          : path === '/v1/ops/routes'
            ? [{ id: 'route', name: 'Madina to Circle' }]
            : path === '/v1/ops/overview'
              ? { trips: [] }
              : path === '/v1/ops/trips/{id}/manifest'
                ? { riders: [] }
                : [],
      page: { nextCursor: null },
    },
  }));
  show(dispatchLink('2026-09-25', 'unassigned'));
  const drawer = await screen.findByRole('region', { name: 'Trip detail' });
  expect(within(drawer).getByRole('heading', { level: 2 })).toHaveTextContent('Madina to Circle');
  expect(within(drawer).getByRole('button', { name: 'Edit assignment' })).toBeEnabled();
  fireEvent.click(within(drawer).getByRole('button', { name: 'Back to dispatch' }));
  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'Trip detail' })).not.toBeInTheDocument(),
  );
});

it.each([
  { existing: 'driver', assignedDriverId: 'driver', vehicleId: null },
  { existing: 'vehicle', assignedDriverId: null, vehicleId: 'bus' },
])(
  'keeps the existing $existing when completing an assignment from Home',
  async ({ assignedDriverId, vehicleId }) => {
    const trip = {
      id: 'partial',
      serviceDate: '2026-09-25',
      scheduledAt: '2026-09-25T06:00:00Z',
      direction: 'outbound',
      status: 'scheduled',
      assignedDriverId,
      vehicleId,
      stops: [],
      editToken: '"trip:1"',
    };
    const records: Record<string, unknown> = {
      '/v1/ops/trips': [trip],
      '/v1/ops/drivers': [{ id: 'driver', name: 'Driver One' }],
      '/v1/ops/vehicles': [{ id: 'bus', plate: 'BUS-1', capacity: 15 }],
      '/v1/ops/trips/{id}/manifest': { riders: [] },
      '/v1/ops/overview': { trips: [] },
    };
    get.mockImplementation(async (path: string) => ({ data: { data: records[path] ?? [] } }));
    session.client.PUT.mockReset().mockResolvedValue({ data: { data: {} } });
    show(dispatchLink(trip.serviceDate, trip.id) + '&action=assign');
    const dialog = within(await screen.findByRole('dialog'));
    const driver = dialog.getByRole('combobox', { name: 'Driver' });
    const vehicle = dialog.getByRole('combobox', { name: 'Vehicle' });
    await dialog.findByRole('option', { name: /BUS-1/ });
    expect(driver).toHaveValue(assignedDriverId ?? '');
    expect(vehicle).toHaveValue(vehicleId ?? '');
    if (!assignedDriverId) fireEvent.change(driver, { target: { value: 'driver' } });
    if (!vehicleId) fireEvent.change(vehicle, { target: { value: 'bus' } });
    // Fluent can briefly hide the dialog from the accessibility tree during focus changes.
    fireEvent.click(await dialog.findByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(session.client.PUT).toHaveBeenCalledWith(
        '/v1/ops/trips/{id}/assignment',
        expect.objectContaining({
          params: expect.objectContaining({ path: { id: trip.id } }),
          body: { driverId: 'driver', vehicleId: 'bus' },
        }),
      ),
    );
  },
);

it('excludes confirmed and simultaneous conflicts from the Ready count, queue and manifest picker', async () => {
  const matched = {
    serviceDate: '2026-09-25',
    scheduledAt: '2026-09-25T06:00:00Z',
    direction: 'outbound',
    status: 'scheduled',
    stops: [],
    scheduleConflict: { driver: false, vehicle: false },
  };
  const trips = [
    {
      ...matched,
      id: 'clear',
      assignedDriverId: 'driver-a',
      vehicleId: 'a',
      vehiclePlate: 'CLEAR',
    },
    {
      ...matched,
      id: 'reported',
      assignedDriverId: 'driver-b',
      vehicleId: 'b',
      vehiclePlate: 'BLOCKED',
      scheduleConflict: { driver: true, vehicle: false },
    },
    {
      ...matched,
      id: 'double-1',
      assignedDriverId: 'driver-c',
      vehicleId: 'c',
      vehiclePlate: 'DOUBLE',
    },
    {
      ...matched,
      id: 'double-2',
      assignedDriverId: 'driver-d',
      vehicleId: 'c',
      vehiclePlate: 'DOUBLE',
    },
  ];
  get.mockImplementation(async (path: string) => ({
    data: {
      data: path === '/v1/ops/trips' ? trips : path === '/v1/ops/overview' ? { trips: [] } : [],
    },
  }));
  show('/trips?date=2026-09-25');
  await screen.findByRole('table');
  const ready = screen.getByRole('button', { name: 'Show ready to depart' });
  expect(within(ready).getByText('1')).toBeInTheDocument();
  fireEvent.click(ready);
  const queue = within(screen.getByRole('region', { name: 'Ready to depart' }));
  expect(queue.getByRole('button', { name: /CLEAR/ })).toBeInTheDocument();
  expect(queue.queryByRole('button', { name: /BLOCKED|DOUBLE/ })).not.toBeInTheDocument();
  fireEvent.click(queue.getByRole('button', { name: 'Open manifests' }));
  const manifests = within(screen.getByRole('region', { name: 'Choose a departure manifest' }));
  expect(manifests.getByRole('button', { name: /CLEAR/ })).toBeInTheDocument();
  expect(manifests.queryByRole('button', { name: /BLOCKED|DOUBLE/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show schedule conflicts' }));
  const conflicts = within(screen.getByRole('region', { name: 'Schedule conflicts' }));
  expect(conflicts.getByRole('button', { name: /BLOCKED/ })).toBeInTheDocument();
  expect(conflicts.getAllByRole('button', { name: /DOUBLE/ })).toHaveLength(2);

  // Filtering the other departure out of view must not clear the collision.
  fireEvent.change(screen.getByRole('textbox', { name: 'Search trips' }), {
    target: { value: 'double-1' },
  });
  await waitFor(() => expect(conflicts.getAllByRole('button', { name: /DOUBLE/ })).toHaveLength(1));
  fireEvent.click(ready);
  expect(screen.getByText('No departures on this page are ready.')).toBeInTheDocument();
});

it('uses one board, filters assignment work and paginates with the server cursor', async () => {
  get.mockImplementation(
    async (path: string, options: { params: { query?: { cursor?: string } } }) => ({
      data: {
        data:
          path === '/v1/ops/trips'
            ? options.params.query?.cursor
              ? []
              : [
                  {
                    id: 'needs-bus',
                    scheduledAt: '2026-09-25T06:00:00Z',
                    direction: 'outbound',
                    status: 'scheduled',
                    stops: [],
                    routeId: 'route',
                  },
                  {
                    id: 'ready',
                    scheduledAt: '2026-09-25T07:00:00Z',
                    direction: 'return',
                    status: 'scheduled',
                    stops: [],
                    routeId: 'route',
                    assignedDriverId: 'driver',
                    vehicleId: 'bus',
                  },
                ]
            : path === '/v1/ops/routes'
              ? [{ id: 'route', name: 'Madina to Circle' }]
              : path === '/v1/ops/overview'
                ? { trips: [] }
                : path === '/v1/ops/trips/{id}/manifest'
                  ? { riders: [] }
                  : [],
        page: { nextCursor: options.params.query?.cursor ? null : 'page-2' },
      },
    }),
  );
  show('/trips?date=2026-09-25');
  await screen.findByRole('table');
  expect(screen.getByRole('region', { name: 'Assignment queue' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Needs assignment' }));
  expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  await waitFor(() =>
    expect(get).toHaveBeenCalledWith(
      '/v1/ops/trips',
      expect.objectContaining({
        params: expect.objectContaining({ query: expect.objectContaining({ cursor: 'page-2' }) }),
      }),
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled());
});

it('explains missing route labels without blocking dispatch', async () => {
  get.mockImplementation(async (path: string) =>
    path === '/v1/ops/routes'
      ? { error: { error: { message: 'Route catalogue unavailable' } } }
      : {
          data: {
            data: path === '/v1/ops/overview' ? { trips: [] } : [],
            page: { nextCursor: null },
          },
        },
  );
  show('/trips');
  expect(await screen.findByText(/Route names could not be loaded/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry route names' })).toBeEnabled();
  expect(screen.getByText('No departures match this view.')).toBeInTheDocument();
});

it('filters by the published service window independently of direction and opens the queue record', async () => {
  get.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/service-schedules'
          ? [
              { id: 'early', serviceWindow: 'morning' },
              { id: 'late', serviceWindow: 'evening' },
            ]
          : path === '/v1/ops/trips'
            ? ['early', 'late'].map((id, i) => ({
                id,
                scheduleId: id,
                routeId: id,
                assignedDriverId: null,
                vehicleId: 'v' + i,
                vehiclePlate: 'PLATE-' + id,
                scheduledAt: '2026-09-25T06:00:00Z',
                serviceDate: '2026-09-25',
                direction: 'return',
                status: 'scheduled',
                stops: [],
              }))
            : path === '/v1/ops/routes'
              ? [
                  { id: 'early', name: 'Early route' },
                  { id: 'late', name: 'Late route' },
                ]
              : path === '/v1/ops/overview'
                ? { trips: [] }
                : path === '/v1/ops/trips/{id}/manifest'
                  ? { riders: [] }
                  : [],
      page: { nextCursor: null },
    },
  }));
  show('/trips?date=2026-09-25&direction=return');
  await screen.findByText('PLATE-late');
  fireEvent.click(screen.getByRole('button', { name: 'Morning' }));
  await waitFor(() => expect(screen.queryByText('PLATE-late')).not.toBeInTheDocument());
  const queue = screen.getByRole('region', { name: 'Assignment queue' });
  fireEvent.click(within(queue).getByRole('button', { name: /Early route/ }));
  expect(await screen.findByRole('region', { name: 'Trip detail' })).toBeInTheDocument();
});

describe('recurring trips through dispatch', () => {
  it('creates every selected weekday through New trip', async () => {
    const schedule = {
      id: 'weekday-service',
      departureId: 'morning',
      patternId: 'outbound',
      patternVersionId: 'published',
      serviceWindow: 'morning',
      localDeparture: '09:30',
      timeZone: 'Africa/Accra',
      weekdays: [1, 2, 3, 4, 5],
      effectiveFrom: '2026-12-22',
      effectiveTo: '2027-01-03',
      createdAt: '2026-12-22T00:00:00Z',
      updatedAt: '2026-12-22T00:00:00Z',
      version: 1,
    };
    get.mockReset();
    get.mockImplementation(async (path: string) => ({
      data: {
        data:
          path === '/v1/ops/service-schedules'
            ? [schedule]
            : path === '/v1/ops/overview'
              ? { trips: [] }
              : [],
        page: { nextCursor: null },
      },
    }));
    session.client.POST.mockReset();
    session.client.POST.mockImplementation(async (_path, { body }) => ({
      data: { data: { ...body, id: 'run-' + body.serviceDate } },
    }));
    show('/trips?from=2026-12-28&to=2027-01-01&window=evening&search=old&direction=return');
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith('/v1/ops/service-schedules', expect.anything()),
    );
    fireEvent.click(screen.getByRole('button', { name: 'New trip' }));
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('Schedule').children).toHaveLength(2));
    fireEvent.change(within(dialog).getByLabelText('Schedule'), { target: { value: schedule.id } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Departure time');
    expect(session.client.POST).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByLabelText('Repeat across selected days'));
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Start date')).toHaveValue('2026-12-28');
    expect(within(dialog).getByLabelText('End date (inclusive)')).toHaveValue('2027-01-01');
    expect(within(dialog).getByLabelText('Sat')).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(session.client.POST).toHaveBeenCalledTimes(5));
    expect(session.client.POST.mock.calls.map((call) => call[1].body.serviceDate)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('5 trips created. 0 existing trips retained.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear board filters' }));
    await waitFor(() => expect(screen.getByLabelText('Search trips')).toHaveValue(''));
    expect(screen.getByRole('button', { name: 'Both shifts' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-28');
    expect(screen.getByLabelText('To')).toHaveValue('2027-01-01');
  });
});
