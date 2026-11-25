import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Trips } from './Trips';
import { Riders } from './Riders';
const { get, post, session } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  return { get, post, session: { client: { GET: get, POST: post } } };
});
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
vi.mock('../components/LiveMap', () => ({ LiveMap: () => <div>Map</div> }));
const trip = (id: string) => ({
  id,
  routeId: id,
  serviceDate: '2026-09-25',
  scheduledAt: '2026-09-25T06:00:00Z',
  direction: 'outbound',
  status: 'scheduled',
  stops: [],
  editToken: '"trip:1"',
});
let historyBack: () => void;
function BackControl() {
  const navigate = useNavigate();
  historyBack = () => navigate(-1);
  return null;
}
function show(url = '/trips?date=2026-09-25') {
  return render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter initialEntries={[url]}>
        <BackControl />
        <Trips />
      </MemoryRouter>
    </FluentProvider>,
  );
}
beforeEach(() => {
  // jsdom has no layout. Tabster otherwise treats every field as invisible,
  // focuses the dialog surface and later hides that inactive modal. Supply
  // visible-page geometry while preserving genuinely hidden/removed elements.
  vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800));
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (!this.isConnected || this === document.body) return null;
    for (let element: HTMLElement | null = this; element; element = element.parentElement) {
      if (getComputedStyle(element).display === 'none') return null;
    }
    return getComputedStyle(this).position === 'fixed' ? null : this.parentElement;
  });
  get.mockReset();
  post.mockReset();
  post.mockResolvedValue({ data: { data: {} } });
  get.mockImplementation(async (path: string) => ({
    data: {
      data:
        path === '/v1/ops/trips'
          ? [trip('A'), trip('B')]
          : path === '/v1/ops/routes'
            ? [
                { id: 'A', name: 'Route A' },
                { id: 'B', name: 'Route B' },
              ]
            : path === '/v1/ops/overview'
              ? { trips: [] }
              : path === '/v1/ops/trips/{id}/manifest'
                ? { riders: [] }
                : [],
      page: { nextCursor: null },
    },
  }));
});
afterEach(() => vi.restoreAllMocks());
it('keeps a manually opened trip selected after visibility refresh', async () => {
  show();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[0]);
  await screen.findByRole('complementary', { name: 'Trip detail' });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await waitFor(() =>
    expect(screen.queryByRole('complementary', { name: 'Trip detail' })).toBeInTheDocument(),
  );
});
it('keeps cancellation accessible after the modal focus manager updates', async () => {
  show();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[1]);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel trip' }));
  // Tabster updates inactive modal accessibility after 250 ms. Exercise that
  // update explicitly so a fast local run cannot miss the CI failure.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  const dialog = screen.getByRole('dialog', { name: 'Cancel trip' });
  expect(within(dialog).getByRole('textbox', { name: 'Reason' })).toHaveFocus();
});
it('keeps cancellation targeting B after visibility refresh', async () => {
  show('/trips?date=2026-09-25&search=A&trip=A');
  await screen.findByRole('complementary', { name: 'Trip detail' });
  fireEvent.change(screen.getByRole('textbox', { name: 'Search trips' }), {
    target: { value: '' },
  });
  const bRow = screen.getByRole('table').querySelectorAll('tbody tr')[1];
  fireEvent.click(within(bRow as HTMLElement).getByRole('button', { name: 'Open' }));
  const drawer = screen.getByRole('complementary', { name: 'Trip detail' });
  expect(
    within(drawer).getByRole('heading', {
      level: 2,
    }),
  ).toHaveTextContent('Route B');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel trip' }));
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox'), {
    target: { value: 'Cancel B only' },
  });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await waitFor(() => {
    expect(drawer).toBeInTheDocument();
    // A correctly focused modal hides the background drawer from accessibility.
    expect(within(drawer).getByRole('heading', { level: 2, hidden: true })).toHaveTextContent(
      'Route B',
    );
  });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel trip' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/v1/ops/trips/{id}/cancel',
      expect.objectContaining({
        params: expect.objectContaining({ path: { id: 'B' } }),
        body: { reason: 'Cancel B only' },
      }),
    ),
  );
});
it('opens a linked trip on a later page automatically', async () => {
  const original = get.getMockImplementation()!;
  get.mockImplementation(async (path: string, options: any) =>
    path === '/v1/ops/trips'
      ? {
          data: {
            data: options.params.query.cursor ? [trip('B')] : [trip('A')],
            page: { nextCursor: options.params.query.cursor ? null : 'next-page' },
          },
        }
      : original(path, options),
  );
  show('/trips?date=2026-09-25&search=B&trip=B');
  await screen.findByRole('complementary', { name: 'Trip detail' });
  expect(get.mock.calls.filter(([p]) => p === '/v1/ops/trips')).toHaveLength(2);
});
it('page request failure shows error and recovers via Previous', async () => {
  const original = get.getMockImplementation()!;
  get.mockImplementation(async (path: string, options: any) =>
    path === '/v1/ops/trips'
      ? options.params.query.cursor
        ? { error: { error: { message: 'Page unavailable' } } }
        : { data: { data: [trip('A')], page: { nextCursor: 'next-page' } } }
      : original(path, options),
  );
  show();
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Page unavailable');
  expect(screen.queryByText('No departures match this view.')).not.toBeInTheDocument();
  expect(
    screen.getByText('Departure data is unavailable. Retry to load the board.'),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
  await screen.findByRole('table');
});
it('rider directory failure never claims nothing matches', async () => {
  get.mockResolvedValue({ error: { error: { message: 'Directory unavailable' } } });
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter>
        <Riders />
      </MemoryRouter>
    </FluentProvider>,
  );
  await screen.findAllByRole('alert');
  expect(screen.queryByText('Nothing to show for these filters.')).not.toBeInTheDocument();
});
it('fetches a changed date range once without repeated aborts or retries', async () => {
  const original = get.getMockImplementation()!;
  let readsForNewDate = 0;
  get.mockImplementation(async (path: string, options: any) => {
    if (path === '/v1/ops/trips' && options.params.query.fromDate === '2026-09-26') {
      readsForNewDate++;
      if (readsForNewDate > 3) return new Promise(() => {});
    }
    return original(path, options);
  });
  show();
  await screen.findByRole('table');
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-09-26' } });
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-09-26' } });
  await waitFor(() => expect(readsForNewDate).toBeGreaterThan(0));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  expect(readsForNewDate).toBeLessThanOrEqual(2);
});

it('keeps an open cancellation bound to its original trip after browser Back', async () => {
  show();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[1]);
  const drawer = screen.getByRole('complementary', { name: 'Trip detail' });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel trip' }));
  const dialog = await screen.findByRole('dialog', { name: 'Cancel trip' });
  const reason = within(dialog).getByRole('textbox');
  // fireEvent.change does not focus the field as typing in the browser does.
  // Establish the modal's focus before removing its original trigger with Back.
  await act(async () => reason.focus());
  expect(reason).toHaveFocus();
  fireEvent.change(reason, {
    target: { value: 'Cancel original B' },
  });
  await act(async () => historyBack());
  await waitFor(() => expect(drawer).not.toBeInTheDocument());
  const retainedDialog = await screen.findByRole('dialog', { name: 'Cancel trip' });
  expect(retainedDialog).toBe(dialog);
  expect(within(retainedDialog).getByRole('textbox')).toHaveValue('Cancel original B');
  fireEvent.click(within(retainedDialog).getByRole('button', { name: 'Cancel trip' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/v1/ops/trips/{id}/cancel',
      expect.objectContaining({
        params: expect.objectContaining({ path: { id: 'B' } }),
        body: { reason: 'Cancel original B' },
      }),
    ),
  );
});
it('refreshes details found by later-page lookup when Refresh is clicked', async () => {
  const original = get.getMockImplementation()!;
  let laterPageReads = 0;
  get.mockImplementation(async (path: string, options: any) => {
    if (path !== '/v1/ops/trips') return original(path, options);
    if (!options.params.query.cursor)
      return { data: { data: [trip('A')], page: { nextCursor: 'next-page' } } };
    laterPageReads++;
    return {
      data: {
        data: [{ ...trip('B'), status: laterPageReads === 1 ? 'scheduled' : 'cancelled' }],
        page: { nextCursor: null },
      },
    };
  });
  show('/trips?date=2026-09-25&search=B&trip=B');
  const drawer = await screen.findByRole('complementary', { name: 'Trip detail' });
  expect(within(drawer).getByRole('button', { name: 'Cancel trip' })).toBeEnabled();
  fireEvent.click(screen.getAllByRole('button', { name: 'Refresh' })[0]);
  await waitFor(() =>
    expect(
      within(screen.getByRole('complementary', { name: 'Trip detail' })).getByRole('button', {
        name: 'Cancel trip',
      }),
    ).toBeDisabled(),
  );
  expect(laterPageReads).toBeGreaterThan(1);
});
