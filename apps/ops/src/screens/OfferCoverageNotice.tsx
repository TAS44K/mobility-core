import { Link } from 'react-router-dom';
import type { estimateOffers } from './standby-offers';

type Estimates = ReturnType<typeof estimateOffers>;
const day = 86_400_000;
const date = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function range(first: number, last: number) {
  return first === last ? date.format(first) : date.format(first) + ' to ' + date.format(last);
}

function sharedDates(estimates: Estimates, travelDays: number[]) {
  const schedules = estimates.map((e) => e.schedule).filter((s) => !!s);
  if (schedules.length !== 2) return 'Check the original departures for this request.';
  const first = Math.max(
    Date.parse(new Date().toISOString().slice(0, 10)),
    ...schedules.map((s) => Date.parse(s.effectiveFrom)),
  );
  const last = Math.min(
    ...schedules.map((s) => (s.effectiveTo ? Date.parse(s.effectiveTo) : Infinity)),
  );
  if (!Number.isFinite(first) || Number.isNaN(last)) return 'Check both departure periods.';
  if (first > last) return 'These departures have no shared dates left.';
  for (const schedule of schedules) {
    let runs = false;
    for (let ms = first; ms <= Math.min(last, first + 6 * day); ms += day) {
      const weekday = new Date(ms).getUTCDay() || 7;
      if (travelDays.includes(weekday) && schedule.weekdays.includes(weekday)) runs = true;
    }
    if (!runs)
      return 'The remaining schedule dates do not cover a requested travel day in each direction.';
  }
  return (
    'Both schedules cover dates from ' +
    date.format(first) +
    '. ' +
    (Number.isFinite(last)
      ? 'The latest coverage end you can enter is ' + date.format(last + day) + ' (exclusive).'
      : 'Neither schedule has an end date.')
  );
}

// The offer excludes its end date. Published service includes both boundary dates.
function coverageIssues(estimates: Estimates, start: string, end: string) {
  const first = Date.parse(start);
  const last = Date.parse(end) - day;
  if (!Number.isFinite(first) || !Number.isFinite(last)) return ['Enter both coverage dates.'];
  if (last < first) return ['Choose an end date after the start date.'];
  if (last - first >= 366 * day) return ['Choose a period of 366 days or less.'];

  const issues: string[] = [];
  for (const direction of ['outbound', 'return'] as const) {
    const leg = estimates.find((e) => e.direction === direction);
    const name = direction === 'outbound' ? 'Outbound' : 'Return';
    if (!leg?.schedule) {
      issues.push(`${name} schedule unavailable for ${range(first, last)}.`);
    } else if (!leg.scheduleCoversPeriod) {
      const from = Date.parse(leg.schedule.effectiveFrom);
      const to = leg.schedule.effectiveTo ? Date.parse(leg.schedule.effectiveTo) : Infinity;
      const gaps = [];
      if (from > first) gaps.push(range(first, Math.min(last, from - day)));
      if (to < last) gaps.push(range(Math.max(first, to + day), last));
      issues.push(
        gaps.length
          ? `${name} service is missing for ${gaps.join(' and ')}.`
          : `Check the ${direction} schedule for ${range(first, last)}.`,
      );
    } else if (!leg.rides) {
      issues.push(
        `${name} service has no trips on the requested travel days (${range(first, last)}).`,
      );
    }
  }
  return issues;
}

export function OfferCoverageNotice({
  navigation,
  estimates,
  travelDays,
  routeId,
  start,
  end,
}: {
  navigation: 'direct' | 'confirm' | 'preserve-batch';
  estimates: Estimates;
  travelDays: number[];
  routeId: string;
  start: string;
  end: string;
}) {
  if (!estimates.length) return null;
  const issues = coverageIssues(estimates, start, end);
  if (!issues.length) return null;
  const schedules = '/network?route=' + encodeURIComponent(routeId) + '&step=schedules';
  return (
    <div className="rk-coverage-notice" role="status">
      <strong>Check offer dates</strong>
      {issues.map((issue) => (
        <p key={issue}>{issue}</p>
      ))}
      <p>{sharedDates(estimates, travelDays)}</p>
      <p>A new service period requires a new rider request.</p>
      {navigation === 'preserve-batch' ? (
        <>
          <p>Keep this tab open for your offer results. The new tab requires sign-in.</p>
          <a href={schedules} target="_blank" rel="noopener noreferrer">
            Check both departures in a new tab
          </a>
        </>
      ) : (
        <Link
          to={schedules}
          onClick={(event) => {
            if (
              navigation === 'confirm' &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey &&
              !window.confirm(
                'Leave this offer review and discard unsaved changes to check both departures?',
              )
            )
              event.preventDefault();
          }}
        >
          Check both departures
        </Link>
      )}
    </div>
  );
}
