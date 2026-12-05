import { fireEvent, render, screen, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { RouteDirectory } from './RouteDirectory';
import { trotxiLight } from '../theme';

const { session } = vi.hoisted(() => ({ session: { client: { GET: vi.fn() } } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
vi.mock('../components/LiveMap', () => ({ LiveMap: () => null }));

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
