import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FluentProvider, Button } from '@fluentui/react-components';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Network } from './Network';
import { ActionDialog } from '../components/ActionDialog';
const { get, session } = vi.hoisted(() => {
  const get = vi.fn();
  return { get, session: { client: { GET: get } } };
});
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
vi.mock('../components/LiveMap', () => ({ LiveMap: () => <div>Map</div> }));
function Back() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>History back</button>;
}
function show(url = '/network?route=a&step=routes') {
  return render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter initialEntries={[url]}>
        <Back />
        <Network />
      </MemoryRouter>
    </FluentProvider>,
  );
}
beforeEach(() => {
  get.mockReset();
  get.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/audit/access-options'
          ? { routePermissions: [{ scope: 'publish_routes', currentAccess: 'granted' }] }
          : path === '/v1/ops/routes'
            ? [
                {
                  id: 'a',
                  name: 'Route A',
                  archived: false,
                  patternIds: ['pa', 'pr'],
                  editToken: 'route-a',
                },
                { id: 'b', name: 'Route B', archived: false, patternIds: [], editToken: 'route-b' },
              ]
            : path === '/v1/ops/route-patterns'
              ? [
                  { id: 'pa', routeId: 'a', direction: 'outbound', publishedVersionId: 'va' },
                  { id: 'pr', routeId: 'a', direction: 'return', publishedVersionId: 'vr' },
                ]
              : [],
      page: { nextCursor: null },
    },
  }));
});
it('checks all fare pages before reporting that current fares need review', async () => {
  const original = get.getMockImplementation()!;
  get.mockImplementation(async (path: string, options: any) =>
    path === '/v1/ops/routes/{id}/fares'
      ? {
          data: {
            data: options.params.query.cursor
              ? [
                  {
                    id: 'current-out',
                    patternVersionId: 'va',
                    effectiveFrom: '2020-01-01T00:00:00Z',
                    effectiveTo: null,
                  },
                  {
                    id: 'current-return',
                    patternVersionId: 'vr',
                    effectiveFrom: '2020-01-01T00:00:00Z',
                    effectiveTo: null,
                  },
                ]
              : Array.from({ length: 200 }, (_, i) => ({
                  id: `future-${i}`,
                  patternVersionId: 'va',
                  effectiveFrom: '2999-01-01T00:00:00Z',
                  effectiveTo: null,
                })),
            page: { nextCursor: options.params.query.cursor ? null : 'fare-page-2' },
          },
        }
      : original(path, options),
  );
  show();
  const check = await screen.findByRole('button', {
    name: /Current stop-pair fares in both directions/,
  });
  await waitFor(() => expect(check).toHaveTextContent('Configured'));
  expect(get).toHaveBeenCalledWith(
    '/v1/ops/routes/{id}/fares',
    expect.objectContaining({
      params: expect.objectContaining({ query: { limit: 200, cursor: 'fare-page-2' } }),
    }),
  );
});
it('closes a route draft on browser Back to another workspace', async () => {
  show();
  await screen.findByRole('button', { name: 'Edit route' });
  fireEvent.change(screen.getByLabelText('Working route'), { target: { value: 'b' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Edit route' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'History back', hidden: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Working route')).toHaveValue('a');
});
it('keeps real Fluent financial helper buttons from submitting the new shared form', async () => {
  const confirm = vi.fn().mockResolvedValue(undefined);
  render(
    <FluentProvider theme={trotxiLight}>
      <ActionDialog open title="Prepare offer" onClose={() => {}} onConfirm={confirm}>
        <label>
          Reason
          <input required defaultValue="Reviewed agreed financial terms" />
        </label>
        <Button onClick={() => {}}>Use fare total</Button>
      </ActionDialog>
    </FluentProvider>,
  );
  const helper = screen.getByRole('button', { name: 'Use fare total' });
  expect(helper).toHaveAttribute('type', 'button');
  fireEvent.click(helper);
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
});
