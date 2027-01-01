import { opsHeaders, type OpsSession } from '../api/session';
import type { components } from '../generated/api';

export type StandbyApplication = components['schemas']['StandbyApplication'];
export function isExpiredOffer({ state, offer }: StandbyApplication) {
  return (
    state === 'offered' &&
    offer?.state === 'offered' &&
    offer.purchaseId === null &&
    Date.parse(offer.expiresAt) <= Date.now()
  );
}

export function offerPreparationIssue(application: StandbyApplication) {
  if (application.state !== 'submitted' && !isExpiredOffer(application)) return '';
  if (application.state === 'submitted' && application.offer)
    return 'This request already has an offer on record. Ask the rider to withdraw the request and apply again.';
  if (!['weekly', 'biweekly', 'monthly'].includes(application.selection.plan))
    return 'This plan is no longer available. Ask the rider to withdraw the request and choose a current plan.';
  if (!application.travelDays.length)
    return 'Ask the rider to submit a new request with travel days.';
  return '';
}

export function canPrepareOffer(application: StandbyApplication) {
  return (
    (application.state === 'submitted' || isExpiredOffer(application)) &&
    !offerPreparationIssue(application)
  );
}

// A null input opts into the live fare total. An empty string is an intentional
// blank. After a send, always show the amount actually submitted, even on retry.
export function packagePrice(
  input: string | null,
  estimates: ReturnType<typeof estimateOffers>,
  sent?: components['schemas']['StandbyOfferInput'],
): string {
  if (sent) return (sent.price.amountMinor / 100).toFixed(2);
  if (input !== null) return input;
  if (estimates.length !== 2) return '';
  let total = 0;
  for (const leg of estimates) {
    if (!leg.fare || !leg.scheduleCoversPeriod || !leg.rides) return '';
    total += leg.fare.amount.amountMinor * leg.rides;
  }
  return (total / 100).toFixed(2);
}

export const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const futureDate = (days: number) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

/** Offers sent after this hour (Accra) start one travel day later. */
const LATE_OFFER_HOUR = 18;

/**
 * The first day a new offer should cover: the rider's next travel day after
 * today. Coverage starts at midnight and must be in the future, so today is
 * never possible; tomorrow is, if the rider travels then. After 18:00 the
 * suggestion moves one travel day on, so a rider who sees the offer that
 * evening still has a working day to pay before coverage begins.
 *
 * Accra keeps UTC all year, so UTC dates are Accra dates. Days are ISO
 * weekdays, 1 Monday to 7 Sunday, as in the rider's request.
 */
export function nextTravelDay(travelDays: readonly number[], now = new Date()): string {
  const days = travelDays.length ? travelDays : [1, 2, 3, 4, 5, 6, 7];
  let skip = now.getUTCHours() >= LATE_OFFER_HOUR ? 1 : 0;
  const tomorrow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  for (let i = 0; i < 21; i++) {
    const day = new Date(tomorrow + i * 86400000);
    if (!days.includes(day.getUTCDay() || 7)) continue;
    if (skip-- > 0) continue;
    return day.toISOString().slice(0, 10);
  }
  return new Date(tomorrow).toISOString().slice(0, 10);
}

export const planLabel = (plan: string) =>
  ({
    weekly: 'Weekly',
    biweekly: 'Biweekly',
    monthly: 'Monthly',
    annual: 'Annual (previous plan)',
  })[plan] ?? plan;

/** Suggested exclusive end. Ops still reviews exact dates and price before sending. */
export function suggestedCoverageEnd(start: string, plan: string): string {
  const date = new Date(`${start}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return '';
  if (plan === 'weekly' || plan === 'biweekly') {
    date.setUTCDate(date.getUTCDate() + (plan === 'weekly' ? 7 : 14));
  } else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + 1);
    const last = new Date(date);
    last.setUTCMonth(last.getUTCMonth() + 1);
    last.setUTCDate(0);
    date.setUTCDate(Math.min(day, last.getUTCDate()));
  }
  return date.toISOString().slice(0, 10);
}

export function offerExpiry(start: string, durationDays: number, now = new Date()): string | null {
  const today = now.toISOString().slice(0, 10);
  const coverageStart = Date.parse(`${start}T00:00:00Z`);
  if (!Number.isFinite(coverageStart) || start < today) return null;
  // The API shortens today's deadline to the first included departure.
  const deadline = coverageStart + (start === today ? 86400000 : 0);
  const expiresAt = Math.min(now.getTime() + durationDays * 86400000, deadline);
  return expiresAt - now.getTime() >= 60000 ? new Date(expiresAt).toISOString() : null;
}

export function pesewas(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value))
    throw new Error('Enter amounts in GHS, with at most two decimal places.');
  const amount = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(amount) || amount > 2147483647)
    throw new Error('Amount is out of range.');
  return { amountMinor: amount, currency: 'GHS' as const };
}

// The per-ride ceiling is known even when a date gap prevents counting
// rides. Show both problems at once instead of waiting for a second attempt.
function checkCredits(
  estimates: ReturnType<typeof estimateOffers>,
  outbound: string,
  inbound: string,
) {
  const credits = [
    { direction: 'outbound' as const, creditPerUnusedRide: pesewas(outbound) },
    { direction: 'return' as const, creditPerUnusedRide: pesewas(inbound) },
  ];
  const issues: string[] = [];
  for (const { direction, creditPerUnusedRide } of credits) {
    const fare = estimates.find((e) => e.direction === direction)?.fare?.amount.amountMinor;
    if (fare !== undefined && creditPerUnusedRide.amountMinor > fare)
      issues.push(
        'The maximum credit per unused ' +
          direction +
          ' ride is GHS ' +
          (fare / 100).toFixed(2) +
          '.',
      );
  }
  if (issues.length) throw new Error(issues.join(' '));
  return credits;
}

// Match the server's per-journey and whole-package ceilings before a write.
// Keep all comparisons in pesewas, including when the travel dates change.
export function offerAmounts(
  estimates: ReturnType<typeof estimateOffers>,
  amount: string,
  outbound: string,
  inbound: string,
) {
  const price = pesewas(amount);
  if (price.amountMinor < 100) throw new Error('Enter a package price of at least GHS 1.');
  const credits = checkCredits(estimates, outbound, inbound);
  let total = 0;
  for (const { direction, creditPerUnusedRide } of credits) {
    const leg = estimates.find((e) => e.direction === direction);
    if (!leg?.fare || !leg.rides) throw new Error('Check the ' + direction + ' service and fare.');
    total += creditPerUnusedRide.amountMinor * leg.rides;
  }
  if (total > price.amountMinor)
    throw new Error(
      'Total possible credit of GHS ' +
        (total / 100).toFixed(2) +
        ' exceeds the package price. Reduce the credits or review the price.',
    );
  return { price, credits };
}

export function amountIssue(
  estimates: ReturnType<typeof estimateOffers>,
  price: string,
  outbound: string,
  inbound: string,
) {
  if (!outbound || !inbound) return '';
  try {
    if (price && packagePrice(null, estimates)) offerAmounts(estimates, price, outbound, inbound);
    else checkCredits(estimates, outbound, inbound);
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : 'Check the price and credit values.';
  }
}

/** Walk pricing pages completely. Never calculate an offer from a partial fare list. */
export async function pricingPages<T>(
  fetchPage: (cursor?: string) => Promise<{ data: T[]; page: { nextCursor: string | null } }>,
) {
  const rows: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    rows.push(...page.data);
    cursor = page.page.nextCursor ?? undefined;
    if (cursor && (seen.has(cursor) || seen.size >= 100))
      throw new Error('Could not load complete pricing. Refresh before sending offers.');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return rows;
}

export function estimateOffers(
  application: StandbyApplication,
  pricing: {
    fares: components['schemas']['Fare'][];
    schedules: components['schemas']['Schedule'][];
  },
  coverageStart: string,
  coverageEnd: string,
) {
  const start = Date.parse(`${coverageStart}T00:00:00Z`);
  const end = Date.parse(`${coverageEnd}T00:00:00Z`);
  const priceAt = coverageStart === futureDate(0) ? Date.now() : start;
  return application.selection.legs.map((leg) => {
    const schedule = pricing.schedules.find((s) => s.id === leg.scheduleId);
    // Schedule dates are inclusive; offer coverageEnd is exclusive. Match
    // buildOfferTerms: partial service coverage cannot be offered at all.
    const scheduleCoversPeriod =
      !!schedule &&
      Number.isFinite(start) &&
      end > start &&
      end - start <= 366 * 86400000 &&
      new Date(`${schedule.effectiveFrom}T00:00:00Z`).getTime() <= start &&
      (schedule.effectiveTo === null ||
        new Date(`${schedule.effectiveTo}T00:00:00Z`).getTime() >= end - 86400000);
    const fare = pricing.fares.find(
      (f) =>
        (!f.journey || f.journey.direction === leg.direction) &&
        f.patternVersionId === leg.patternVersionId &&
        f.pickupOccurrenceId === leg.pickupOccurrenceId &&
        f.dropoffOccurrenceId === leg.dropoffOccurrenceId &&
        Date.parse(f.effectiveFrom) <= priceAt &&
        (!f.effectiveTo || Date.parse(f.effectiveTo) > priceAt),
    );
    let rides = 0;
    if (scheduleCoversPeriod)
      for (let ms = start; ms < end; ms += 86400000) {
        const day = new Date(ms).getUTCDay() || 7;
        if (application.travelDays.includes(day) && schedule?.weekdays.includes(day)) rides++;
      }
    return { direction: leg.direction, fare, rides, schedule, scheduleCoversPeriod };
  });
}

// The API request ID lets support locate a refusal without asking staff
// to copy rider details or the submitted terms into a support message.
export function offerFailure(error: components['schemas']['ErrorResponse']['error']) {
  const detail = [error.code, error.requestId].filter(Boolean).join(' · ');
  return [error.message || 'The offer could not be confirmed.', detail && 'Reference ' + detail]
    .filter(Boolean)
    .join(' ');
}

// A stalled send must release the dialog. The caller retains the attempt so a
// retry can ask for the original receipt even if the server already sent it.
export async function sendStandbyOffer(
  session: OpsSession,
  application: StandbyApplication,
  attempt: { key: string; body: components['schemas']['StandbyOfferInput'] },
  match?: StandbyApplication['selection'],
) {
  const applicationId = application.id;
  const signal = AbortSignal.timeout(30_000);
  try {
    const result = match
      ? await session.client.POST('/v1/ops/route-interests/{id}/offers', {
          signal,
          params: {
            path: { id: applicationId },
            header: { ...opsHeaders, 'Idempotency-Key': attempt.key },
          },
          body: { routeId: match.routeId, legs: match.legs, offer: attempt.body },
        })
      : await session.client.POST('/v1/ops/standby/{id}/offers', {
          signal,
          params: {
            path: { id: applicationId },
            header: { ...opsHeaders, 'Idempotency-Key': attempt.key },
          },
          body: attempt.body,
        });
    // openapi-fetch can return a falsy error for an empty HTTP error body.
    // Only a matching creation receipt (including a replay) confirms this send.
    if (result.error?.error) return result;
    const receipt = result.data?.data;
    // A replacement lives on a new application keyed by the expired offer.
    // A stale receipt for the original application cannot confirm the new price.
    const replacedId = application.offer?.id;
    if (
      result.response?.status !== 201 ||
      receipt?.id !== (replacedId ?? applicationId) ||
      (replacedId &&
        (receipt.riderId !== application.riderId ||
          receipt.selection?.routeId !== application.selection.routeId ||
          receipt.offer?.id === replacedId)) ||
      receipt.state !== 'offered' ||
      !receipt.offer?.id ||
      receipt.offer.state !== 'offered'
    )
      throw new Error('No matching offer receipt. Retry with the saved terms.');
    return result;
  } catch (error) {
    if (signal.aborted)
      throw new Error('No confirmation after 30 seconds. Retry with the saved terms.');
    throw error;
  }
}
