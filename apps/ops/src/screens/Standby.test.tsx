import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FluentProvider } from '@fluentui/react-components';
import { expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Standby } from './Standby';
import { offerReceipt } from '../test/offer-receipt';
const { session } = vi.hoisted(() => ({ session: { client: { GET: vi.fn(), POST: vi.fn() } } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const legs = ['outbound', 'return'].map((direction) => ({
  direction,
  scheduleId: direction,
  patternVersionId: direction,
  pickupOccurrenceId: `${direction}-a`,
  dropoffOccurrenceId: `${direction}-b`,
}));
/** Standby with one request; `priced` says which directions have a published fare. */
function serve(priced: string[] = ['outbound', 'return'], returnEnd: string | null = null) {
  session.client.GET.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/standby'
          ? [
              {
                id: 'request',
                riderId: 'rider',
                riderName: 'Ama',
                routeName: 'B to C',
                state: 'submitted',
                travelDays: [1, 3, 5],
                offer: null,
                selection: { routeId: 'route', plan: 'monthly', useCredit: false, legs },
                createdAt: '2026-01-01T00:00:00Z',
              },
            ]
          : path === '/v1/ops/service-schedules'
            ? legs.map((l) => ({
                id: l.scheduleId,
                weekdays: [1, 2, 3, 4, 5],
                effectiveFrom: '2020-01-01',
                effectiveTo: l.direction === 'return' ? returnEnd : null,
              }))
            : legs
                .filter((l) => priced.includes(l.direction))
                .map((l, i) => ({
                  ...l,
                  id: `fare-${i}`,
                  amount: { amountMinor: 500 + i * 300, currency: 'GHS' },
                  effectiveFrom: '2020-01-01T00:00:00Z',
                  effectiveTo: null,
                  journey: { pickup: 'B', dropoff: 'C', direction: l.direction },
                })),
      page: { nextCursor: null },
    },
  }));
}
function renderStandby() {
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Standby />
      </MemoryRouter>
    </FluentProvider>,
  );
}

async function openOffer() {
  renderStandby();
  // Generous waits for loaded data: CI runs every Ops test file at once.
  fireEvent.click(
    await screen.findByRole('button', { name: 'Prepare offer' }, { timeout: 10_000 }),
  );
  const dialog = within(screen.getByRole('dialog'));
  // Fares load first; until they do, the offer cannot be sent.
  await dialog.findByText(/^outbound: \d+ rides/, undefined, { timeout: 10_000 });
  return dialog;
}
function fill(dialog: ReturnType<typeof within>, price = '70') {
  fireEvent.change(dialog.getByLabelText('Agreed package price (GHS)'), {
    target: { value: price },
  });
  fireEvent.change(dialog.getByLabelText('Credit per unused outbound ride (GHS)'), {
    target: { value: '1' },
  });
  fireEvent.change(dialog.getByLabelText('Credit per unused return ride (GHS)'), {
    target: { value: '2' },
  });
  fireEvent.change(dialog.getByLabelText('Reason', { selector: 'textarea' }), {
    target: { value: 'Seat freed' },
  });
}

it(
  'requires explicit price and two credit rates and retries unchanged terms with one key',
  { timeout: 30_000 },
  async () => {
    serve();
    session.client.POST.mockResolvedValue({
      error: { error: { message: 'Response unavailable; retry safely.' } },
    });
    const dialog = await openOffer();
    expect(dialog.getByLabelText('Agreed package price (GHS)')).toHaveValue('');
    expect(dialog.getByLabelText('Credit per unused outbound ride (GHS)')).toHaveValue('');
    fireEvent.change(dialog.getByLabelText('Agreed package price (GHS)'), {
      target: { value: '70' },
    });
    fireEvent.change(dialog.getByLabelText('Credit per unused outbound ride (GHS)'), {
      target: { value: '1' },
    });
    fireEvent.change(dialog.getByLabelText('Credit per unused return ride (GHS)'), {
      target: { value: '2' },
    });
    fireEvent.change(dialog.getByLabelText('Reason', { selector: 'textarea' }), {
      target: { value: 'Seat freed' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Send offer', hidden: true }));
    await dialog.findByText('Response unavailable; retry safely.', undefined, { timeout: 10_000 });
    expect(dialog.getByLabelText('Agreed package price (GHS)')).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Retry offer', hidden: true }));
    await vi.waitFor(() => expect(session.client.POST).toHaveBeenCalledTimes(2));
    const first = session.client.POST.mock.calls[0]![1],
      second = session.client.POST.mock.calls[1]![1];
    expect(second).toMatchObject({ params: first.params, body: first.body });
    expect(first.body.price).toEqual({ amountMinor: 7000, currency: 'GHS' });
    expect(first.body.credits).toEqual([
      { direction: 'outbound', creditPerUnusedRide: { amountMinor: 100, currency: 'GHS' } },
      { direction: 'return', creditPerUnusedRide: { amountMinor: 200, currency: 'GHS' } },
    ]);
    expect(first.params.header['Idempotency-Key']).toBeTruthy();
  },
);

it(
  'unlocks the terms after the API refuses an offer, and sends the corrected one afresh',
  { timeout: 30_000 },
  async () => {
    session.client.POST.mockReset();
    serve();
    session.client.POST.mockResolvedValueOnce({
      error: {
        error: {
          message: 'Ops must publish a fare for these stops.',
          code: 'fare_unavailable',
          requestId: 'req-123',
        },
      },
      response: { status: 409 },
    }).mockImplementationOnce(offerReceipt);
    const dialog = await openOffer();
    fill(dialog);
    fireEvent.click(dialog.getByRole('button', { name: 'Send offer', hidden: true }));
    await dialog.findByText(
      'Ops must publish a fare for these stops. Reference fare_unavailable · req-123',
      undefined,
      {
        timeout: 10_000,
      },
    );
    // A refusal created nothing: the operator can change the terms.
    const price = dialog.getByLabelText('Agreed package price (GHS)');
    expect(price).not.toBeDisabled();
    fireEvent.change(price, { target: { value: '65' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Send offer', hidden: true }));
    await vi.waitFor(() => expect(session.client.POST).toHaveBeenCalledTimes(2));
    const [first, second] = session.client.POST.mock.calls.map((call) => call[1]);
    expect(second.body.price).toEqual({ amountMinor: 6500, currency: 'GHS' });
    expect(second.params.header['Idempotency-Key']).not.toBe(
      first.params.header['Idempotency-Key'],
    );
  },
);

it(
  'will not send an offer while a direction has no published fare, and says which',
  { timeout: 30_000 },
  async () => {
    session.client.POST.mockReset();
    serve(['outbound']);
    const dialog = await openOffer();
    fill(dialog);
    expect(await dialog.findByRole('status', undefined, { timeout: 10_000 })).toHaveTextContent(
      'No fare is published for the return stops',
    );
    expect(dialog.getByRole('button', { name: 'Send offer', hidden: true })).toBeDisabled();
    expect(session.client.POST).not.toHaveBeenCalled();
  },
);

it('opens a listed request and shows only its recorded offer status', async () => {
  serve();
  renderStandby();
  const directory = await screen.findByRole('region', { name: 'Rider directory' });
  fireEvent.click(await within(directory).findByRole('button', { name: /Ama/ }));
  const demand = screen.getByRole('region', { name: 'Waitlist & offers' });
  expect(within(demand).getByRole('button', { name: 'Prepare offer' })).toBeEnabled();
  fireEvent.click(within(demand).getByRole('button', { name: 'Offer status' }));
  expect(within(demand).getByText('This request has no recorded offer.')).toBeVisible();
  expect(within(directory).getByRole('link', { name: 'Rider directory' })).toHaveAttribute(
    'href',
    '/riders',
  );
});

it('requires agreement on a manual price after the missing return dates are corrected', async () => {
  session.client.POST.mockReset();
  serve(['outbound', 'return'], '2031-12-31');
  const dialog = await openOffer();
  fill(dialog);
  const start = dialog.getByLabelText('Coverage start');
  const end = dialog.getByLabelText('Coverage end (exclusive)');
  const send = dialog.getByRole('button', { name: 'Send offer', hidden: true });
  fireEvent.change(start, { target: { value: '2031-12-28' } });
  fireEvent.change(end, { target: { value: '2032-01-28' } });
  expect(dialog.getByRole('status')).toHaveTextContent(
    'Return service is missing for 1 Jan 2032 to 27 Jan 2032.',
  );
  expect(dialog.getByRole('status')).toHaveTextContent(
    'The latest coverage end you can enter is 1 Jan 2032 (exclusive).',
  );
  expect(dialog.getByRole('link', { name: /Check both departures/ })).not.toHaveAttribute('target');
  expect(dialog.getByRole('link', { name: /Check both departures/ })).toHaveAttribute(
    'href',
    '/network?route=route&step=schedules',
  );
  expect(dialog.queryByText(/return: 0 rides/)).not.toBeInTheDocument();
  expect(send).toBeDisabled();
  fireEvent.change(end, { target: { value: '2032-01-01' } });
  expect(dialog.queryByRole('status')).not.toBeInTheDocument();
  expect(send).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Keep GHS 70 for these dates' }));
  expect(send).toBeEnabled();
  fireEvent.change(end, { target: { value: '2031-12-28' } });
  expect(dialog.getByRole('status')).toHaveTextContent('Choose an end date after the start date.');
  expect(send).toBeDisabled();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('shows the recipient and submits the fare for the revised number of rides', async () => {
  session.client.POST.mockReset().mockImplementation(offerReceipt);
  serve();
  const dialog = await openOffer();
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Prepare subscription offer for Ama');
  fill(dialog);
  const price = dialog.getByLabelText('Agreed package price (GHS)');
  const start = dialog.getByLabelText('Coverage start');
  const end = dialog.getByLabelText('Coverage end (exclusive)');
  fireEvent.click(dialog.getByRole('button', { name: /Use fare-based total/ }));
  fireEvent.change(end, { target: { value: '' } });
  expect(price).toHaveValue('');
  fireEvent.change(start, { target: { value: '2032-01-05' } });
  expect(price).toHaveValue('');
  fireEvent.change(end, { target: { value: '2032-01-12' } });
  expect(price).toHaveValue('39.00');
  fireEvent.change(end, { target: { value: '2032-01-19' } });
  expect(price).toHaveValue('78.00');
  fireEvent.click(dialog.getByRole('button', { name: 'Send offer' }));
  await vi.waitFor(() => expect(session.client.POST).toHaveBeenCalledOnce());
  expect(session.client.POST.mock.calls[0]![1]).toMatchObject({
    params: { path: { id: 'request' } },
    body: { price: { amountMinor: 7800 }, coverageStart: '2032-01-05', coverageEnd: '2032-01-19' },
  });
});

it('retains the original receipt key after an unanswered offer and a rate-limited retry', async () => {
  session.client.POST.mockReset()
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValueOnce({
      error: { error: { message: 'Try again later' } },
      response: { status: 429 },
    })
    .mockImplementationOnce(offerReceipt);
  serve();
  const dialog = await openOffer();
  fill(dialog);
  fireEvent.click(dialog.getByRole('button', { name: 'Send offer' }));
  await dialog.findByText('Connection lost');
  fireEvent.click(dialog.getByRole('button', { name: 'Retry offer' }));
  await dialog.findByText('Try again later');
  expect(dialog.getByLabelText('Agreed package price (GHS)')).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Retry offer' }));
  await vi.waitFor(() => expect(session.client.POST).toHaveBeenCalledTimes(3));
  const [first, ...retries] = session.client.POST.mock.calls.map((call) => call[1]);
  for (const retry of retries)
    expect(retry).toMatchObject({ params: first.params, body: first.body });
});

it('explains why an expired original schedule cannot be repaired by adding another period', async () => {
  serve(['outbound', 'return'], '2022-12-31');
  session.client.POST.mockReset();
  const dialog = await openOffer();
  expect(dialog.getByRole('status')).toHaveTextContent(
    'These departures have no shared dates left.',
  );
  expect(dialog.getByRole('status')).toHaveTextContent(
    'A new service period requires a new rider request.',
  );
  expect(dialog.getByRole('button', { name: 'Send offer' })).toBeDisabled();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('shows the direction and total unused credit limits before attempting to send', async () => {
  session.client.POST.mockReset();
  serve();
  const dialog = await openOffer();
  fill(dialog, '1');
  const send = dialog.getByRole('button', { name: 'Send offer' });
  const outbound = dialog.getByLabelText('Credit per unused outbound ride (GHS)');
  expect(dialog.getByRole('alert')).toHaveTextContent('exceeds the package price');
  expect(send).toBeDisabled();
  fireEvent.change(outbound, { target: { value: '5.01' } });
  expect(dialog.getByRole('alert')).toHaveTextContent(
    'maximum credit per unused outbound ride is GHS 5.00',
  );
  expect(send).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Agreed package price (GHS)'), {
    target: { value: '150' },
  });
  fireEvent.change(outbound, { target: { value: '5.00' } });
  expect(dialog.queryByRole('alert')).toBeNull();
  expect(send).toBeEnabled();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('flags both credit caps alongside a monthly date gap and counts five rides each way at the boundary', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2037-12-26T12:00:00Z'));
  try {
    session.client.POST.mockReset();
    serve();
    const original = session.client.GET.getMockImplementation()!;
    session.client.GET.mockImplementation(async (path: string) => {
      const result = await original(path);
      for (const row of result.data.data) {
        if (path === '/v1/ops/standby') row.travelDays = [1, 2, 3, 4, 5];
        else if (path === '/v1/ops/service-schedules') row.effectiveTo = '2038-01-03';
        else if (row.amount) row.amount.amountMinor = 650;
      }
      return result;
    });
    renderStandby();
    fireEvent.click(await screen.findByRole('button', { name: 'Prepare offer' }));
    const dialog = within(screen.getByRole('dialog'));
    const status = await dialog.findByRole('status');
    expect(status).toHaveTextContent('Outbound service is missing for 4 Jan 2038 to 27 Jan 2038.');
    expect(status).toHaveTextContent('Return service is missing for 4 Jan 2038 to 27 Jan 2038.');
    expect(status).toHaveTextContent('4 Jan 2038 (exclusive)');
    fill(dialog, '330');
    for (const direction of ['outbound', 'return'])
      fireEvent.change(dialog.getByLabelText('Credit per unused ' + direction + ' ride (GHS)'), {
        target: { value: '10' },
      });
    const warning = dialog.getByRole('alert');
    expect(warning).toHaveTextContent('outbound ride is GHS 6.50');
    expect(warning).toHaveTextContent('return ride is GHS 6.50');
    const end = dialog.getByLabelText('Coverage end (exclusive)');
    fireEvent.change(end, { target: { value: '2038-01-05' } });
    expect(dialog.getByRole('status')).toHaveTextContent(
      'Return service is missing for 4 Jan 2038.',
    );
    fireEvent.change(end, { target: { value: '2038-01-04' } });
    expect(dialog.queryByRole('status')).toBeNull();
    expect(dialog.getByText(/^outbound: 5 rides/)).toBeVisible();
    expect(dialog.getByText(/^return: 5 rides/)).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Use fare-based total (GHS 65.00)' }));
    expect(dialog.getByRole('button', { name: 'Send offer' })).toBeDisabled();
    for (const direction of ['outbound', 'return'])
      fireEvent.change(dialog.getByLabelText('Credit per unused ' + direction + ' ride (GHS)'), {
        target: { value: '6.50' },
      });
    expect(dialog.getByRole('button', { name: 'Send offer' })).toBeEnabled();
    expect(session.client.POST).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('identifies the recipient and returns to the initiating action after cancellation', async () => {
  serve();
  session.client.POST.mockReset();
  renderStandby();
  const launcher = await screen.findByRole('button', { name: 'Prepare offer' });
  expect(screen.queryByRole('button', { name: 'Send offer' })).not.toBeInTheDocument();
  launcher.focus();
  fireEvent.click(launcher);
  const form = within(screen.getByRole('dialog'));
  expect(form.getByRole('heading', { name: 'Prepare subscription offer for Ama' })).toBeVisible();
  expect(form.getByRole('button', { name: 'Send offer' })).toBeDisabled();
  fireEvent.click(form.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(launcher).toHaveFocus();
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('keeps the same offer on an empty HTTP error and closes only after its receipt', async () => {
  serve();
  session.client.POST.mockReset()
    .mockResolvedValueOnce({ response: { status: 503 }, error: undefined })
    .mockResolvedValueOnce({ response: { status: 201 }, data: {} })
    .mockImplementationOnce(offerReceipt);
  const dialog = await openOffer();
  fill(dialog);
  fireEvent.click(dialog.getByRole('button', { name: 'Send offer' }));
  await dialog.findByText(/No matching offer receipt/);
  expect(dialog.getByLabelText('Agreed package price (GHS)')).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Retry offer' }));
  await vi.waitFor(() => expect(session.client.POST).toHaveBeenCalledTimes(2));
  await dialog.findByText(/No matching offer receipt/);
  fireEvent.click(dialog.getByRole('button', { name: 'Retry offer' }));
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const [first, ...retries] = session.client.POST.mock.calls.map((call) => call[1]);
  expect(retries).toHaveLength(2);
  expect(first.params.header['Idempotency-Key']).toBeTruthy();
  for (const retry of retries)
    expect(retry).toMatchObject({ params: first.params, body: first.body });
});

it(
  'groups new route demand across pages and sends only the reviewed match',
  { timeout: 20000 },
  async () => {
    session.client.POST.mockReset();
    session.client.POST.mockImplementation(offerReceipt);
    serve();
    const original = session.client.GET.getMockImplementation()!;
    session.client.GET.mockImplementation(async (path: string, options) => {
      const page = (rows: unknown[], nextCursor: string | null = null) => ({
        data: { data: rows, page: { nextCursor } },
      });
      if (path === '/v1/ops/route-interests') {
        if (session.client.POST.mock.calls.length) return page([]);
        const second = !!options.params.query.cursor;
        return page(
          [
            {
              id: second ? 'second' : 'first',
              riderName: second ? 'Kojo' : 'Esi',
              riderId: second ? 'two' : 'one',
              state: 'pending',
              createdAt: '2026-12-01T10:00:00Z',
              preferences: {
                origin: second ? 'circle' : 'Circle',
                destination: 'Madina',
                outboundTime: '06:30',
                returnTime: '17:00',
                travelDays: [1, 3, 5],
                plan: 'monthly',
              },
            },
          ],
          second ? null : 'next',
        );
      }
      if (path === '/v1/ops/routes')
        return page([{ id: 'route', name: 'Circle to Madina', archived: false }]);
      if (path === '/v1/ops/service-schedules')
        return page(
          legs.map((leg) => ({
            id: leg.scheduleId,
            patternVersionId: leg.patternVersionId,
            weekdays: [1, 3, 5],
            effectiveFrom: '2020-01-01',
            effectiveTo: null,
            localDeparture: leg.direction === 'return' ? '17:00' : '06:30',
          })),
        );
      return original(path, options);
    });
    renderStandby();
    fireEvent.click(screen.getByRole('button', { name: 'Route demand' }));
    expect(await screen.findByText('2 riders')).toBeVisible();
    fireEvent.click(screen.getAllByRole('button', { name: 'Match route' })[0]!);
    await screen.findByRole('option', { name: 'Circle to Madina' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Published service' }), {
      target: { value: 'route' },
    });
    for (const name of ['Outbound service', 'Return service']) {
      const select = await screen.findByRole('combobox', { name });
      expect(screen.getByRole('button', { name: 'Review offer' })).toBeDisabled();
      fireEvent.change(select, {
        target: { value: (select as HTMLSelectElement).options[1]!.value },
      });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Review offer' }));
    const dialog = within(screen.getByRole('dialog'));
    await dialog.findByText(/^outbound: \d+ rides/);
    expect(session.client.POST).not.toHaveBeenCalled();
    fill(dialog);
    fireEvent.click(dialog.getByRole('button', { name: 'Send offer', hidden: true }));
    await screen.findByText(/Offer sent to Esi/);
    expect(session.client.POST).toHaveBeenCalledTimes(1);
    expect(session.client.POST.mock.calls[0]).toEqual([
      '/v1/ops/route-interests/{id}/offers',
      expect.objectContaining({
        params: expect.objectContaining({ path: { id: 'first' } }),
        body: {
          routeId: 'route',
          legs,
          offer: expect.objectContaining({ price: { amountMinor: 7000, currency: 'GHS' } }),
        },
      }),
    ]);
  },
);

it('prepares an expired offer from the original request and checks the replacement receipt on retry', async () => {
  serve();
  const read = session.client.GET.getMockImplementation()!;
  session.client.GET.mockImplementation(async (path, options) => {
    const result = await read(path, options);
    if (path === '/v1/ops/standby') {
      const [row] = result.data.data;
      result.data.data =
        options.params.query.state === 'offered'
          ? [
              {
                ...row,
                state: 'offered',
                offer: {
                  id: 'expired',
                  state: 'offered',
                  expiresAt: '2020-01-01T00:00:00Z',
                  purchaseId: null,
                  terms: null,
                },
              },
            ]
          : [];
    }
    return result;
  });
  const fresh = offerReceipt('', { params: { path: { id: 'expired' } } });
  session.client.POST.mockReset()
    .mockImplementationOnce(offerReceipt)
    .mockResolvedValueOnce({
      ...fresh,
      data: { data: { ...fresh.data.data, riderId: 'rider', selection: { routeId: 'route' } } },
    });
  renderStandby();
  fireEvent.click(await screen.findByRole('button', { name: 'View sent and expired offers' }));
  expect(await screen.findByText('Expired')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Prepare new offer' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: /Ama/ }));
  fireEvent.click(screen.getByRole('button', { name: 'View offer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Prepare new offer' }));
  const dialog = within(screen.getByRole('dialog'));
  await dialog.findByText(/^outbound: \d+ rides/);
  expect(dialog.getByLabelText('Agreed package price (GHS)')).toHaveValue('');
  fill(dialog);
  fireEvent.click(dialog.getByRole('button', { name: 'Send offer', hidden: true }));
  await dialog.findByText(/No matching offer receipt/);
  fireEvent.click(dialog.getByRole('button', { name: 'Retry offer', hidden: true }));
  expect(await screen.findByText('New offer sent to Ama.')).toBeVisible();
  const [first, second] = session.client.POST.mock.calls.map((call) => call[1]);
  expect(first.params.path.id).toBe('request');
  expect(second).toMatchObject({ params: first.params, body: first.body });
});
