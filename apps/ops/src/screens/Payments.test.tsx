import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FluentProvider } from '@fluentui/react-components';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '../generated/api';
import { trotxiLight } from '../theme';
import { Payments } from './Payments';

type Purchase = components['schemas']['OpsPurchase'];
const { get, session, account } = vi.hoisted(() => {
  const get = vi.fn();
  return {
    get,
    account: { role: 'admin', isSuperadmin: false },
    session: { client: { GET: get, POST: vi.fn() } },
  };
});

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session, account }) }));

function show(url = '/payments') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <FluentProvider theme={trotxiLight} data-theme="light">
        <Payments />
      </FluentProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  account.isSuperadmin = false;
});

describe('Payments lists', () => {
  it.each([false, true])(
    'keeps records readable and gates finance decisions (superadmin %s)',
    async (elevated) => {
      account.isSuperadmin = elevated;
      const cash = { amountMinor: 500, currency: 'GHS' };
      const at = '2026-11-24T12:00:00Z';
      const rows: Record<string, unknown[]> = {
        '/v1/ops/purchases': [
          {
            id: 'p1',
            riderId: 'r1',
            plan: 'weekly',
            collectionState: 'successful',
            state: 'fulfilled',
            cashDue: cash,
            createdAt: at,
          },
        ],
        '/v1/ops/payments/reviews': [
          {
            id: 'r',
            purchaseId: 'p1',
            amount: cash,
            updatedAt: at,
            status: 'open',
            kind: 'charge',
          },
        ],
        '/v1/ops/payments/comparisons': [
          {
            id: 'c',
            kind: 'charge',
            riderId: 'r1',
            recordedAmount: cash,
            providerAmount: cash,
            paymentReference: 'test',
            paymentStatus: 'successful',
            differenceMinor: 0,
            status: 'open',
          },
        ],
      };
      get.mockImplementation(async (path) => ({ data: { data: rows[path] ?? [] } }));
      show();
      const button = (name: string) => screen.findByRole('button', { name });
      async function checkAccess(name: string) {
        const action = await button(name);
        if (elevated) expect(action).toBeEnabled();
        else {
          expect(action).toBeDisabled();
          expect(screen.getByText(/Only superadmins/)).toBeVisible();
          fireEvent.click(action);
          expect(screen.queryByRole('dialog')).toBeNull();
        }
      }
      await checkAccess('Refund');
      expect(await button('Details')).toBeEnabled();
      fireEvent.click(screen.getByRole('tab', { name: 'Manual reviews' }));
      await checkAccess('Resolve');
      expect(await button('View payment p1')).toBeEnabled();
      fireEvent.click(screen.getByRole('tab', { name: 'Provider comparison' }));
      await checkAccess('Confirm match');
      expect(await button('View full record')).toBeEnabled();
      expect(session.client.POST).not.toHaveBeenCalled();
    },
  );

  it('keeps purchases visible when the review queue fails', async () => {
    const purchase = {
      id: 'purchase-1',
      riderId: 'rider-12345678',
      plan: 'monthly',
      cashDue: { amountMinor: 26400, currency: 'GHS' },
      collectionState: 'successful',
      state: 'fulfilled',
      createdAt: '2026-09-25T12:00:00Z',
    } as Purchase;
    get.mockImplementation(async (path: string) =>
      path === '/v1/ops/purchases'
        ? { data: { data: [purchase] } }
        : path === '/v1/ops/payments/reviews'
          ? { error: { error: { message: 'Review queue unavailable' } } }
          : { data: { data: [], page: { nextCursor: null } } },
    );

    show();
    expect(await screen.findByText('monthly')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith('/v1/ops/payments/reviews', expect.anything());
    fireEvent.click(screen.getByRole('tab', { name: 'Manual reviews' }));
    expect(get).toHaveBeenCalledWith(
      '/v1/ops/payments/reviews',
      expect.objectContaining({ params: expect.objectContaining({ query: { limit: 50 } }) }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Review queue unavailable');
    expect(screen.queryByText('No payment reviews need a decision.')).not.toBeInTheDocument();
  });

  it('keeps the review queue visible when purchases fail', async () => {
    get.mockImplementation(async (path: string) =>
      path === '/v1/ops/purchases'
        ? { error: { error: { message: 'Purchases unavailable' } } }
        : { data: { data: [] } },
    );

    show();
    fireEvent.click(screen.getByRole('tab', { name: 'Manual reviews' }));
    expect(await screen.findByText('No payment reviews need a decision.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows card renewals that need attention, in plain words, with a way to a new offer', async () => {
    const renewals = [
      {
        id: 'renewal-1',
        riderId: 'rider-1',
        riderName: 'Ama Mensah',
        state: 'needs_offer',
        failureCode: 'fare_changed',
        attempts: 0,
        periodEndsAt: '2026-11-01T00:00:00Z',
        nextAttemptAt: null,
        price: { amountMinor: 7000, currency: 'GHS' },
        card: { brand: 'visa', last4: '4081' },
        renewalPurchaseId: null,
        updatedAt: '2026-10-29T01:30:00Z',
      },
      {
        id: 'renewal-2',
        riderId: 'rider-2',
        riderName: null,
        state: 'failed',
        failureCode: 'card_declined',
        attempts: 2,
        periodEndsAt: '2026-11-02T00:00:00Z',
        nextAttemptAt: '2026-10-31T00:30:00Z',
        price: { amountMinor: 9000, currency: 'GHS' },
        card: null,
        renewalPurchaseId: 'purchase-9',
        updatedAt: '2026-10-30T01:30:00Z',
      },
    ];
    get.mockImplementation(
      async (path: string, init: { params: { query: { filter?: string } } }) =>
        path === '/v1/ops/auto-renewals'
          ? { data: { data: init.params.query.filter === 'attention' ? renewals : [] } }
          : { data: { data: [] } },
    );

    show();
    fireEvent.click(screen.getByRole('tab', { name: 'Card renewals' }));
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Ama Mensah')).toBeInTheDocument();
    expect(within(table).getByText('Fare changed. Send a new offer.')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Waitlist & offers' })).toHaveAttribute(
      'href',
      '/standby',
    );
    expect(within(table).getByText('visa •••• 4081')).toBeInTheDocument();
    // A rider with no name is identified, and a missing card is said plainly.
    expect(within(table).getByText('Erased rider')).toBeInTheDocument();
    expect(within(table).getByText('None')).toBeInTheDocument();
    expect(within(table).getByText('Card declined. Retrying daily.')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'all' } });
    expect(await screen.findByText('No card renewals match this view.')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(
      '/v1/ops/auto-renewals',
      expect.objectContaining({
        params: expect.objectContaining({ query: { limit: 200, filter: 'all' } }),
      }),
    );
  });
});

it('opens a rider-linked payment even when it is absent from the ledger page', async () => {
  get.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/purchases/{id}'
          ? {
              id: 'older-purchase',
              riderId: 'rider-12345678',
              state: 'fulfilled',
              price: { amountMinor: 100, currency: 'GHS' },
              appliedCredit: { amountMinor: 0, currency: 'GHS' },
              cashDue: { amountMinor: 100, currency: 'GHS' },
              createdAt: '2026-09-25T12:00:00Z',
              attempts: [],
            }
          : path === '/v1/ops/purchases/{id}/refunds'
            ? { items: [] }
            : [],
    },
  }));
  show('/payments?purchase=older-purchase');
  expect(await screen.findByText('No provider attempt recorded.')).toBeInTheDocument();
  expect(get).toHaveBeenCalledWith(
    '/v1/ops/purchases/{id}',
    expect.objectContaining({
      params: expect.objectContaining({ path: { id: 'older-purchase' } }),
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByText('No provider attempt recorded.')).not.toBeInTheDocument();
});

it.each([
  ['an unrelated rider', 'rider-B', 'period-A'],
  ['another period for the same rider', 'rider-A', 'period-B'],
])('withholds a linked payment for %s', async (_, riderId, billingPeriodId) => {
  get.mockImplementation(async (path: string) => {
    if (path === '/v1/ops/purchases/{id}')
      return { data: { data: { id: 'pay-A', riderId, billingPeriodId } } };
    if (path === '/v1/ops/purchases/{id}/refunds') return { data: { data: { items: [] } } };
    return { data: { data: [], page: { nextCursor: null } } };
  });
  show('/payments?purchase=pay-A&rider=rider-A&period=period-A');
  expect(await screen.findByRole('alert')).toHaveTextContent('does not match the selected record');
  expect(screen.queryByText('Provider attempts')).not.toBeInTheDocument();
  expect(screen.queryByText('Refund requests')).not.toBeInTheDocument();
});

it('validates refund amount and reason before making a payment request', async () => {
  account.isSuperadmin = true;
  get.mockResolvedValue({
    data: {
      data: [
        {
          id: 'purchase',
          riderId: 'rider',
          plan: 'weekly',
          cashDue: { amountMinor: 100, currency: 'GHS' },
          collectionState: 'successful',
          state: 'fulfilled',
          createdAt: '2026-11-24T12:00:00Z',
        },
      ],
    },
  });
  session.client.POST.mockResolvedValue({ data: { data: {} } });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Refund' }));
  const dialog = screen.getByRole('dialog');
  const amount = within(dialog).getByRole('spinbutton', { name: 'Amount (GHS)' });
  const reason = within(dialog).getByRole('textbox', { name: 'Reason' });
  fireEvent.change(amount, { target: { value: '' } });
  fireEvent.submit(dialog.querySelector('form')!);
  expect(session.client.POST).not.toHaveBeenCalled();
  expect(amount).toHaveAttribute('aria-invalid', 'true');
  expect(reason).toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(amount, { target: { value: '0.50' } });
  fireEvent.change(reason, { target: { value: 'Verified duplicate charge' } });
  fireEvent.submit(dialog.querySelector('form')!);
  await waitFor(() =>
    expect(session.client.POST).toHaveBeenCalledWith(
      '/v1/ops/purchases/{id}/refunds',
      expect.objectContaining({
        body: { amount: { amountMinor: 50, currency: 'GHS' }, reason: 'Verified duplicate charge' },
      }),
    ),
  );
});
