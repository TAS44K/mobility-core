import type { components } from '../generated/api';
import { accraLocalToIso } from '../api/accra-time';
import { collectPages } from '../api/read-pages';
import { opsHeaders, type OpsSession } from '../api/session';

type Schedule = components['schemas']['Schedule'];
export type TripCreation = {
  key: string;
  body: components['schemas']['TripInput'];
  complete: boolean;
};

export function planRecurringTrips(
  schedule: Schedule,
  start: string,
  end: string,
  weekdays: number[],
  runNumber: number,
): TripCreation[] {
  const day = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Choose valid service dates.');
    const ms = Date.parse(`${value}T00:00:00Z`);
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value)
      throw new Error('Choose valid service dates.');
    return ms;
  };
  const first = day(start);
  const last = day(end);
  if (last < first) throw new Error('The end date must be on or after the start date.');
  if (last - first >= 31 * 86400000)
    throw new Error('Choose a period of at most 31 days, matching the departure board.');
  if (start < schedule.effectiveFrom || (schedule.effectiveTo && end > schedule.effectiveTo))
    throw new Error('Choose dates within this schedule’s service period.');
  if (!weekdays.length || weekdays.some((value) => !schedule.weekdays.includes(value)))
    throw new Error('Choose operating days from the selected schedule.');
  if (!Number.isInteger(runNumber) || runNumber < 1 || runNumber > 100)
    throw new Error('Enter a bus run number from 1 to 100.');
  const result: TripCreation[] = [];
  for (let ms = first; ms <= last; ms += 86400000) {
    if (!weekdays.includes(new Date(ms).getUTCDay() || 7)) continue;
    const serviceDate = new Date(ms).toISOString().slice(0, 10);
    result.push({
      key: crypto.randomUUID(),
      body: {
        scheduleId: schedule.id,
        serviceDate,
        scheduledAt: accraLocalToIso(`${serviceDate}T${schedule.localDeparture.slice(0, 5)}`),
        runNumber,
      },
      complete: false,
    });
  }
  if (!result.length) throw new Error('There are no selected operating days in this period.');
  return result;
}

export async function createRecurringTrips(
  session: OpsSession,
  schedule: Schedule,
  schedules: Schedule[],
  attempts: TripCreation[],
) {
  const existing = await collectPages(async (cursor) => {
    const response = await session.client.GET('/v1/ops/trips', {
      params: {
        header: opsHeaders,
        query: {
          fromDate: attempts[0].body.serviceDate,
          toDate: attempts.at(-1)!.body.serviceDate,
          limit: 200,
          ...(cursor ? { cursor } : {}),
        },
      },
    });
    if (response.error) throw new Error(response.error.error.message);
    if (!response.data) throw new Error('Could not check existing trips. Try again.');
    return response.data;
  });
  const sameDeparture = new Set(
    schedules.filter((s) => s.departureId === schedule.departureId).map((s) => s.id),
  );
  for (const attempt of attempts) {
    const existingTrip = existing.find(
      (trip) =>
        sameDeparture.has(trip.scheduleId) &&
        trip.serviceDate === attempt.body.serviceDate &&
        (trip.runNumber ?? 1) === attempt.body.runNumber,
    );
    if (existingTrip?.status === 'cancelled')
      throw new Error(
        `${attempt.body.serviceDate}: this bus run was cancelled. Reopen creation with another run number.`,
      );
    if (existingTrip) attempt.complete = true;
  }
  for (const attempt of attempts.filter((entry) => !entry.complete)) {
    try {
      const response = await session.client.POST('/v1/ops/trips', {
        signal: AbortSignal.timeout(30_000),
        params: { header: { ...opsHeaders, 'Idempotency-Key': attempt.key } },
        body: attempt.body,
      });
      if (response.error) throw new Error(response.error.error.message);
      if (!response.data) throw new Error('The trip was not confirmed.');
      attempt.complete = true;
    } catch (error) {
      const completed = attempts.filter((entry) => entry.complete).length;
      throw new Error(
        `${completed} of ${attempts.length} dates are ready. ${attempt.body.serviceDate}: ${error instanceof Error ? error.message : 'Could not confirm this trip.'} Retry to continue with the remaining dates.`,
      );
    }
  }
}
