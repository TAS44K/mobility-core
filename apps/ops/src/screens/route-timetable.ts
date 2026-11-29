import type { components } from '../generated/api';

type Schedule = components['schemas']['Schedule'];
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function timetableFacts(schedules: Schedule[]) {
  const serviceDays = new Set<number>();
  const groups = new Map<string, Set<number>>();
  const times: string[] = [];
  for (const schedule of schedules) {
    times.push(schedule.localDeparture);
    const [hour, minute] = schedule.localDeparture.split(':').map(Number);
    for (const day of schedule.weekdays) {
      serviceDays.add(day);
      const group = [schedule.patternId, schedule.serviceWindow, day].join('/');
      const departures = groups.get(group) ?? new Set<number>();
      departures.add(hour * 60 + minute);
      groups.set(group, departures);
    }
  }
  times.sort();
  const gaps: number[] = [];
  for (const departures of groups.values()) {
    const ordered = [...departures].sort((a, b) => a - b);
    for (let i = 1; i < ordered.length; i++) gaps.push(ordered[i] - ordered[i - 1]);
  }
  gaps.sort((a, b) => a - b);
  const middle = Math.floor(gaps.length / 2);
  const median = gaps.length ? (gaps[middle] + gaps[Math.floor((gaps.length - 1) / 2)]) / 2 : null;
  const labels = days.filter((_, index) => serviceDays.has(index + 1));
  return [
    [
      'Service days',
      labels.join(', ') === 'Mon, Tue, Wed, Thu, Fri'
        ? 'Weekdays'
        : labels.join(', ') || 'None scheduled',
    ],
    [
      'Operating window',
      times.length ? (times[0] === times.at(-1) ? times[0] : times[0] + '–' + times.at(-1)) : null,
    ],
    ['Headway', median === null ? null : median + ' min'],
  ] as const;
}
