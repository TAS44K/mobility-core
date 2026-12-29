import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Riders } from './Riders';

const { client, account, session } = vi.hoisted(() => {
  const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn() };
  const account = { id: 'operator', isSuperadmin: true };
  return { client, account, session: { client, account } };
});
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ account, session }),
}));

const riderId = '11111111-1111-4111-8111-111111111111';
const rider = {
  id: riderId,
  displayName: 'Test Rider',
  email: 'rider@example.invalid',
  phone: null,
  status: 'active',
  plan: null,
  routeName: null,
  ridesLeft: 0,
  availableCredit: { amountMinor: 0, currency: 'GHS' },
  role: 'commuter',
  editToken: 'edit-token',
};

beforeEach(() => {
  vi.clearAllMocks();
  account.isSuperadmin = true;
  client.GET.mockImplementation(async (path: string) => {
    if (path === '/v1/ops/riders/summary')
      return {
        data: {
          data: {
            active: 1,
            paused: 0,
            weekly: 0,
            biweekly: 0,
            monthly: 0,
            annual: 0,
            creditOutstanding: rider.availableCredit,
          },
        },
      };
    if (path === '/v1/ops/riders/{id}')
      return {
        data: {
          data: { rider, membership: null, restrictions: [], purchases: [], reservations: [] },
        },
      };
    return { data: { data: [rider], page: { nextCursor: null } } };
  });
  client.POST.mockResolvedValue({ data: { data: { id: riderId } } });
});

const show = () =>
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Riders />
      </MemoryRouter>
    </FluentProvider>,
  );

async function openAccessActions() {
  fireEvent.click(await screen.findByRole('button', { name: 'Open rider profile' }));
  fireEvent.click(await screen.findByText('Account access actions'));
}

it('discards a cancelled restriction reason when switching riders and identifies the new account', async () => {
  const second = {
    ...rider,
    id: '22222222-2222-4222-8222-222222222222',
    displayName: 'Second Rider',
  };
  const original = client.GET.getMockImplementation()!;
  client.GET.mockImplementation(async (path: string, options) => {
    if (path === '/v1/ops/riders')
      return { data: { data: [rider, second], page: { nextCursor: null } } };
    if (path === '/v1/ops/riders/{id}' && options.params.path.id === second.id)
      return {
        data: {
          data: {
            rider: second,
            membership: null,
            restrictions: [],
            purchases: [],
            reservations: [],
          },
        },
      };
    return original(path, options);
  });
  show();
  await openAccessActions();
  fireEvent.click(screen.getByRole('button', { name: 'Restrict account' }));
  const firstDialog = within(screen.getByRole('dialog'));
  fireEvent.change(firstDialog.getByLabelText('Reason'), { target: { value: 'First rider only' } });
  fireEvent.click(firstDialog.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: /Second Rider/ }));
  await openAccessActions();
  fireEvent.click(screen.getByRole('button', { name: 'Restrict account' }));
  const nextDialog = within(screen.getByRole('dialog'));
  expect(nextDialog.getByLabelText('Reason')).toHaveValue('');
  expect(nextDialog.getByText(second.displayName)).toBeVisible();
  expect(nextDialog.getByText(second.id)).toBeVisible();
  expect(client.POST).not.toHaveBeenCalled();
});

it('discards cancellation drafts when switching between account actions', async () => {
  show();
  await openAccessActions();
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  const deletion = within(screen.getByRole('dialog'));
  fireEvent.change(deletion.getByLabelText(/Type this account ID/), { target: { value: riderId } });
  fireEvent.change(deletion.getByLabelText(/Verified request reference/), {
    target: { value: 'Confidential request reference' },
  });
  fireEvent.click(deletion.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
  const role = within(screen.getByRole('dialog'));
  expect(role.getByLabelText('Reason')).toHaveValue('');
  expect(role.getByText(rider.displayName)).toBeVisible();
  expect(role.getByText(rider.id)).toBeVisible();
  fireEvent.change(role.getByLabelText('Reason'), { target: { value: 'Role change only' } });
  fireEvent.click(role.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Restrict account' }));
  const restriction = within(screen.getByRole('dialog'));
  expect(restriction.getByLabelText('Reason')).toHaveValue('');
  fireEvent.click(restriction.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  const retry = within(screen.getByRole('dialog'));
  expect(retry.getByLabelText(/Type this account ID/)).toHaveValue('');
  expect(retry.getByLabelText(/Verified request reference/)).toHaveValue('');
  expect(retry.getByText(rider.displayName)).toBeVisible();
  expect(retry.getByText(rider.id)).toBeVisible();
  expect(client.POST).not.toHaveBeenCalled();
  expect(client.PATCH).not.toHaveBeenCalled();
});

it('identifies the rider and clears a cancelled restriction release', async () => {
  const original = client.GET.getMockImplementation()!;
  client.GET.mockImplementation(async (path: string, options: unknown) => {
    const response = await original(path, options);
    if (path === '/v1/ops/riders/{id}')
      response.data.data.restrictions = [
        {
          id: 'restriction',
          active: true,
          reason: 'Review required',
          reviewAt: '2026-10-01T12:00:00Z',
        },
      ];
    return response;
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Open rider profile' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Release' }));
  const release = within(screen.getByRole('dialog'));
  expect(release.getByText(rider.displayName)).toBeVisible();
  expect(release.getByText(rider.id)).toBeVisible();
  fireEvent.change(release.getByLabelText('Reason'), { target: { value: 'Draft release' } });
  fireEvent.click(release.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Release' }));
  expect(within(screen.getByRole('dialog')).getByLabelText('Reason')).toHaveValue('');
  expect(client.POST).not.toHaveBeenCalled();
});

it('only offers commuter erasure to a superadmin and requires exact account confirmation', async () => {
  account.isSuperadmin = false;
  const page = show();
  expect(screen.getByRole('link', { name: 'Waitlist & offers' })).toHaveAttribute(
    'href',
    '/standby',
  );
  expect(screen.getByRole('button', { name: 'Waitlisted riders' })).toBeEnabled();
  fireEvent.click(await screen.findByRole('button', { name: 'Open rider profile' }));
  expect(screen.queryByRole('button', { name: 'Delete account' })).not.toBeInTheDocument();
  page.unmount();

  account.isSuperadmin = true;
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Open rider profile' }));
  await screen.findByText('Account access actions');
  fireEvent.click(screen.getByText('Account access actions'));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
  const dialog = screen.getByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: 'Delete account' });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Type this account ID/ }), {
    target: { value: riderId },
  });
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Verified request reference/ }), {
    target: { value: 'Verified support case CASE-42' },
  });
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(
      '/v1/ops/riders/{id}/erase',
      expect.objectContaining({
        body: { confirmAccountId: riderId, reason: 'Verified support case CASE-42' },
        params: expect.objectContaining({ path: { id: riderId } }),
      }),
    ),
  );
});

it('links related work and keeps destructive controls secondary', async () => {
  const original = client.GET.getMockImplementation()!;
  client.GET.mockImplementation(async (path: string, options: unknown) =>
    path === '/v1/ops/riders/{id}'
      ? {
          data: {
            data: {
              rider,
              membership: null,
              restrictions: [],
              purchases: [
                {
                  id: 'purchase-42',
                  plan: 'weekly',
                  state: 'fulfilled',
                  cashDue: rider.availableCredit,
                  createdAt: '2026-09-25T12:00:00Z',
                },
              ],
              reservations: [
                {
                  id: 'reservation',
                  serviceDate: '2026-09-25',
                  direction: 'return',
                  status: 'pending',
                  routeName: 'Madina to Circle',
                },
              ],
            },
          },
        }
      : original(path, options),
  );
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Open rider profile' }));
  expect(await screen.findByRole('link', { name: 'View payment' })).toHaveAttribute(
    'href',
    `/payments?purchase=purchase-42&rider=${riderId}`,
  );
  expect(screen.getByRole('link', { name: 'View departures' })).toHaveAttribute(
    'href',
    '/trips?date=2026-09-25&direction=return',
  );
  expect(screen.getByText('Account access actions').closest('details')).not.toHaveAttribute('open');
});

it('debounces rider search without refetching summary counts', async () => {
  show();
  await screen.findByRole('button', { name: 'Open rider profile' });
  const search = screen.getByRole('textbox', { name: 'Search riders' });
  fireEvent.change(search, { target: { value: 'Ri' } });
  fireEvent.change(search, { target: { value: 'Rider' } });
  await waitFor(() =>
    expect(client.GET).toHaveBeenCalledWith(
      '/v1/ops/riders',
      expect.objectContaining({
        params: expect.objectContaining({ query: { limit: 200, q: 'Rider', order: 'oldest' } }),
      }),
    ),
  );
  expect(client.GET.mock.calls.filter(([path]) => path === '/v1/ops/riders/summary')).toHaveLength(
    1,
  );
  expect(
    client.GET.mock.calls.filter(([, options]) => options.params?.query?.q === 'Ri'),
  ).toHaveLength(0);
});
