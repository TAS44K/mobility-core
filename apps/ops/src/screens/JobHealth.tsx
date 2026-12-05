import { Button } from '@fluentui/react-components';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import type { components } from '../generated/api';
import { ErrorState, LoadingRows, Panel, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';

const descriptions: Record<string, { label: string; detail: string }> = {
  push: { label: 'Phone notifications', detail: 'Deliver queued ride alerts to phones.' },
  messages: {
    label: 'Email and SMS',
    detail: 'Prepare reminders and deliver queued account messages.',
  },
  'report-schedules': {
    label: 'Scheduled reports',
    detail: 'Queue reports that have reached their scheduled delivery time.',
  },
  payments: {
    label: 'Payments and renewals',
    detail:
      'Apply provider events, reconcile payments, close periods and process eligible saved-card renewals.',
  },
  privacy: {
    label: 'Privacy cleanup',
    detail: 'Clear expired GPS, admission records, driver secrets and account-erasure work.',
  },
  timetable: {
    label: 'Trips and pauses',
    detail: 'Generate scheduled departures and resume due personal pauses.',
  },
  'no-shows-catch-up': {
    label: 'Previous-day no-shows',
    detail: 'Catch eligible rides that finished after the previous cutoff.',
  },
  defaults: {
    label: 'Unanswered confirmations',
    detail: 'Apply the current policy to unanswered ride requests.',
  },
  nightly: {
    label: 'Nightly upkeep',
    detail: 'Learn route speeds and apply incident/payment-evidence retention.',
  },
  asks: { label: 'Ask riders', detail: 'Create next-day journey confirmation requests.' },
  'no-shows': {
    label: 'End-of-day no-shows',
    detail: 'Settle eligible unboarded rides once the service day is ending.',
  },
};
export const queueNames: Record<string, string> = {
  email: 'Email',
  push: 'Phone notifications',
  driver_sms: 'Driver credential SMS',
  payment_events: 'Payment events',
};
export const statusNames: Record<string, string> = {
  disabled: 'Disabled',
  waiting: 'Waiting',
  running: 'Completion pending',
  healthy: 'Succeeded',
  overdue: 'Overdue',
  failed: 'Failed or interrupted',
};
export function useJobHealth() {
  const { session } = useAuth();
  return useQuery<components['schemas']['OpsSystemHealth']>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/system-health', {
        params: { header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session],
  );
}
export function JobHealth() {
  const query = useJobHealth();
  return <JobHealthReport query={query} />;
}
export function JobHealthReport({ query }: { query: ReturnType<typeof useJobHealth> }) {
  const health = query.error ? null : query.data;
  return (
    <>
      {query.error && <ErrorState message={query.error} retry={query.retry} />}
      <Panel title="Automatic jobs" action={<Button onClick={query.retry}>Refresh health</Button>}>
        {query.loading && !health ? (
          <LoadingRows />
        ) : !health ? (
          <p className="panel-body">Job health is unavailable. Retry to load current evidence.</p>
        ) : (
          <>
            <div className="panel-body" role="status">
              <strong>
                {health.schedulerEnabled
                  ? 'Scheduling is enabled in this API deployment.'
                  : 'Automatic scheduling is disabled in this API deployment.'}
              </strong>
              <p>
                Updated {when(health.generatedAt)}. This view is read-only. Refresh to check again.
              </p>
              <p className="muted">
                Times use Accra time (GMT). Job history covers the last 48 hours. Next windows are
                schedule eligibility, not delivery guarantees. Failed or overdue work may retry
                before that window. Manual recovery stays in Manual jobs.
              </p>
            </div>
            <div className="table-scroll">
              <table className="data-table job-health-table">
                <thead>
                  <tr>
                    <th>Job group</th>
                    <th>State</th>
                    <th>Last success</th>
                    <th>Next window</th>
                    <th>Last failure</th>
                  </tr>
                </thead>
                <tbody>
                  {!health.groups.length && (
                    <tr>
                      <td colSpan={5}>No job groups were reported.</td>
                    </tr>
                  )}
                  {health.groups.map((group) => (
                    <tr key={group.name}>
                      <td>
                        <strong>{descriptions[group.name]?.label ?? group.name}</strong>
                        <div className="muted">{descriptions[group.name]?.detail}</div>
                      </td>
                      <td>
                        <StatusBadge value={statusNames[group.state] ?? group.state} />
                      </td>
                      <td>
                        {group.lastSucceededAt
                          ? when(group.lastSucceededAt)
                          : 'No success in this window'}
                      </td>
                      <td>{group.nextWindowAt ? when(group.nextWindowAt) : 'Not scheduled'}</td>
                      <td>
                        {group.lastFailedAt ? when(group.lastFailedAt) : 'None in this window'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>
      {health && (
        <Panel title="Delivery and payment backlog">
          <p className="panel-body muted">
            Pending counts are current. Failed, uncertain and quarantined counts cover retained
            records and can include older incidents. No recipient or provider payload is shown.
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Queue</th>
                  <th>Pending</th>
                  <th>Oldest pending</th>
                  <th>Failed / quarantined</th>
                  <th>Uncertain delivery</th>
                </tr>
              </thead>
              <tbody>
                {!health.queues.length && (
                  <tr>
                    <td colSpan={5}>No queues were reported.</td>
                  </tr>
                )}
                {health.queues.map((queue) => (
                  <tr key={queue.name}>
                    <td>{queueNames[queue.name]}</td>
                    <td>{queue.pending}</td>
                    <td>
                      {queue.oldestPendingAt ? (
                        <>
                          {when(queue.oldestPendingAt)}
                          <div className="muted">
                            {Math.max(
                              0,
                              Math.floor(
                                (Date.parse(health.generatedAt) -
                                  Date.parse(queue.oldestPendingAt)) /
                                  60_000,
                              ),
                            )}{' '}
                            minutes old at refresh
                          </div>
                        </>
                      ) : (
                        'No pending work'
                      )}
                    </td>
                    <td>{queue.failed}</td>
                    <td>{queue.unknown}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
