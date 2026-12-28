import { describe, expect, it, vi } from 'vitest';
import type { components } from '../generated/api';
import type { OpsSession } from '../api/session';
import { createRecurringTrips, planRecurringTrips } from './recurring-trips';

const schedule: components['schemas']['Schedule'] = {
  id: 'weekday-service',
  departureId: 'morning',
  patternId: 'outbound',
  patternVersionId: 'published',
  serviceWindow: 'morning',
  localDeparture: '09:30',
  timeZone: 'Africa/Accra',
  weekdays: [1, 2, 3, 4, 5],
  effectiveFrom: '2026-12-22',
  effectiveTo: '2027-01-03',
  createdAt: '2026-12-22T00:00:00Z',
  updatedAt: '2026-12-22T00:00:00Z',
  version: 1,
};

describe('recurring trip creation', () => {
  it('includes each selected weekday and the end date across a year boundary', () => {
    const plan = planRecurringTrips(schedule, '2026-12-28', '2027-01-01', [1, 3, 5], 2);
    expect(plan.map(({ body }) => [body.serviceDate, body.scheduledAt, body.runNumber])).toEqual([
      ['2026-12-28', '2026-12-28T09:30:00.000Z', 2],
      ['2026-12-30', '2026-12-30T09:30:00.000Z', 2],
      ['2027-01-01', '2027-01-01T09:30:00.000Z', 2],
    ]);
  });

  it('rejects dates outside the selected schedule rather than silently shortening the period', () => {
    expect(() => planRecurringTrips(schedule, '2026-12-28', '2027-01-04', [1], 1)).toThrow(
      'within this schedule',
    );
    expect(() => planRecurringTrips(schedule, '2026-12-28', '2027-01-01', [7], 1)).toThrow(
      'operating days',
    );
    expect(() => planRecurringTrips(schedule, '2026-12-26', '2026-12-27', [1], 1)).toThrow(
      'no selected operating days',
    );
    expect(() => planRecurringTrips(schedule, '2026-12-32', '2027-01-01', [1], 1)).toThrow(
      'valid service dates',
    );
  });

  it('enforces the existing 31-day departure-board range before issuing requests', () => {
    expect(() =>
      planRecurringTrips({ ...schedule, effectiveTo: null }, '2026-12-28', '2027-01-28', [1], 1),
    ).toThrow('at most 31 days');
  });

  it('reads every existing-trip page and preserves runs already created for the departure', async () => {
    const plan = planRecurringTrips(schedule, '2026-12-28', '2026-12-29', [1, 2], 1);
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { data: [], page: { nextCursor: 'second' } } })
      .mockResolvedValueOnce({
        data: {
          data: [
            {
              scheduleId: 'previous-period',
              serviceDate: '2026-12-28',
              runNumber: 1,
            },
          ],
          page: { nextCursor: null },
        },
      });
    const post = vi.fn().mockResolvedValue({ data: { data: { id: 'created-run' } } });
    const session = { client: { GET: get, POST: post } } as unknown as OpsSession;
    await createRecurringTrips(
      session,
      schedule,
      [schedule, { ...schedule, id: 'previous-period' }],
      plan,
    );
    expect(get.mock.calls[1][1].params.query.cursor).toBe('second');
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1].body.serviceDate).toBe('2026-12-29');
    expect(plan.every((attempt) => attempt.complete)).toBe(true);
  });

  it('keeps successful dates and reuses the same key when retrying an uncertain response', async () => {
    const plan = planRecurringTrips(schedule, '2026-12-28', '2026-12-30', [1, 2, 3], 1);
    const get = vi.fn().mockResolvedValue({ data: { data: [], page: { nextCursor: null } } });
    const post = vi
      .fn()
      .mockResolvedValueOnce({ data: { data: { id: 'created-run' } } })
      .mockRejectedValueOnce(new Error('Connection interrupted'));
    const session = { client: { GET: get, POST: post } } as unknown as OpsSession;
    await expect(createRecurringTrips(session, schedule, [schedule], plan)).rejects.toThrow(
      '1 of 3 dates are ready',
    );
    expect(plan.map((attempt) => attempt.complete)).toEqual([true, false, false]);
    const failedKey = post.mock.calls[1][1].params.header['Idempotency-Key'];
    post.mockResolvedValue({ data: { data: { id: 'created-run' } } });
    await createRecurringTrips(session, schedule, [schedule], plan);
    expect(post).toHaveBeenCalledTimes(4);
    expect(post.mock.calls[2][1].params.header['Idempotency-Key']).toBe(failedKey);
    expect(post.mock.calls.map((call) => call[1].body.serviceDate)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-29',
      '2026-12-30',
    ]);
  });

  it('creates nothing when existing trips cannot be checked', async () => {
    const plan = planRecurringTrips(schedule, '2026-12-28', '2026-12-28', [1], 1);
    const post = vi.fn();
    const session = {
      client: {
        GET: vi.fn().mockResolvedValue({ error: { error: { message: 'Access denied' } } }),
        POST: post,
      },
    } as unknown as OpsSession;
    await expect(createRecurringTrips(session, schedule, [schedule], plan)).rejects.toThrow(
      'Access denied',
    );
    expect(post).not.toHaveBeenCalled();
  });
  it('reports a cancelled existing run instead of marking that day available', async () => {
    const plan = planRecurringTrips(schedule, '2026-12-28', '2026-12-28', [1], 1);
    const post = vi.fn();
    const session = {
      client: {
        GET: vi.fn().mockResolvedValue({
          data: {
            data: [
              {
                scheduleId: schedule.id,
                serviceDate: '2026-12-28',
                runNumber: 1,
                status: 'cancelled',
              },
            ],
            page: { nextCursor: null },
          },
        }),
        POST: post,
      },
    } as unknown as OpsSession;
    await expect(createRecurringTrips(session, schedule, [schedule], plan)).rejects.toThrow(
      'cancelled',
    );
    expect(plan[0].complete).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it('retains a departure delayed past midnight and ignores other runs and departures', async () => {
    const plan = planRecurringTrips(schedule, '2026-12-28', '2026-12-29', [1, 2], 1);
    const delayed = {
      id: 'late',
      departureId: schedule.departureId,
      scheduleId: 'old',
      serviceDate: '2026-12-29',
      runNumber: 1,
      status: 'scheduled',
      scheduledAt: '2026-12-30T00:10:00Z',
    };
    const rows = [
      delayed,
      { ...delayed, serviceDate: '2026-12-28', runNumber: 2 },
      { ...delayed, serviceDate: '2026-12-28', departureId: 'other' },
    ];
    const get = vi.fn(
      async (
        _path,
        {
          params: {
            query: { fromDate, toDate },
          },
        },
      ) => ({
        data: {
          data: rows.filter(
            (row) =>
              row.scheduledAt.slice(0, 10) >= fromDate && row.scheduledAt.slice(0, 10) <= toDate,
          ),
          page: { nextCursor: null },
        },
      }),
    );
    const post = vi.fn().mockResolvedValue({ data: { data: { id: 'new-run' } } });
    const session = { client: { GET: get, POST: post } } as unknown as OpsSession;
    expect(await createRecurringTrips(session, schedule, [schedule], plan)).toEqual({
      created: 1,
      retained: 1,
    });
    expect(post.mock.calls.map((call) => call[1].body.serviceDate)).toEqual(['2026-12-28']);
  });

  it('finishes all preflight pages before any write for a 31-day period', async () => {
    const everyDay = { ...schedule, weekdays: [1, 2, 3, 4, 5, 6, 7], effectiveTo: null };
    const plan = planRecurringTrips(everyDay, '2027-01-01', '2027-01-31', everyDay.weekdays, 1);
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { data: [], page: { nextCursor: null } } })
      .mockResolvedValueOnce({ data: { data: [], page: { nextCursor: 'more' } } })
      .mockResolvedValueOnce({ error: { error: { message: 'Check failed' } } });
    const post = vi.fn();
    const session = { client: { GET: get, POST: post } } as unknown as OpsSession;
    await expect(createRecurringTrips(session, everyDay, [everyDay], plan)).rejects.toThrow(
      'Check failed',
    );
    expect(get.mock.calls.map(([, options]) => options.params.query)).toEqual([
      { fromDate: '2026-12-31', toDate: '2027-01-30', limit: 200 },
      { fromDate: '2027-01-31', toDate: '2027-02-01', limit: 200 },
      { fromDate: '2027-01-31', toDate: '2027-02-01', limit: 200, cursor: 'more' },
    ]);
    expect(post).not.toHaveBeenCalled();
  });

  it.each([null, {}, { id: '  ' }])(
    'does not count an unconfirmed trip response %j',
    async (data) => {
      const plan = planRecurringTrips(schedule, '2026-12-28', '2026-12-28', [1], 1);
      const get = vi.fn().mockResolvedValue({ data: { data: [], page: { nextCursor: null } } });
      const post = vi.fn().mockResolvedValue({ data: { data } });
      const session = { client: { GET: get, POST: post } } as unknown as OpsSession;
      await expect(createRecurringTrips(session, schedule, [schedule], plan)).rejects.toThrow(
        '0 of 1 dates are ready',
      );
      expect(plan[0].complete).toBe(false);
      post.mockResolvedValue({ data: { data: { id: 'confirmed' } } });
      expect(await createRecurringTrips(session, schedule, [schedule], plan)).toEqual({
        created: 1,
        retained: 0,
      });
      expect(post.mock.calls[1][1].params.header['Idempotency-Key']).toBe(plan[0].key);
    },
  );
});
