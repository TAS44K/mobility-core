import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Network } from './Network';
const { get, session } = vi.hoisted(() => {
  const get = vi.fn();
  return { get, session: { client: { GET: get } } };
});
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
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
beforeEach(() => get.mockReset().mockResolvedValue({ data: { data: [] } }));
describe('Route setup', () => {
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
