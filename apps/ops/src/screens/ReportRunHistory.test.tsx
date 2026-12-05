import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import type { components } from '../generated/api';
import { ReportRunHistory, useOwnerReportHistory } from './ReportRunHistory';
import { ReportScheduleMetrics } from './ReportScheduleMetrics';
import { ReportSchedules } from './ReportSchedules';

const { session } = vi.hoisted(() => ({ session: { client: { GET: vi.fn() } } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
type Run = components['schemas']['OpsReportHistoryRun'];
type Schedule = components['schemas']['OpsReportSchedule'];

const schedule: Schedule = {
  id: '00000000-0000-4000-b000-000000000101',
  name: 'Review report',
  recipients: [],
  report: 'network_performance',
  format: 'csv',
  frequency: 'daily',
  timezone: 'Africa/Accra',
  localTime: '06:00',
  createdAt: '2026-11-30T06:00:00Z',
  nextRunAt: '2026-12-05T06:00:00Z',
};
const sibling = { ...schedule, id: '00000000-0000-4000-b000-000000000102' };
const run: Run = {
  deliverySummary: {
    recordedRecipientCount: 0,
    unavailableRecipientCount: 1,
    queuedCount: 0,
    retryingCount: 0,
    acceptedCount: 0,
    failedCount: 0,
    cancelledCount: 0,
    unknownCount: 0,
  },
  id: '00000000-0000-4000-b000-000000000201',
  scheduleId: schedule.id,
  scheduleName: schedule.name,
  dueAt: '2026-12-03T06:00:00Z',
  status: 'queued',
  recipientCount: 1,
  deliveredCount: null,
  fileAvailable: false,
  generatedAt: null,
  filePeriod: null,
};
const skipped: Run = {
  ...run,
  id: '00000000-0000-4000-b000-000000000202',
  scheduleId: sibling.id,
  dueAt: '2026-12-02T06:00:00Z',
  status: 'no_eligible_recipients',
  recipientCount: 0,
};
const recipientId = '00000000-0000-4000-b000-000000000301';
const page = (data: Run[], nextCursor: string | null = null) => ({
  data: { data, page: { nextCursor } },
});
function LocationValue() {
  return <output aria-label="Location">{useLocation().search}</output>;
}
function HistoryScreen() {
  const [params] = useSearchParams();
  const history = useOwnerReportHistory(!params.has('run'));
  return <ReportRunHistory schedules={[schedule, sibling]} history={history} />;
}
function open(path = '/reports?view=history') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationValue />
      <HistoryScreen />
    </MemoryRouter>,
  );
}
function metric(label: string) {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
}
const get = session.client.GET;
beforeEach(() => {
  vi.resetAllMocks();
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
});

it('keeps the selected schedule and inclusive dates when returning from a paginated run, with provider confirmation unknown', async () => {
  get.mockImplementation(
    async (path: string, options: { params: { query?: { cursor?: string } } }) => {
      if (path.endsWith('/{id}'))
        return {
          data: {
            data: {
              ...run,
              recipients: [
                {
                  id: recipientId,
                  name: null,
                  currentEligibility: 'ineligible',
                  deliveryStatus: 'unavailable',
                  attempts: [],
                  retryAvailable: false,
                },
              ],
            },
          },
        };
      return options.params.query?.cursor ? page([run]) : page([skipped], 'second');
    },
  );
  open();
  expect(await screen.findAllByRole('link', { name: /^Open Review report/ })).toHaveLength(2);
  expect(metric('Recipient deliveries')).toBe('Unavailable');
  expect(metric('Successful')).toBe('Unavailable');
  expect(metric('Unresolved runs')).toBe('At least 1');
  fireEvent.change(screen.getByRole('combobox', { name: 'Schedule' }), {
    target: { value: schedule.id },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Period' }));
  const period = within(screen.getByRole('dialog', { name: 'Delivery period' }));
  fireEvent.change(period.getByLabelText('Start date'), { target: { value: '2026-12-03' } });
  fireEvent.change(period.getByLabelText('End date'), { target: { value: '2026-12-02' } });
  fireEvent.click(period.getByRole('button', { name: 'Apply period' }));
  expect(period.getByRole('alert')).toBeVisible();
  fireEvent.change(period.getByLabelText('End date'), { target: { value: '2026-12-03' } });
  fireEvent.click(period.getByRole('button', { name: 'Apply period' }));
  const location = screen.getByLabelText('Location').textContent!;
  expect(location).toContain('schedule=' + schedule.id);
  const specific = screen.getByRole('link', { name: /^Open Review report/ });
  expect(specific.getAttribute('href')).toContain('run=' + run.id);
  fireEvent.click(specific);
  expect((await screen.findAllByText(recipientId))[0]).toBeVisible();
  expect(screen.getByText('Ineligible')).toBeVisible();
  expect(screen.getByText('Report file unavailable')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Download CSV' })).toBeNull();
  expect(
    within(screen.getByRole('row', { name: new RegExp(recipientId) })).getAllByText(
      'Unavailable',
    )[0],
  ).toBeVisible();
  expect(metric('Delivered')).toBe('Unavailable');
  expect(get).toHaveBeenCalledWith(
    '/v1/ops/reports/runs/{id}',
    expect.objectContaining({ params: expect.objectContaining({ path: { id: run.id } }) }),
  );
  fireEvent.click(screen.getByRole('link', { name: 'Back to history' }));
  await screen.findByRole('link', { name: /^Open Review report/ });
  expect(screen.getByLabelText('Location')).toHaveTextContent(location);
});

it('distinguishes an incomplete second page, an empty database, and an unmatched filter', async () => {
  get
    .mockResolvedValueOnce(page([run], 'second'))
    .mockRejectedValueOnce(Error('History read unavailable'))
    .mockResolvedValueOnce(page([]));
  const first = open();
  expect(await screen.findByText('History read unavailable')).toBeVisible();
  expect(screen.queryByText('Successful')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No report runs recorded.')).toBeVisible();
  expect(metric('Recipient deliveries')).toBe('0');
  expect(metric('Successful')).toBe('0');
  expect(metric('Unresolved runs')).toBe('0');
  first.unmount();
  get.mockResolvedValue(page([run]));
  open('/reports?view=history&status=owner_ineligible');
  expect(await screen.findByText('No matching runs.')).toBeVisible();
  expect(metric('Unresolved runs')).toBe('0');
  fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), {
    target: { value: 'issues' },
  });
  expect(metric('Successful')).toBe('Unavailable');
  expect(metric('Unresolved runs')).toBe('Unavailable');
  expect(screen.queryByText('No report runs recorded.')).toBeNull();
});

it('preserves earlier deliveries when selecting an older run and returning', async () => {
  const runs = Array.from({ length: 11 }, (_, i) => ({
    ...run,
    id: run.id.slice(0, -3) + String(100 + i),
  }));
  get.mockImplementation(async (path: string) =>
    path.endsWith('/{id}') ? { data: { data: { ...runs[10], recipients: [] } } } : page(runs),
  );
  open();
  expect(await screen.findAllByRole('link', { name: /^Open Review report/ })).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: 'Earlier deliveries' }));
  const links = screen.getAllByRole('link', { name: /^Open Review report/ });
  expect(links).toHaveLength(11);
  fireEvent.click(links[10]);
  expect(await screen.findByText(runs[10].id)).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: 'Back to history' }));
  expect(await screen.findAllByRole('link', { name: /^Open Review report/ })).toHaveLength(11);
});

it('hides a selected roster and file when revalidation loses permission, and keeps the same run on retry', async () => {
  const withRoster = {
    data: {
      data: {
        ...run,
        fileAvailable: true,
        recipients: [
          {
            id: recipientId,
            name: 'Review recipient',
            currentEligibility: 'eligible',
            deliveryStatus: 'unavailable',
            attempts: [],
            retryAvailable: false,
          },
        ],
      },
    },
  };
  let finishRetry!: (value: typeof withRoster) => void;
  const pendingRetry = new Promise<typeof withRoster>((resolve) => {
    finishRetry = resolve;
  });
  get
    .mockResolvedValueOnce(withRoster)
    .mockResolvedValueOnce({ error: { error: { message: 'Report run not found.' } } })
    .mockReturnValueOnce(pendingRetry);
  open('/reports?view=history&run=' + run.id);
  expect((await screen.findAllByText('Review recipient'))[0]).toBeVisible();
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText('Report run not found.')).toBeVisible();
  expect(screen.queryByText('Review recipient')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Download CSV' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.queryByText('Review recipient')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Download CSV' })).toBeNull();
  finishRetry(withRoster);
  expect((await screen.findAllByText('Review recipient'))[0]).toBeVisible();
  expect(screen.getByRole('button', { name: 'Download CSV' })).toBeVisible();
});

it('keeps owner schedule metrics independent of the selected history scope and unknown provider outcomes', () => {
  const member = { id: recipientId, name: 'Review recipient' };
  const metrics = render(
    <ReportScheduleMetrics
      schedules={[
        { ...schedule, recipients: [member] },
        { ...sibling, nextRunAt: '2026-12-04T05:35:00Z', recipients: [member] },
      ]}
      runs={[run, skipped]}
    />,
  );
  const value = (label: string) =>
    screen.getByRole('group', { name: label }).querySelector('strong')?.textContent;
  expect(value('Scheduled reports')).toBe('2');
  expect(value('Next delivery')).toBe('05:35');
  expect(value('Recipients')).toBe('1');
  expect(value('Delivery issues')).toBe('≥ 1');
  metrics.rerender(<ReportScheduleMetrics schedules={[]} runs={[]} />);
  expect(value('Scheduled reports')).toBe('0');
  expect(value('Recipients')).toBe('0');
  expect(value('Delivery issues')).toBe('0');
  expect(value('Next delivery')).toBe('None');
  metrics.rerender(<ReportScheduleMetrics schedules={null} runs={null} />);
  for (const key of ['Scheduled reports', 'Next delivery', 'Recipients', 'Delivery issues'])
    expect(value(key)).toBe('—');
});

it('filters the owner queue to observed eligibility blocks and retains its independent search and sort', async () => {
  get.mockImplementation(async (path: string) =>
    path.endsWith('/schedules')
      ? {
          data: {
            data: [
              { ...schedule, name: 'Zulu' },
              { ...sibling, name: 'Alpha' },
            ],
            page: { nextCursor: null },
          },
        }
      : page([run, skipped]),
  );
  render(
    <MemoryRouter initialEntries={['/reports?view=history']}>
      <LocationValue />
      <ReportSchedules />
    </MemoryRouter>,
  );
  const queue = within(screen.getByRole('region', { name: 'Schedule queue' }));
  await queue.findByRole('button', { name: /^Zulu/ });
  const field = queue.getByRole('searchbox', { name: 'Find a schedule' });
  const wrapper = field.closest('label');
  expect(wrapper).toHaveClass('rk-roster-search');
  expect(wrapper?.querySelector('img')).toHaveAttribute(
    'src',
    '/figma/home/light/roster-search.svg',
  );
  field.focus();
  expect(field).toHaveFocus();
  fireEvent.change(queue.getByRole('combobox', { name: 'Schedule order' }), {
    target: { value: 'name' },
  });
  expect(queue.getAllByRole('button', { name: /^(Zulu|Alpha)/ })[0]).toHaveTextContent('Alpha');
  fireEvent.click(queue.getByRole('button', { name: 'Issues' }));
  expect(queue.queryByRole('button', { name: /^Zulu/ })).toBeNull();
  expect(queue.getByRole('button', { name: /^Alpha/ })).toBeVisible();
  fireEvent.change(queue.getByRole('searchbox', { name: 'Find a schedule' }), {
    target: { value: 'none' },
  });
  expect(queue.getByText('No matching schedules.')).toBeVisible();
  expect(screen.getByLabelText('Location')).toHaveTextContent('queue=issues');
  expect(screen.getByLabelText('Location')).toHaveTextContent('sort=name');
  expect(screen.getByLabelText('Location')).toHaveTextContent('q=none');
  expect(
    screen.getByRole('group', { name: 'Scheduled reports' }).querySelector('strong'),
  ).toHaveTextContent('2');
  expect(
    within(screen.getByRole('region', { name: 'Delivery history' })).getAllByRole('link', {
      name: /^Open Review report/,
    }),
  ).toHaveLength(2);
});
