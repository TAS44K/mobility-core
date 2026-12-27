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
  estimates,
  start,
  end,
}: {
  estimates: Estimates;
  start: string;
  end: string;
}) {
  if (!estimates.length) return null;
  const issues = coverageIssues(estimates, start, end);
  if (!issues.length) return null;
  return (
    <div className="rk-coverage-notice" role="status">
      <strong>Check offer dates</strong>
      {issues.map((issue) => (
        <p key={issue}>{issue}</p>
      ))}
      <p>Adjust the dates or check both directions in Routes &amp; schedules before sending.</p>
    </div>
  );
}
