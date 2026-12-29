import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import type { LiveMapProps } from '../components/map-types';
import { RouteDirectory } from './RouteDirectory';
import { trotxiLight } from '../theme';
import type { components } from '../generated/api';

const { session } = vi.hoisted(() => ({ session: { client: { GET: vi.fn() } } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
vi.mock('../components/LiveMap', () => ({
  LiveMap: ({ markers, line }: LiveMapProps) => (
    <output data-testid="route-map">{JSON.stringify({ markers, line })}</output>
  ),
}));

it('deduplicates shared stops and distinguishes fully measured routes from known late arrivals', async () => {
  const day = new Date().toISOString().slice(0, 10);
  const routes = ['East', 'West', 'Central'].map((name) => ({
    id: name,
    name,
    description: null,
    patternIds: [],
    acceptsDriverRequests: false,
    archived: false,
    editToken: 'test',
    version: 1,
    createdAt: day,
    updatedAt: day,
  }));
  const stops = ['Shared', 'East stop', 'West stop'].map((name) => ({
    id: name,
    name,
    location: { latitude: 0, longitude: 0 },
    archived: false,
    editToken: 'test',
    version: 1,
    createdAt: day,
    updatedAt: day,
  }));
  session.client.GET.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/network/service-day'
          ? {
              date: day,
              toleranceMinutes: 5,
              routes: [
                {
                  routeId: 'East',
                  stopIds: ['Shared', 'East stop'],
                  completed: 2,
                  measuredArrivals: 2,
                  onTimeArrivals: 2,
                },
                {
                  routeId: 'West',
                  stopIds: ['Shared', 'West stop'],
                  completed: 3,
                  measuredArrivals: 1,
                  onTimeArrivals: 0,
                },
                {
                  routeId: 'Central',
                  stopIds: ['Shared'],
                  completed: 1,
                  measuredArrivals: 1,
                  onTimeArrivals: 0,
                },
              ],
            }
          : { trips: [] },
    },
  }));
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <RouteDirectory
          query={{
            data: { routes, stops, patterns: [], schedules: [] },
            error: '',
            loading: false,
            retry: vi.fn(),
          }}
          add={vi.fn()}
          edit={vi.fn()}
        />
      </MemoryRouter>
    </FluentProvider>,
  );
  expect(
    await within(screen.getByRole('group', { name: 'On-time routes' })).findByText('50%'),
  ).toBeVisible();
  expect(within(screen.getByRole('group', { name: 'Stops covered' })).getByText('3')).toBeVisible();
  const roster = within(screen.getByRole('region', { name: 'Service routes' }));
  fireEvent.click(roster.getByRole('button', { name: 'Delayed' }));
  expect(roster.getByRole('button', { name: /West/ })).toBeVisible();
  expect(roster.getByRole('button', { name: /Central/ })).toBeVisible();
  expect(roster.queryByRole('button', { name: /East/ })).toBeNull();
  fireEvent.change(roster.getByRole('searchbox'), { target: { value: 'West stop' } });
  expect(roster.queryByRole('button', { name: /Central/ })).toBeNull();
  expect(roster.getByRole('button', { name: /West/ })).toBeVisible();
});

const start = { latitude: 5.6, longitude: -0.1 };
const bend = { latitude: 5.61, longitude: -0.12 };
const end = { latitude: 5.65, longitude: -0.15 };
const path = { id: 'path', patternVersionId: 'outbound-v1', points: [start, bend, end] };
function routeFixture(
  geometry = path,
  version = { state: 'published', effectiveTo: '' },
  schedules: components['schemas']['Schedule'][] = [],
) {
  const stamp = { createdAt: '', updatedAt: '', version: 1, editToken: 'test' };
  const patterns = (['outbound', 'return'] as const).map((direction) => ({
    ...stamp,
    routeId: 'a',
    id: direction,
    direction,
    publishedVersionId: direction + '-v1',
  }));
  const stops = [start, end, bend].map((location, index) => ({
    ...stamp,
    id: String(index),
    name: 'Stop ' + index,
    location,
    archived: false,
  }));
  const routes = [
    {
      ...stamp,
      id: 'a',
      name: 'Airport',
      description: null,
      archived: false,
      acceptsDriverRequests: false,
      patternIds: ['outbound', 'return'],
    },
  ];
  const visit = (i: number, ordinal: number) => ({
    ...stops[i],
    stopId: stops[i].id,
    id: 'visit-' + ordinal,
    ordinal,
  });
  session.client.GET.mockImplementation(async (url: string, { params }) => {
    if (url === '/v1/ops/route-patterns/{id}/versions/{versionId}') {
      const outbound = params.path.id === 'outbound';
      return {
        data: {
          data: {
            id: params.path.versionId,
            patternId: params.path.id,
            ...version,
            geometryId: outbound ? 'path' : null,
            stops: outbound ? [visit(1, 1), visit(0, 0), visit(0, 2)] : [visit(1, 0), visit(0, 1)],
          },
        },
      };
    }
    if (url === '/v1/route-geometries/{id}') return { data: { data: geometry } };
    return { data: { data: { trips: [] } } };
  });
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <RouteDirectory
          query={{
            data: { routes, patterns, stops, schedules },
            error: '',
            loading: false,
            retry: vi.fn(),
          }}
        />
      </MemoryRouter>
    </FluentProvider>,
  );
  return () => JSON.parse(screen.getByTestId('route-map').textContent!) as LiveMapProps;
}

it('keeps the current map until a scheduled replacement takes effect', async () => {
  const readMap = routeFixture(path, {
    state: 'retired',
    effectiveTo: new Date(Date.now() + 86400000).toISOString(),
  });
  await waitFor(() => expect(readMap().line).toEqual(path.points));
});

it('counts current published departures once, excluding expired periods and other versions', async () => {
  const source: components['schemas']['Schedule'] = {
    id: 'current',
    departureId: 'coach',
    patternId: 'outbound',
    patternVersionId: 'outbound-v1',
    weekdays: [1, 2, 3, 4, 5],
    localDeparture: '06:30',
    effectiveFrom: '2020-01-01',
    effectiveTo: null,
    timeZone: 'Africa/Accra',
    serviceWindow: 'morning',
    version: 1,
    createdAt: '',
    updatedAt: '',
  };
  routeFixture(path, undefined, [
    source,
    { ...source, id: 'old', effectiveTo: '2020-02-01' },
    { ...source, id: 'other', departureId: 'old-bus', patternVersionId: 'outbound-v0' },
    { ...source, id: 'next', departureId: 'second', effectiveFrom: '2099-01-01' },
  ]);
  expect((await screen.findByText('Recurring departures')).nextElementSibling).toHaveTextContent(
    /^1$/,
  );
});

it('fits the published path and numbers every visit in order, then clears it for other views', async () => {
  const readMap = routeFixture();
  await waitFor(() => expect(readMap().line).toEqual(path.points));
  expect(readMap().markers.map((m) => [m.id, m.label, m.stopNumber])).toEqual([
    ['stop:visit-0', '1 · Stop 0', 1],
    ['stop:visit-1', '2 · Stop 1', 2],
    ['stop:visit-2', '3 · Stop 0', 3],
  ]);
  const direction = screen.getByRole('combobox', { name: 'Map direction' });
  fireEvent.change(direction, { target: { value: 'return' } });
  expect(readMap().line).toBeUndefined();
  await screen.findByText('No published path');
  expect(readMap().markers.map((m) => m.label)).toEqual(['1 · Stop 1', '2 · Stop 0']);
  expect(readMap().line).toBeUndefined();
  fireEvent.change(direction, { target: { value: '' } });
  expect(readMap().markers.map((m) => m.label)).toEqual(['Stop 0', 'Stop 1', 'Stop 2']);
  expect(readMap().markers.every((m) => m.stopNumber === undefined)).toBe(true);
});

it.each([
  { ...path, patternVersionId: 'retired' },
  { ...path, points: [start, { latitude: 95, longitude: -0.1 }, end] },
  { ...path, points: [start, start] },
])('keeps numbered stops without drawing invalid or mismatched geometry', async (data) => {
  const readMap = routeFixture(data);
  await screen.findByText('Route path unavailable');
  expect(readMap().line).toBeUndefined();
  expect(readMap().markers.map((m) => m.stopNumber)).toEqual([1, 2, 3]);
  expect(screen.getByRole('button', { name: 'Retry map' })).toBeEnabled();
});
