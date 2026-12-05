import { Metrics } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { isIssue, mayHaveUnreportedIssue } from './reportDeliveryState';

type Schedule = components['schemas']['OpsReportSchedule'];
type Run = components['schemas']['OpsReportHistoryRun'];
const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Accra',
});
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Africa/Accra',
});

export function ReportScheduleMetrics({
  schedules,
  runs,
}: {
  schedules: Schedule[] | null;
  runs: Run[] | null;
}) {
  const next = schedules?.reduce<Schedule | null>(
    (earliest, item) => (!earliest || item.nextRunAt < earliest.nextRunAt ? item : earliest),
    null,
  );
  const recipients =
    schedules && new Set(schedules.flatMap((item) => item.recipients.map((person) => person.id)));
  const blocks = runs?.filter(isIssue).length;
  const incomplete = runs?.some(mayHaveUnreportedIssue);
  const issues = incomplete ? (blocks ? '≥ ' + blocks : undefined) : blocks;
  return (
    <Metrics
      workspace="reports"
      items={[
        {
          label: 'Scheduled reports',
          art: 'scheduled-reports',
          value: schedules?.length,
          note: schedules ? 'Your schedules' : 'Count unavailable',
        },
        {
          label: 'Next delivery',
          art: 'next-delivery',
          value: next
            ? time.format(new Date(next.nextRunAt))
            : schedules?.length === 0
              ? 'None'
              : undefined,
          note: next
            ? date.format(new Date(next.nextRunAt)) + ' · GMT'
            : schedules?.length === 0
              ? 'No schedules'
              : 'Time unavailable',
          detail: next ? next.name + ' · Next scheduled occurrence in Africa/Accra' : undefined,
        },
        {
          label: 'Recipients',
          art: 'recipients',
          value: recipients?.size,
          note: recipients ? 'Distinct scheduled staff' : 'Roster unavailable',
        },
        {
          label: 'Delivery issues',
          art: 'delivery-issues',
          value: issues,
          note:
            issues === undefined
              ? 'Evidence unavailable'
              : incomplete
                ? 'Recorded issues'
                : 'Unresolved runs',
        },
      ]}
    />
  );
}
