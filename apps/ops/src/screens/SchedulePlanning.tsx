import { Button } from '@fluentui/react-components';
import { ChevronLeftRegular, ChevronRightRegular } from '@fluentui/react-icons';
import { useState } from 'react';
import type { components } from '../generated/api';

type Schedule = components['schemas']['Schedule'];
type Pattern = components['schemas']['Pattern'];
type Plan = Pick<
  Schedule,
  | 'patternVersionId'
  | 'localDeparture'
  | 'serviceWindow'
  | 'weekdays'
  | 'effectiveFrom'
  | 'effectiveTo'
>;
const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const weekday = (ms: number) => new Date(ms).getUTCDay() || 7;

// Accra is on GMT year-round. Both ends of the service period are inclusive.
// Any shared weekday must occur within seven days, even for open-ended periods.
function firstDay(from: string, to: string | null, days: number[]) {
  if (!from || !days.length) return;
  const start = Date.parse(from);
  const end = to ? Date.parse(to) : Infinity;
  for (let ms = start; ms <= end && ms < start + 7 * day; ms += day) {
    if (days.includes(weekday(ms))) return iso(ms);
  }
}

export function operatingIssue(from: string, to: string | null, days: number[]) {
  if (!days.length) return 'Choose at least one operating day.';
  if (!from) return 'Choose the first service date.';
  if (to && to < from) return 'The last service date cannot precede the first.';
  return firstDay(from, to, days) ? '' : 'Include at least one operating day for this departure.';
}

// For service periods already in effect, the next seven days include every
// possible shared weekday. Check both directions on the same actual date.
export function hasPairedService(
  schedules: Schedule[],
  patterns: ReadonlyMap<string, Pattern>,
  today: string,
) {
  const seen = new Set<string>();
  const start = Date.parse(today);
  for (const s of schedules) {
    const pattern = patterns.get(s.patternId);
    if (
      !pattern?.publishedVersionId ||
      pattern.publishedVersionId !== s.patternVersionId ||
      s.effectiveFrom > today
    )
      continue;
    const opposite = pattern.direction === 'outbound' ? 'return' : 'outbound';
    const otherWindow = s.serviceWindow === 'morning' ? 'evening' : 'morning';
    const end = s.effectiveTo ? Date.parse(s.effectiveTo) : Infinity;
    for (let ms = start; ms <= end && ms < start + 7 * day; ms += day) {
      if (!s.weekdays.includes(weekday(ms))) continue;
      const key = pattern.routeId + '/' + ms + '/';
      if (seen.has(key + opposite + '/' + otherWindow)) return true;
      seen.add(key + pattern.direction + '/' + s.serviceWindow);
    }
  }
  return false;
}

// A second bus can intentionally leave at the same time. Flag the actual
// shared date for review without overriding or rejecting the operator's choice.
export function scheduleWarning(plan: Plan, schedules: Schedule[]) {
  const { serviceWindow, localDeparture, effectiveFrom, effectiveTo, patternVersionId } = plan;
  if (!localDeparture) return '';
  const notes: string[] = [];
  const beforeNoon = localDeparture < '12:00';
  if ((serviceWindow === 'morning') !== beforeNoon)
    notes.push(`Check the ${serviceWindow} window for ${localDeparture} Accra time.`);
  if (effectiveFrom && patternVersionId) {
    for (const row of schedules) {
      if (
        row === plan ||
        row.patternVersionId !== patternVersionId ||
        row.localDeparture !== localDeparture
      )
        continue;
      const date = firstDay(
        row.effectiveFrom > effectiveFrom ? row.effectiveFrom : effectiveFrom,
        row.effectiveTo && (!effectiveTo || row.effectiveTo < effectiveTo)
          ? row.effectiveTo
          : effectiveTo,
        row.weekdays.filter((d) => plan.weekdays.includes(d)),
      );
      if (date) {
        notes.push(
          `Another departure in this direction also leaves at ${localDeparture} on ${date}. Check that both are intended.`,
        );
        break;
      }
    }
  }
  return notes.join(' ');
}

// Compare saved rows only with other departures at that time on that version.
// Avoid comparing the entire route catalogue on each keystroke in the editor.
export function savedScheduleWarnings(rows: Schedule[]) {
  const byTime = new Map<string, Schedule[]>();
  for (const row of rows) {
    const key = row.patternVersionId + '/' + row.localDeparture;
    const group = byTime.get(key) ?? [];
    group.push(row);
    byTime.set(key, group);
  }
  const warnings = new Map<string, string>();
  for (const group of byTime.values()) {
    for (const row of group) {
      const note = scheduleWarning(row, group);
      if (note) warnings.set(row.id, note);
    }
  }
  return warnings;
}

const dayLabel = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const weekLabel = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export function WeeklyTimetable({
  schedules,
  patterns,
  today,
}: {
  schedules: Schedule[];
  patterns: Pattern[];
  today: string;
}) {
  const [anchor, setAnchor] = useState(today);
  const [expanded, setExpanded] = useState(false);
  const selected = Date.parse(anchor || today);
  const monday = selected - (weekday(selected) - 1) * day;
  const current = new Map(patterns.filter((p) => p.publishedVersionId).map((p) => [p.id, p]));
  const rows = schedules
    .filter(
      (s) =>
        !!s.patternVersionId && current.get(s.patternId)?.publishedVersionId === s.patternVersionId,
    )
    .sort((a, b) => a.localDeparture.localeCompare(b.localDeparture));
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = iso(monday + index * day);
    const departures = rows.filter(
      (s) =>
        s.weekdays.includes(index + 1) &&
        s.effectiveFrom <= date &&
        (!s.effectiveTo || s.effectiveTo >= date),
    );
    return { date, departures };
  });
  const range = weekLabel.formatRange(monday, monday + 6 * day);
  return (
    <section className="schedule-week" aria-label="Weekly timetable">
      <div className="schedule-week-bar">
        <strong aria-live="polite">{range} · Accra</strong>
        <div>
          <Button
            type="button"
            icon={<ChevronLeftRegular />}
            aria-label="Previous week"
            onClick={() => setAnchor(iso(monday - 7 * day))}
          />
          <Button type="button" onClick={() => setAnchor(today)}>
            This week
          </Button>
          <Button
            type="button"
            icon={<ChevronRightRegular />}
            aria-label="Next week"
            onClick={() => setAnchor(iso(monday + 7 * day))}
          />
          <label>
            Jump to date
            <input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} />
          </label>
        </div>
      </div>
      <ol>
        {week.map(({ date, departures }) => (
          <li key={date} aria-current={today === date ? 'date' : undefined}>
            <time dateTime={date}>{dayLabel.format(Date.parse(date))}</time>
            {!departures.length && <span className="muted">No service</span>}
            {departures.slice(0, expanded ? undefined : 3).map((s) => (
              <span key={s.id}>
                {s.localDeparture}{' '}
                {current.get(s.patternId)?.direction === 'return' ? 'Return' : 'Outbound'}
              </span>
            ))}
            {!expanded && departures.length > 3 && (
              <span className="muted">+{departures.length - 3} more</span>
            )}
          </li>
        ))}
      </ol>
      {week.some(({ departures }) => departures.length > 3) && (
        <Button
          type="button"
          appearance="subtle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer departures' : 'Show all departures'}
        </Button>
      )}
    </section>
  );
}
