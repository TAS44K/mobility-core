import { FluentProvider } from '@fluentui/react-components';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { components } from '../generated/api';
import { trotxiLight } from '../theme';
import { Network } from './Network';
import {
  hasPairedService,
  operatingIssue,
  scheduleWarning,
  WeeklyTimetable,
} from './SchedulePlanning';

const { session, get, post } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  return { session: { client: { GET: get, POST: post } }, get, post };
});
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ session, account: { role: 'admin', isSuperadmin: false } }),
}));
vi.mock('../components/LiveMap', () => ({ LiveMap: () => null }));
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const timestamps = {
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  version: 1,
};
const pattern: components['schemas']['Pattern'] = {
  ...timestamps,
  routeId: 'a',
  id: 'in',
  direction: 'return',
  publishedVersionId: 'v1',
};
const base: components['schemas']['Schedule'] = {
  ...timestamps,
  id: 'first',
  departureId: 'bus',
  patternId: 'in',
  patternVersionId: 'v1',
  serviceWindow: 'evening',
  localDeparture: '18:20',
  plannedDurationMinutes: 52,
  weekdays: [1, 7],
  effectiveFrom: '2026-12-28',
  effectiveTo: '2027-01-03',
  timeZone: 'Africa/Accra',
};

describe('Accra weekly timetable', () => {
  it('requires a shared service date on opposite published directions of one route', () => {
    const outgoing = {
      ...pattern,
      id: 'out',
      publishedVersionId: 'v2',
      direction: 'outbound' as const,
    };
    const patterns = new Map([
      [pattern.id, pattern],
      [outgoing.id, outgoing],
    ]);
    const morning = {
      ...base,
      patternId: 'out',
      patternVersionId: 'v2',
      serviceWindow: 'morning' as const,
      weekdays: [7],
    };
    const paired = (back: typeof base) => hasPairedService([morning, back], patterns, '2026-12-29');
    expect(paired(base)).toBe(true);
    expect(paired({ ...base, weekdays: [1] })).toBe(false);
    expect(paired({ ...base, effectiveTo: '2027-01-02' })).toBe(false);
    expect(paired({ ...base, patternVersionId: 'old' })).toBe(false);
    expect(
      hasPairedService(
        [
          { ...morning, serviceWindow: 'evening' },
          { ...base, serviceWindow: 'morning' },
        ],
        patterns,
        '2027-01-03',
      ),
    ).toBe(true);
    patterns.set(pattern.id, { ...pattern, routeId: 'another' });
    expect(paired(base)).toBe(false);
  });

  it('includes both endpoints, sorts departures and excludes unpublished versions and other routes', () => {
    render(
      <FluentProvider theme={trotxiLight}>
        <WeeklyTimetable
          today="2027-01-03"
          patterns={[
            pattern,
            { ...pattern, id: 'out', publishedVersionId: 'v2', direction: 'outbound' },
          ]}
          schedules={[
            base,
            {
              ...base,
              id: 'am',
              patternId: 'out',
              patternVersionId: 'v2',
              localDeparture: '06:30',
              weekdays: [1],
              effectiveTo: null,
            },
            { ...base, id: 'old', patternVersionId: 'v0', localDeparture: '10:00' },
            { ...base, id: 'other', patternId: 'different', localDeparture: '12:30' },
          ]}
        />
      </FluentProvider>,
    );
    const week = within(screen.getByRole('region', { name: 'Weekly timetable' }));
    const days = week.getAllByRole('listitem');
    expect(days).toHaveLength(7);
    expect(days[0]).toHaveTextContent(/06:30 Outbound.*18:20 Return/);
    expect(days[6]).toHaveTextContent('18:20 Return');
    expect(days[6]).toHaveAttribute('aria-current', 'date');
    expect(week.getAllByText('No service')).toHaveLength(5);
    expect(week.queryByText(/10:00|12:30/)).toBeNull();
    fireEvent.click(week.getByRole('button', { name: 'Next week' }));
    expect(week.queryByText(/18:20/)).toBeNull();
    expect(week.getByText('06:30 Outbound')).toBeVisible();
    fireEvent.change(week.getByLabelText('Jump to date'), { target: { value: '2026-12-25' } });
    expect(week.getAllByText('No service')).toHaveLength(7);
    fireEvent.click(week.getByRole('button', { name: 'This week' }));
    expect(week.getAllByText('18:20 Return')).toHaveLength(2);
  });

  it('flags actual shared operating dates and mismatched windows without rejecting a second bus', () => {
    const other = {
      ...base,
      id: 'second',
      departureId: 'other',
      effectiveFrom: '2027-01-03',
      effectiveTo: null,
    };
    expect(scheduleWarning(base, [base, other])).toContain('on 2027-01-03');
    for (const change of [
      { weekdays: [1] },
      { patternVersionId: 'v2' },
      { localDeparture: '18:21' },
      { effectiveFrom: '2027-01-04' },
    ]) {
      expect(scheduleWarning(base, [base, { ...other, ...change }])).toBe('');
    }
    expect(scheduleWarning({ ...base, localDeparture: '06:30' }, [])).toContain('evening window');
    expect(scheduleWarning({ ...base, serviceWindow: 'morning' }, [])).toContain('morning window');
    expect(operatingIssue('2027-01-02', '2027-01-02', base.weekdays)).toContain('operating day');
    expect(operatingIssue('2027-01-02', null, [])).toContain('operating day');
    expect(operatingIssue('2027-01-03', '2027-01-03', base.weekdays)).toBe('');
  });
});

function openDepartures({ publish = true, archived = false } = {}) {
  const currentPattern = { ...pattern };
  const data: Record<string, unknown> = {
    '/v1/ops/audit/access-options': {
      routePermissions: publish ? [{ scope: 'publish_routes', currentAccess: 'granted' }] : [],
    },
    '/v1/ops/routes': [
      { id: 'a', name: 'Madina', archived },
      { id: 'b', name: 'Tema', archived: false },
    ],
    '/v1/ops/route-patterns': [
      currentPattern,
      { ...pattern, routeId: 'b', id: 'b-in', publishedVersionId: 'b-v1' },
    ],
    '/v1/ops/service-schedules': [base],
  };
  get.mockImplementation(async (path: string) => ({
    data: { data: data[path] ?? [], page: { nextCursor: null } },
  }));
  post.mockReset().mockImplementation(async (_, { body }) => ({
    response: { status: 201 },
    data: { data: { ...body, id: 'separate', departureId: 'another' } },
  }));
  render(
    <FluentProvider theme={trotxiLight} data-theme="light">
      <MemoryRouter initialEntries={['/network?route=a&step=schedules']}>
        <Network />
      </MemoryRouter>
    </FluentProvider>,
  );
  return currentPattern;
}

describe('New departures', () => {
  it('never resends an unconfirmed request on an obsolete direction after a refresh', async () => {
    const currentPattern = openDepartures();
    post.mockRejectedValueOnce(new Error('Lost reply'));
    fireEvent.click(await screen.findByRole('button', { name: 'Copy schedule' }));
    fireEvent.change(screen.getByLabelText('Effective from (service date)'), {
      target: { value: '2027-01-03' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await screen.findByText('Lost reply');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    currentPattern.publishedVersionId = 'v2';
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    const checked = await screen.findByRole('button', { name: /checked the departures/ });
    expect(screen.getByRole('button', { name: 'New schedule' })).toBeDisabled();
    fireEvent.click(checked);
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }));
    expect(screen.getByLabelText('Published pattern version')).toHaveValue('');
    expect(post).toHaveBeenCalledOnce();
  });

  it('copies only operating details into a separate departure and requires fresh dates', async () => {
    openDepartures({ publish: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Copy schedule' }));
    expect(screen.getByText(/Route publishing access is required/)).toBeInTheDocument();
    expect(screen.queryByText('Add next period')).toBeNull();
    const form = within(screen.getByRole('dialog'));
    expect(form.getByLabelText('Effective from (service date)')).toHaveValue('');
    expect(form.getByLabelText('Effective to (optional)')).toHaveValue('');
    expect(form.getByRole('button', { name: 'Create' })).toBeDisabled();
    fireEvent.change(form.getByLabelText('Effective from (service date)'), {
      target: { value: '2027-01-03' },
    });
    expect(form.getByText(/Another departure/)).toBeVisible();
    expect(form.getByRole('button', { name: 'Create' })).toBeEnabled();
    fireEvent.click(form.getByRole('button', { name: 'Create' }));
    await screen.findByText(/New departure saved/);
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0][1].body).toEqual({
      departure: { kind: 'new' },
      patternVersionId: 'v1',
      serviceWindow: 'evening',
      localDeparture: '18:20',
      plannedDurationMinutes: 52,
      weekdays: [1, 7],
      timeZone: 'Africa/Accra',
      effectiveFrom: '2027-01-03',
      effectiveTo: null,
    });
  });
  it('keeps a copied departure separate from a new schedule on a different route during a retry', async () => {
    openDepartures();
    post.mockRejectedValueOnce(new Error('Lost reply'));
    fireEvent.click(await screen.findByRole('button', { name: 'Copy schedule' }));
    fireEvent.change(screen.getByLabelText('Effective from (service date)'), {
      target: { value: '2027-01-03' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await screen.findByText('Lost reply');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Copy schedule' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Working route'), { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }));
    expect(screen.getByLabelText('Departure')).toHaveValue('06:30');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.change(screen.getByLabelText('Working route'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }));
    expect(screen.getByLabelText('Departure')).toHaveValue('18:20');
    fireEvent.click(screen.getByRole('button', { name: 'Retry schedule' }));
    await screen.findByText(/New departure saved/);
    expect(post).toHaveBeenCalledTimes(2);
    const [first, second] = post.mock.calls;
    expect(second[1].params).toEqual(first[1].params);
    expect(second[1].body).toEqual(first[1].body);
  });
  it('resets cancelled edits and copied values before scheduling another route', async () => {
    openDepartures();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy schedule' }));
    fireEvent.change(screen.getByLabelText('Departure'), { target: { value: '07:05' } });
    expect(screen.getByText(/Check the evening window/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.change(screen.getByLabelText('Working route'), { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }));
    expect(screen.getByLabelText('Published pattern version')).toHaveValue('');
    expect(screen.getByLabelText('Service window')).toHaveValue('morning');
    expect(screen.getByLabelText('Departure')).toHaveValue('06:30');
    expect(screen.getByLabelText('Tue')).toBeChecked();
    expect(screen.getByLabelText('Sun')).not.toBeChecked();
    expect(screen.getByLabelText(/Planned time/)).toHaveValue(null);
    expect(screen.queryByText(/Creating a separate departure/)).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });
  it('explains archived routes without offering edits', async () => {
    openDepartures({ archived: true });
    expect(await screen.findByText(/Archived routes cannot be scheduled/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'New schedule' })).toBeDisabled();
    expect(screen.queryByText('Copy schedule')).toBeNull();
    expect(screen.queryByText('Add next period')).toBeNull();
  });
});
