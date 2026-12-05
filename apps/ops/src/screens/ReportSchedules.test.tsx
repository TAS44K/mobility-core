import { fireEvent, render, screen, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Reports } from './Reports';

const { client, session } = vi.hoisted(() => {
  const client = { GET: vi.fn(), POST: vi.fn() };
  return { client, session: { client } };
});
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
const staff = { id: '00000000-0000-4000-b000-000000000001', name: 'Review recipient' };
const saved = {
  id: '00000000-0000-4000-b000-000000000002',
  name: 'Morning review',
  report: 'network_performance',
  frequency: 'daily',
  format: 'csv',
  timezone: 'Africa/Accra',
  localTime: '08:30',
  nextRunAt: '2026-12-04T08:30:00Z',
  recipients: [staff],
  createdAt: '2026-12-03T07:30:00Z',
};
const page = (data: unknown[], nextCursor: string | null = null) => ({
  data: { data, page: { nextCursor } },
});
const renderQueue = (path = '/reports?view=schedules') =>
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter initialEntries={[path]}>
        <Reports />
      </MemoryRouter>
    </FluentProvider>,
  );
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const dialog = () => within(screen.getByRole('dialog'));
beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  client.GET.mockImplementation(
    async (path: string, options: { params?: { query?: { cursor?: string } } }) => {
      if (path.endsWith('/schedule-recipients'))
        return options.params?.query?.cursor
          ? page([staff])
          : page([{ id: 'unnamed-staff', name: null }], 'second');
      if (path.endsWith('/schedules/{id}')) return { data: { data: saved } };
      return page([]);
    },
  );
});

it('preserves editor fields across validation and changes frequency only on Apply', async () => {
  renderQueue();
  click('Create schedule');
  fireEvent.change(dialog().getByLabelText('Schedule name'), {
    target: { value: 'Morning review' },
  });
  click('Review new schedule');
  expect(dialog().getByText('Choose at least one authorised recipient.')).toBeVisible();
  click('Edit schedule');
  click('Choose frequency');
  fireEvent.click(dialog().getByRole('radio', { name: /Monthly/ }));
  click('Cancel');
  expect(dialog().getByLabelText('Delivery time')).toHaveValue('06:00');
  expect(dialog().getByLabelText('Schedule name')).toHaveValue('Morning review');
  click('Choose frequency');
  fireEvent.click(dialog().getByRole('radio', { name: /Daily/ }));
  click('Apply frequency');
  expect(dialog().getByLabelText('Delivery time')).toHaveValue('08:30');
  click('Cancel');
  expect(dialog().getByRole('heading', { name: 'Discard schedule changes?' })).toBeVisible();
  click('Keep editing');
  expect(dialog().getByLabelText('Schedule name')).toHaveValue('Morning review');
  click('Cancel');
  click('Discard changes');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(client.POST).not.toHaveBeenCalled();
});

it('retries an unconfirmed save, opens the returned record and retains it when reloaded', async () => {
  client.POST.mockRejectedValueOnce(Error('Connection lost')).mockResolvedValueOnce({
    data: { data: saved },
  });
  const initial = renderQueue();
  click('Create schedule');
  fireEvent.change(dialog().getByLabelText('Schedule name'), { target: { value: saved.name } });
  click('Choose frequency');
  fireEvent.click(dialog().getByRole('radio', { name: /Daily/ }));
  click('Apply frequency');
  click('Choose recipients');
  click('Add recipient');
  const recipient = await dialog().findByRole('radio', { name: staff.name });
  fireEvent.click(recipient);
  click('Add recipient');
  click('Save recipients');
  click('Review new schedule');
  click('Save schedule');
  expect(await dialog().findByText('Connection lost')).toBeVisible();
  click('Try saving again');
  expect(dialog().getByRole('heading', { name: 'Review schedule changes' })).toBeVisible();
  expect(client.POST).toHaveBeenCalledTimes(1);
  click('Save schedule');
  expect(await dialog().findByRole('heading', { name: 'Schedule created' })).toBeVisible();
  expect(client.POST).toHaveBeenCalledTimes(2);
  const [one, two] = client.POST.mock.calls;
  expect(one[1].params.header['Idempotency-Key']).toBeTruthy();
  expect(two[1]).toEqual(one[1]);
  expect(two[1].body).toMatchObject({
    name: saved.name,
    recipientIds: [staff.id],
    frequency: 'daily',
    localTime: '08:30',
    report: 'network_performance',
    format: 'csv',
  });
  click('View new schedule');
  expect(await screen.findByText('No runs recorded for this schedule.')).toBeVisible();
  expect(screen.getByText(staff.name)).toBeVisible();
  initial.unmount();
  renderQueue('/reports?view=schedules&schedule=' + saved.id);
  expect(await screen.findByText(staff.name)).toBeVisible();
  expect(client.GET).toHaveBeenCalledWith(
    '/v1/ops/reports/schedules/{id}',
    expect.objectContaining({ params: expect.objectContaining({ path: { id: saved.id } }) }),
  );
});

it('distinguishes an unavailable list, confirmed empty list and unmatched search', async () => {
  client.GET.mockRejectedValueOnce(Error('List unavailable')).mockResolvedValueOnce(page([]));
  const first = renderQueue();
  expect(await screen.findByText('List unavailable')).toBeVisible();
  expect(screen.queryByText('No schedules yet.')).toBeNull();
  click('Retry');
  expect(await screen.findByText('No schedules yet.')).toBeVisible();
  first.unmount();
  client.GET.mockResolvedValueOnce(page([saved]));
  renderQueue();
  expect(await screen.findByRole('button', { name: /Morning review/ })).toBeVisible();
  fireEvent.change(screen.getByLabelText('Find a schedule'), { target: { value: 'Unmatched' } });
  expect(await screen.findByText('No matching schedules.')).toBeVisible();
  expect(screen.queryByText('No schedules yet.')).toBeNull();
});

it('retains the last loaded schedules when a refresh fails', async () => {
  client.GET.mockResolvedValueOnce(page([saved])).mockRejectedValueOnce(
    Error('Refresh unavailable'),
  );
  renderQueue();
  const row = await screen.findByRole('button', { name: /Morning review/ });
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText('Refresh unavailable')).toBeVisible();
  expect(await screen.findByText('Showing the last loaded schedules.')).toBeVisible();
  expect(row).toBeVisible();
});

it('reports confirmed delivery as unavailable for a queued run with measured eligible recipient count', async () => {
  client.GET.mockImplementation(async (path: string) =>
    path.endsWith('/runs')
      ? page([
          {
            id: 'run',
            dueAt: '2026-12-04T08:30:00Z',
            status: 'queued',
            recipientCount: 1,
            deliveredCount: null,
          },
        ])
      : path.endsWith('/schedules/{id}')
        ? { data: { data: saved } }
        : page([saved]),
  );
  renderQueue('/reports?view=schedules&schedule=' + saved.id);
  expect(await screen.findByText('Confirmed deliveries · Unavailable')).toBeVisible();
  expect(screen.getByText('Queued · 1 recipient')).toBeVisible();
});
