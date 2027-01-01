import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FluentProvider } from '@fluentui/react-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { BulkStandbyOffers } from './BulkStandbyOffers';
import { Standby } from './Standby';
import { offerReceipt } from '../test/offer-receipt';
import type { StandbyApplication } from './standby-offers';
import { nextTravelDay, suggestedCoverageEnd } from './standby-offers';

// The dialog opens on the riders' next travel day (Ama travels Mon, Wed, Fri).
const defaultStart = () => nextTravelDay([1, 3, 5]);
const daysAfterStart = (days: number) =>
  new Date(Date.parse(defaultStart()) + days * 86400000).toISOString().slice(0, 10);

const { session } = vi.hoisted(() => ({
  session: { account: { id: 'admin' }, client: { GET: vi.fn(), POST: vi.fn() } },
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session, account: session.account }) }));
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
const legs = (['outbound', 'return'] as const).map((direction) => ({
  direction,
  scheduleId: direction,
  patternVersionId: direction,
  pickupOccurrenceId: direction + '-a',
  dropoffOccurrenceId: direction + '-b',
}));
const request = (id: string, routeId = 'route'): StandbyApplication => ({
  id,
  riderId: id,
  riderName: id,
  routeName: 'Circle to Madina',
  state: 'submitted',
  travelDays: [1, 3, 5],
  offer: null,
  createdAt: '2026-01-01T00:00:00Z',
  selection: { routeId, plan: 'monthly', useCredit: false, legs },
});
const pricing = (path: string) => ({
  data: {
    data:
      path === '/v1/ops/service-schedules'
        ? legs.map((l) => ({
            id: l.scheduleId,
            weekdays: [1, 2, 3, 4, 5],
            localDeparture: '06:30',
            effectiveFrom: '2020-01-01',
            effectiveTo: null,
          }))
        : legs.map((l) => ({
            ...l,
            id: l.direction,
            amount: { amountMinor: 1000, currency: 'GHS' },
            effectiveFrom: '2020-01-01T00:00:00Z',
            effectiveTo: null,
            journey: { direction: l.direction, pickup: 'Circle', dropoff: 'Madina' },
          })),
    page: { nextCursor: null },
  },
});

beforeEach(() => {
  // Freeze dates only so async rendering and waitFor keep real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-25T19:00:00Z'));
  vi.resetAllMocks();
  session.account.id = 'admin';
  session.client.GET.mockImplementation(async (path) => pricing(path));
});
afterEach(() => vi.useRealTimers());

async function showBulk(applications = [request('Ama'), request('Kojo')]) {
  const onCompleted = vi.fn();
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <BulkStandbyOffers
          applications={applications}
          open
          onClose={vi.fn()}
          onDiscard={vi.fn()}
          onCompleted={onCompleted}
        />
      </MemoryRouter>
    </FluentProvider>,
  );
  await screen.findAllByText(/^outbound: Circle/);
  for (const [index, name] of ['Ama', 'Kojo'].entries()) {
    const row = within(screen.getByRole('region', { name: `Offer for ${name}` }));
    fireEvent.change(row.getByLabelText('Package price (GHS)'), {
      target: { value: String(70 + index * 10) },
    });
    fireEvent.change(row.getByLabelText('Unused outbound credit (GHS)'), {
      target: { value: '1' },
    });
    fireEvent.change(row.getByLabelText('Unused return credit (GHS)'), { target: { value: '2' } });
  }
  fireEvent.change(screen.getByLabelText('Reason', { selector: 'textarea' }), {
    target: { value: 'Reviewed corridor demand' },
  });
  fireEvent.click(screen.getByRole('checkbox'));
  return { onCompleted };
}

it('does not apply one coverage window to a mix of plan durations', async () => {
  const weekly = request('Ama');
  weekly.selection.plan = 'weekly';
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <BulkStandbyOffers
          applications={[weekly, request('Kojo')]}
          open
          onClose={() => {}}
          onCompleted={() => {}}
          onDiscard={() => {}}
        />
      </MemoryRouter>
    </FluentProvider>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('same plan duration');
  expect(screen.getByRole('button', { name: 'Send reviewed offers' })).toBeDisabled();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('updates only fare-based prices and requires a fresh review after changing bulk dates', async () => {
  session.client.POST.mockImplementation(offerReceipt);
  const { onCompleted } = await showBulk();
  const [ama, kojo] = screen.getAllByLabelText('Package price (GHS)');
  const check = screen.getByRole('checkbox');
  const send = screen.getByRole('button', { name: 'Send reviewed offers' });
  fireEvent.click(screen.getByRole('button', { name: 'Use fare-based total for Ama' }));
  fireEvent.change(screen.getByLabelText('Coverage end (exclusive)'), {
    target: { value: daysAfterStart(7) },
  });
  expect(ama).toHaveValue('60.00');
  expect(kojo).toHaveValue('80');
  fireEvent.click(check);
  expect(send).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Coverage end (exclusive)'), {
    target: { value: daysAfterStart(14) },
  });
  expect(ama).toHaveValue('120.00');
  expect(kojo).toHaveValue('80');
  expect(check).not.toBeChecked();
  expect(send).toBeDisabled();
  fireEvent.click(check);
  fireEvent.click(send);
  await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledWith(2));
  expect(session.client.POST.mock.calls.map((c) => c[1].body.price.amountMinor)).toEqual([
    12000, 8000,
  ]);
});

it('never substitutes another rider after filtering and skips undated requests in every selection path', async () => {
  session.client.GET.mockImplementation(async (path, options) =>
    path !== '/v1/ops/standby'
      ? pricing(path)
      : {
          data: {
            data: options.params.query.routeId
              ? [{ ...request('Kofi'), travelDays: [] }, request('Kojo')]
              : [request('Ama')],
            routeDemand: [{ routeId: 'route', routeName: 'Circle to Madina', requests: 2 }],
            page: { nextCursor: null },
          },
        },
  );
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Standby />
      </MemoryRouter>
    </FluentProvider>,
  );
  const directory = within(screen.getByRole('region', { name: 'Rider directory' }));
  fireEvent.click(await directory.findByRole('button', { name: /Ama/ }));
  expect(screen.getByRole('button', { name: 'Selected request' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(directory.getByText('Demand by route'));
  fireEvent.click(directory.getByRole('button', { name: 'Circle to Madina (2)' }));
  const kofi = await directory.findByRole('button', { name: /Kofi/ });
  expect(kofi).toHaveAttribute('aria-pressed', 'false');
  expect(directory.getByRole('button', { name: /Kojo/ })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'All requests' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const invalid = screen.getByRole('checkbox', { name: 'Select Kofi' });
  expect(invalid).toBeDisabled();
  expect(
    within(invalid.closest('tr')!).getByRole('button', { name: 'Prepare offer' }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Select this page' }));
  expect(invalid).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Select Kojo' })).toBeChecked();
  expect(screen.getByText(/1 selected/)).toBeVisible();
  fireEvent.click(kofi);
  expect(screen.getByText(/submit a new request with travel days/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Prepare offer' })).toBeDisabled();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('clears bulk approval when refreshed fares change a calculated price', async () => {
  await showBulk();
  const price = within(screen.getByRole('region', { name: 'Offer for Ama' })).getByLabelText(
    'Package price (GHS)',
  ) as HTMLInputElement;
  fireEvent.click(screen.getByRole('button', { name: 'Use fare-based total for Ama' }));
  const original = Number(price.value);
  expect(original).toBeGreaterThan(0);
  const checked = screen.getByRole('checkbox');
  fireEvent.click(checked);
  expect(checked).toBeChecked();
  session.client.GET.mockImplementation(async (path) => {
    const result = pricing(path);
    for (const row of result.data.data) {
      if ('amount' in row) row.amount.amountMinor *= 2;
    }
    return result;
  });
  fireEvent(document, new Event('visibilitychange'));
  await vi.waitFor(() => expect(price).toHaveValue((original * 2).toFixed(2)));
  expect(checked).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Send reviewed offers' })).toBeDisabled();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('keeps per-rider prices and retries an uncertain send without resending successful offers', async () => {
  session.client.POST.mockImplementationOnce(offerReceipt)
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockImplementationOnce(offerReceipt);
  const { onCompleted } = await showBulk();
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  await screen.findByText(/1 of 2 offers sent/);
  const first = session.client.POST.mock.calls[0]![1],
    second = session.client.POST.mock.calls[1]![1];
  expect(first.body.price.amountMinor).toBe(7000);
  expect(second.body.price.amountMinor).toBe(8000);
  expect(first.params.header['Idempotency-Key']).not.toBe(second.params.header['Idempotency-Key']);
  expect(screen.getByLabelText('Coverage start')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry unsent offers' }));
  await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
  expect(session.client.POST).toHaveBeenCalledTimes(3);
  expect(session.client.POST.mock.calls[2]![1]).toMatchObject({
    params: second.params,
    body: second.body,
  });
});

it('allows a definitive refusal to be corrected while preserving successful rows', async () => {
  session.client.POST.mockResolvedValueOnce({
    error: { error: { message: 'Correct package terms' } },
    response: { status: 409 },
  })
    .mockImplementationOnce(offerReceipt)
    .mockImplementationOnce(offerReceipt);
  const { onCompleted } = await showBulk();
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  await screen.findByText(/1 of 2 offers sent/);
  const row = within(screen.getByRole('region', { name: 'Offer for Ama' }));
  expect(row.getByLabelText('Package price (GHS)')).not.toBeDisabled();
  fireEvent.change(row.getByLabelText('Package price (GHS)'), { target: { value: '75' } });
  expect(screen.getByRole('button', { name: 'Retry unsent offers' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Retry unsent offers' }));
  await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
  const [original, , corrected] = session.client.POST.mock.calls.map((c) => c[1]);
  expect(corrected.body.price.amountMinor).toBe(7500);
  expect(corrected.params.header['Idempotency-Key']).not.toBe(
    original.params.header['Idempotency-Key'],
  );
});

it('validates every row before making any offer request', async () => {
  await showBulk();
  const row = within(screen.getByRole('region', { name: 'Offer for Kojo' }));
  fireEvent.change(row.getByLabelText('Unused return credit (GHS)'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unused return credit (GHS)');
  expect(row.getByLabelText('Unused return credit (GHS)')).toHaveAttribute('aria-invalid', 'true');
  expect(session.client.POST).not.toHaveBeenCalled();
});

describe.each([
  '2026-11-25T17:00:00Z',
  '2026-11-25T19:00:00Z',
  '2026-11-27T19:00:00Z',
  '2026-11-28T09:00:00Z',
  '2027-01-31T19:00:00Z',
  '2028-02-28T19:00:00Z',
])('schedule coverage at %s', (now) => {
  beforeEach(() => vi.setSystemTime(new Date(now)));

  it.each([
    ['starts after coverage', 4, null, false],
    ['ends before the last covered day', 3, 31, false],
    ['covers the exact inclusive boundaries', 3, 32, true],
    ['has no end date', 3, null, true],
  ] as const)('checks schedule dates before bulk sends: %s', async (_, from, to, available) => {
    session.client.GET.mockImplementation(async (path) => {
      const response = pricing(path);
      if (path === '/v1/ops/service-schedules') {
        return {
          data: {
            ...response.data,
            data: response.data.data.map((schedule) => ({
              ...schedule,
              // `from` 3 is the default start itself; 4 is the day after it.
              effectiveFrom: daysAfterStart(from - 3),
              effectiveTo:
                to === null
                  ? null
                  : new Date(
                      Date.parse(suggestedCoverageEnd(defaultStart(), 'monthly')) -
                        (33 - to) * 86400000,
                    )
                      .toISOString()
                      .slice(0, 10),
            })),
          },
        };
      }
      return response;
    });
    session.client.POST.mockImplementation(offerReceipt);
    const { onCompleted } = await showBulk();
    const send = screen.getByRole('button', { name: 'Send reviewed offers' });
    if (available) {
      expect(send).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Use fare-based total for Ama' })).toBeEnabled();
    } else {
      expect(send).toBeDisabled();
      expect(screen.getAllByRole('status')[0]).toHaveTextContent('Outbound service is missing for');
      const departures = screen.getAllByRole('link', { name: 'Check both departures' });
      expect(departures).toHaveLength(2);
      expect(departures[0]).not.toHaveAttribute('target');
      expect(screen.queryByRole('button', { name: 'Use fare-based total for Ama' })).toBeNull();
      fireEvent.click(send);
      expect(session.client.POST).not.toHaveBeenCalled();
      // Correcting coverage recalculates eligibility, rather than leaving a stale error.
      const correctedStart = daysAfterStart(1);
      const correctedEnd = new Date(
        Date.parse(suggestedCoverageEnd(defaultStart(), 'monthly')) - 2 * 86400000,
      )
        .toISOString()
        .slice(0, 10);
      fireEvent.change(screen.getByLabelText('Coverage start'), {
        target: { value: correctedStart },
      });
      fireEvent.change(screen.getByLabelText('Coverage end (exclusive)'), {
        target: { value: correctedEnd },
      });
      fireEvent.click(screen.getByRole('checkbox'));
      expect(send).toBeEnabled();
      fireEvent.click(send);
      await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledWith(2));
      expect(session.client.POST).toHaveBeenCalledTimes(2);
      expect(session.client.POST.mock.calls[0]![1].body).toMatchObject({
        coverageStart: correctedStart,
        coverageEnd: correctedEnd,
      });
    }
  });
});

it('preserves decimal typing and clearing in all amount fields and sends whole pesewas', async () => {
  session.client.POST.mockImplementation(offerReceipt);
  const { onCompleted } = await showBulk();
  const row = within(screen.getByRole('region', { name: 'Offer for Ama' }));
  for (const [label, value] of [
    ['Package price (GHS)', '70.50'],
    ['Unused outbound credit (GHS)', '1.25'],
    ['Unused return credit (GHS)', '2.50'],
  ]) {
    const input = row.getByRole('textbox', { name: label });
    expect(input).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveValue('');
    for (let length = 1; length <= value!.length; length++) {
      fireEvent.change(input, { target: { value: value!.slice(0, length) } });
      expect(input).toHaveValue(value!.slice(0, length));
    }
  }
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
  expect(session.client.POST.mock.calls[0]![1].body).toMatchObject({
    price: { amountMinor: 7050, currency: 'GHS' },
    credits: [
      { direction: 'outbound', creditPerUnusedRide: { amountMinor: 125, currency: 'GHS' } },
      { direction: 'return', creditPerUnusedRide: { amountMinor: 250, currency: 'GHS' } },
    ],
  });
});

it('retains an uncertain receipt through rate limiting and supports finishing a resolved partial batch', async () => {
  session.client.POST.mockRejectedValueOnce(new Error('Lost response'))
    .mockResolvedValueOnce({
      error: { error: { message: 'Wait before retrying' } },
      response: { status: 429 },
    })
    .mockImplementationOnce(offerReceipt)
    .mockResolvedValueOnce({
      error: { error: { message: 'Request was withdrawn' } },
      response: { status: 409 },
    });
  const { onCompleted } = await showBulk();
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  await screen.findByText(/0 of 2 offers sent/);
  fireEvent.click(screen.getByRole('button', { name: 'Retry unsent offers' }));
  await screen.findByText(/unknown: Wait before retrying/);
  expect(screen.queryByRole('button', { name: /Finish batch/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry unsent offers' }));
  await screen.findByText(/1 of 2 offers sent/);
  const calls = session.client.POST.mock.calls.map((c) => c[1]);
  const original = { params: calls[0].params, body: calls[0].body };
  expect(calls[1]).toMatchObject(original);
  expect(calls[2]).toMatchObject(original);
  fireEvent.click(screen.getByRole('button', { name: /Finish batch with 1 sent/ }));
  expect(onCompleted).toHaveBeenCalledWith(1);
  expect(session.client.POST).toHaveBeenCalledTimes(4);
});

it('uses full-queue route totals and server filters, and clears selection and cursor on filter changes', async () => {
  session.client.GET.mockImplementation(async (path, options) =>
    path !== '/v1/ops/standby'
      ? pricing(path)
      : {
          data: {
            data: [request(options.params.query.cursor ? 'Kojo' : 'Ama')],
            routeDemand: [{ routeId: 'route', routeName: 'Circle to Madina', requests: 75 }],
            page: { nextCursor: options.params.query.cursor ? null : 'next' },
          },
        },
  );
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Standby />
      </MemoryRouter>
    </FluentProvider>,
  );
  fireEvent.click(await screen.findByText('Demand by route'));
  fireEvent.click(await screen.findByRole('button', { name: 'Circle to Madina (75)' }));
  await vi.waitFor(() =>
    expect(session.client.GET.mock.lastCall?.[1].params.query.routeId).toBe('route'),
  );
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Ama' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Kojo' }));
  expect(screen.getByText(/2 selected/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Filters'));
  fireEvent.change(screen.getByLabelText('Travel day'), { target: { value: '3' } });
  await vi.waitFor(() =>
    expect(session.client.GET.mock.lastCall?.[1].params.query).toMatchObject({
      routeId: 'route',
      day: 3,
      cursor: undefined,
      state: 'submitted',
    }),
  );
  expect(await screen.findByText(/0 selected/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Rider name'), { target: { value: 'Kojo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await vi.waitFor(() => expect(session.client.GET.mock.lastCall?.[1].params.query.q).toBe('Kojo'));
});

it('stops starting offers when the signed-in account changes during a send', async () => {
  let complete!: (value: unknown) => void;
  session.client.POST.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  await showBulk();
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  await vi.waitFor(() => expect(session.client.POST).toHaveBeenCalledOnce());
  session.account.id = 'another-admin';
  complete(offerReceipt('', session.client.POST.mock.calls[0]![1]));
  await screen.findByText(/1 of 2 offers sent/);
  expect(session.client.POST).toHaveBeenCalledOnce();
});

it('gives an empty offer queue a next step and hides unused bulk controls', async () => {
  session.client.GET.mockImplementation(async (path) =>
    path === '/v1/ops/standby'
      ? { data: { data: [], routeDemand: [], page: { nextCursor: null } } }
      : pricing(path),
  );
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Standby />
      </MemoryRouter>
    </FluentProvider>,
  );
  expect(await screen.findByText('No offers waiting to be prepared.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Prepare bulk offers' })).not.toBeInTheDocument();
  expect(screen.queryByText('Demand by route')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View all applications' }));
  await vi.waitFor(() =>
    expect(session.client.GET.mock.lastCall?.[1].params.query.state).toBeUndefined(),
  );
});

it('clears a hidden rider query without losing the selected day or showing a false empty queue', async () => {
  session.client.GET.mockImplementation(async (path, options) =>
    path === '/v1/ops/standby'
      ? {
          data: {
            data: options.params.query.q ? [] : [request('Ama')],
            routeDemand: [],
            page: { nextCursor: null },
          },
        }
      : pricing(path),
  );
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Standby />
      </MemoryRouter>
    </FluentProvider>,
  );
  await screen.findByRole('checkbox', { name: 'Select Ama' });
  fireEvent.click(screen.getByText('Filters'));
  fireEvent.change(screen.getByLabelText('Travel day'), { target: { value: '3' } });
  const input = screen.getByRole('searchbox', { name: 'Rider name' });
  const search = async () => {
    fireEvent.change(input, { target: { value: 'NoSuchRider' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText('No applications match this search.');
    expect(screen.queryByText('No offers waiting to be prepared.')).not.toBeInTheDocument();
  };
  const restored = async () => {
    expect(await screen.findByRole('checkbox', { name: 'Select Ama' })).toBeEnabled();
    expect(input).toHaveValue('');
    expect(
      session.client.GET.mock.calls.filter(([path]) => path === '/v1/ops/standby').at(-1)?.[1]
        .params.query,
    ).toMatchObject({ q: undefined, day: 3, state: 'submitted' });
  };
  await search();
  // Native clear controls and Escape on a search field emit input with an empty value.
  fireEvent.input(input, { target: { value: '' } });
  await restored();
  await search();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  await restored();
  expect(input).toHaveFocus();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('blocks retired plans and historical offers for individual and bulk sending', async () => {
  const annual = request('Ama');
  annual.selection.plan = 'annual';
  const cancelled = request('Kojo');
  cancelled.offer = {
    id: 'old-offer',
    state: 'cancelled',
    expiresAt: '2026-01-02T00:00:00Z',
    purchaseId: null,
    terms: null,
  };
  session.client.GET.mockImplementation(async (path) =>
    path === '/v1/ops/standby'
      ? {
          data: {
            data: [annual, cancelled, request('Esi')],
            routeDemand: [{ routeId: 'route', routeName: 'Circle to Madina', requests: 3 }],
            page: { nextCursor: null },
          },
        }
      : pricing(path),
  );
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Standby />
      </MemoryRouter>
    </FluentProvider>,
  );
  const directory = within(screen.getByRole('region', { name: 'Rider directory' }));
  fireEvent.click(await directory.findByText('Demand by route'));
  fireEvent.click(await directory.findByRole('button', { name: 'Circle to Madina (3)' }));
  await screen.findByRole('checkbox', { name: 'Select Esi' });
  fireEvent.click(screen.getByRole('button', { name: 'Select this page' }));
  expect(screen.getByRole('checkbox', { name: 'Select Esi' })).toBeChecked();
  for (const [name, reason] of [
    ['Ama', /plan is no longer available/],
    ['Kojo', /already has an offer on record/],
  ] as const) {
    const checkbox = screen.getByRole('checkbox', { name: 'Select ' + name });
    expect(checkbox).toBeDisabled();
    expect(checkbox).not.toBeChecked();
    const row = within(checkbox.closest('tr')!);
    expect(row.getByText(reason)).toBeVisible();
    expect(row.getByRole('button', { name: 'Prepare offer' })).toBeDisabled();
    fireEvent.click(directory.getByRole('button', { name: new RegExp(name) }));
    expect(screen.getByText(reason)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Prepare offer' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'All requests' }));
  }
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('only counts matching receipts and resumes with the same key after an ambiguous reply', async () => {
  session.client.POST.mockImplementationOnce(offerReceipt)
    .mockResolvedValueOnce(offerReceipt('', { params: { path: { id: 'Ama' } } }))
    .mockResolvedValueOnce({ response: { status: 204 } })
    .mockImplementationOnce(offerReceipt);
  const { onCompleted } = await showBulk();
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  await screen.findByText(/1 of 2 offers sent/);
  expect(screen.getByText(/unknown: No matching offer receipt/)).toBeVisible();
  expect(onCompleted).not.toHaveBeenCalled();
  expect(session.client.POST).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Retry unsent offers' }));
  await vi.waitFor(() => expect(session.client.POST).toHaveBeenCalledTimes(3));
  expect(onCompleted).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry unsent offers' }));
  await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledWith(2));
  const [, second, ...retries] = session.client.POST.mock.calls.map((call) => call[1]);
  expect(second.params.path.id).toBe('Kojo');
  expect(retries).toHaveLength(2);
  for (const retry of retries)
    expect(retry).toMatchObject({ params: second.params, body: second.body });
});

it('only makes expired, unaccepted offers available for replacement', async () => {
  const expired = {
    ...request('Ama'),
    state: 'offered' as const,
    offer: {
      id: 'previous',
      state: 'offered' as const,
      expiresAt: new Date().toISOString(),
      purchaseId: null,
      terms: null,
    },
  };
  const rows = [
    expired,
    {
      ...request('Live'),
      state: 'offered',
      offer: { ...expired.offer, expiresAt: '2030-01-01T00:00:00Z' },
    },
    { ...request('Accepting'), state: 'offered', offer: { ...expired.offer, state: 'accepting' } },
    {
      ...request('Checkout'),
      state: 'checkout_open',
      offer: { ...expired.offer, state: 'checkout_open', purchaseId: 'purchase' },
    },
    {
      ...request('Withdrawn'),
      state: 'withdrawn',
      offer: { ...expired.offer, state: 'cancelled' },
    },
  ];
  session.client.GET.mockImplementation(async (path) =>
    path === '/v1/ops/standby'
      ? { data: { data: rows, page: { nextCursor: null } } }
      : pricing(path),
  );
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Standby />
      </MemoryRouter>
    </FluentProvider>,
  );
  expect(await screen.findByRole('checkbox', { name: 'Select Ama' })).toBeEnabled();
  expect(screen.getAllByRole('button', { name: 'Prepare new offer' })).toHaveLength(1);
  for (const row of rows.slice(1))
    expect(screen.getByRole('checkbox', { name: 'Select ' + row.riderName })).toBeDisabled();
});

it('confirms a batch containing both a replacement and a first offer', async () => {
  const ama = request('Ama');
  ama.state = 'offered';
  ama.offer = {
    id: 'old-offer',
    state: 'offered',
    expiresAt: '2026-01-01T00:00:00Z',
    purchaseId: null,
    terms: null,
  };
  const replacement = offerReceipt('', { params: { path: { id: 'old-offer' } } });
  session.client.POST.mockResolvedValueOnce({
    ...replacement,
    data: { data: { ...replacement.data.data, riderId: ama.riderId, selection: ama.selection } },
  }).mockImplementationOnce(offerReceipt);
  const { onCompleted } = await showBulk([ama, request('Kojo')]);
  expect(screen.getByText(/Replacing an expired offer/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Send reviewed offers' }));
  await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledWith(2));
  expect(session.client.POST.mock.calls.map((call) => call[1].params.path.id)).toEqual([
    'Ama',
    'Kojo',
  ]);
});
