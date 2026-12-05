import { useState } from 'react';
import { Button } from '@fluentui/react-components';
import { Link, useSearchParams } from 'react-router-dom';
import { ReportSchedules } from './ReportSchedules';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import {
  DirectoryPanel,
  Metrics,
  Pills,
  ReadState,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import { money, when } from '../components/Page';
import type { components } from '../generated/api';
type Report = components['schemas']['OpsReportSummary'];
type Row = readonly [string, number];
const groups = [
  'Network performance',
  'Rider accounts',
  'Payments & refunds',
  'Delivery performance',
] as const;
type Group = (typeof groups)[number];
export function reportRows(r: Report, group: Group): Row[] {
  if (group === 'Rider accounts')
    return [
      ['All registered riders', r.riders.total],
      ['Active subscriptions', r.riders.active],
      ['Paused subscriptions', r.riders.paused],
      ['Restricted accounts', r.riders.restricted],
    ];
  if (group === 'Payments & refunds')
    return [
      ['Collected (GHS)', r.payments.collected.amountMinor / 100],
      ['Refunded (GHS)', r.payments.refunded.amountMinor / 100],
    ];
  if (group === 'Delivery performance')
    return [
      ['Pending deliveries', r.delivery.pending],
      ['Failed deliveries', r.delivery.failed],
    ];
  return [
    ['Completed trips', r.trips.completed],
    ['Cancelled trips', r.trips.cancelled],
    ['Other departures', Math.max(0, r.trips.total - r.trips.completed - r.trips.cancelled)],
  ];
}
function ReportChart({ rows, donut }: { rows: Row[]; donut: boolean }) {
  const sum = rows.reduce((s, [, n]) => s + n, 0),
    max = Math.max(1, ...rows.map(([, n]) => n));
  const colors = ['#9883b2', '#e1a966', '#51a395', '#699fc2'];
  let start = 0;
  if (donut && sum === 0)
    return <p className="rk-directory-empty">No departures in this period.</p>;
  return donut ? (
    <svg role="img" viewBox="0 0 160 160" aria-label={rows.map(([k, n]) => k + ' ' + n).join(', ')}>
      {rows.map(([k, n], i) => {
        const pct = (n / sum) * 100,
          offset = start;
        start += pct;
        return n > 0 ? (
          <circle
            key={k}
            cx="80"
            cy="80"
            r="56"
            fill="none"
            pathLength="100"
            stroke={colors[i]}
            strokeWidth="20"
            strokeDasharray={pct + ' ' + (100 - pct)}
            strokeDashoffset={-offset}
            transform="rotate(-90 80 80)"
          >
            <title>{k + ' · ' + n}</title>
          </circle>
        ) : null;
      })}
      <text x="80" y="86" fill="currentColor" textAnchor="middle" fontSize="22">
        {sum}
      </text>
    </svg>
  ) : (
    <div className="metric-bars">
      {rows.map(([k, n], i) => (
        <div className="metric-row" key={k}>
          <div>
            <strong>{k}</strong>
            <span>{n}</span>
          </div>
          <div className="metric-track">
            <span style={{ width: (100 * n) / max + '%', background: colors[i] }} />
          </div>
        </div>
      ))}
    </div>
  );
}
export function Reports() {
  const [params] = useSearchParams();
  if (params.get('view') === 'schedules' || params.get('view') === 'history')
    return <ReportSchedules />;
  return <ReportSummary />;
}

function ReportSummary() {
  const { session } = useAuth(),
    [search, setSearch] = useDirectorySearch();
  const [fromDate, setFrom] = useState(() =>
      new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
    ),
    [toDate, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [group, setGroup] = useState<Group>('Network performance'),
    [display, setDisplay] = useState('Charts + table'),
    [kind, setKind] = useState('Bars');
  const valid =
    !!fromDate &&
    !!toDate &&
    fromDate <= toDate &&
    Date.parse(toDate) - Date.parse(fromDate) <= 366 * 86400000;
  const query = useQuery<Report>(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/reports/summary', {
        params: { header: opsHeaders, query: { fromDate, toDate } },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data.data;
    },
    [session, fromDate, toDate],
    valid,
  );
  const r = valid ? query.data : null,
    rows = r ? reportRows(r, group) : [];
  const visibleGroups = groups.filter((g) => g.toLowerCase().includes(search.trim().toLowerCase()));
  const exportCsv = () => {
    if (!r) return;
    const all = [
      ['from_date', r.fromDate],
      ['to_date', r.toDate],
      ['generated_at', r.generatedAt],
      ['total_trips', r.trips.total],
      ['boarded', r.trips.boarded],
      ['no_shows', r.trips.noShows],
      ['measured_terminal_arrivals', r.trips.measuredArrivals ?? ''],
      ['on_time_terminal_arrivals', r.trips.onTimeArrivals ?? ''],
      ['arrival_tolerance_minutes', r.trips.arrivalToleranceMinutes ?? ''],
      ['open_payment_reviews', r.payments.openReviews],
      ...groups.flatMap((g) => reportRows(r, g)),
    ];
    const url = URL.createObjectURL(
      new Blob([all.map((row) => row.join(',')).join('\n')], { type: 'text/csv' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trotxi-operations-' + r.fromDate + '-' + r.toDate + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <main className="rk-directory-page rk-report-page">
      <Metrics
        workspace="reports"
        items={[
          {
            label: 'Completed trips',
            art: 'completed-trips',
            value: r?.trips.completed,
            note: 'Selected service dates',
          },
          {
            label: 'On-time performance',
            art: 'on-time-performance',
            value:
              r?.trips.measuredArrivals && r.trips.onTimeArrivals != null
                ? Math.round((100 * r.trips.onTimeArrivals) / r.trips.measuredArrivals) + '%'
                : undefined,
            note:
              r?.trips.measuredArrivals != null
                ? r.trips.onTimeArrivals +
                  ' of ' +
                  r.trips.measuredArrivals +
                  ' measured arrivals · +' +
                  r.trips.arrivalToleranceMinutes +
                  ' min'
                : 'Final stop · recorded arrivals',
          },
          {
            label: 'Average occupancy',
            art: 'average-occupancy',
            value: r?.trips.availableSeats
              ? Math.round((100 * (r.trips.occupiedSeats ?? 0)) / r.trips.availableSeats) + '%'
              : undefined,
            note:
              r?.trips.measuredDepartures != null
                ? r.trips.measuredDepartures +
                  ' of ' +
                  r.trips.completed +
                  ' completed departures measured'
                : 'Completed services with measured capacity',
          },
          {
            label: 'Reports ready',
            art: 'reports-ready',
            note: 'Generated report count unavailable',
          },
        ]}
      />
      <div className="rk-two-panels">
        <DirectoryPanel
          title="Report library"
          actions={
            <nav className="rk-report-navigation" aria-label="Report workflows">
              <Link to="?view=schedules">Scheduled reports</Link>
              <Link to="?view=history">Delivery history</Link>
            </nav>
          }
        >
          <input
            type="search"
            aria-label="Find a report"
            placeholder="Find a report"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="rk-directory-list">
            {visibleGroups.map((g) => (
              <button
                key={g}
                className="rk-record"
                aria-pressed={group === g}
                onClick={() => {
                  setGroup(g);
                  setKind('Bars');
                }}
              >
                <b>{g}</b>
              </button>
            ))}
          </div>
          {!visibleGroups.length && <p>No matching reports.</p>}
        </DirectoryPanel>
        <DirectoryPanel
          title={group}
          subtitle={r ? 'Updated ' + when(r.generatedAt) : 'Report detail'}
          actions={
            <Button disabled={!r} onClick={exportCsv}>
              Export CSV
            </Button>
          }
        >
          <div className="filter-bar">
            <label>
              From
              <input type="date" value={fromDate} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              To
              <input type="date" value={toDate} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <Pills
            label="Report display"
            items={['Charts', 'Table', 'Charts + table']}
            selected={display}
            onSelect={setDisplay}
          />
          {!valid ? (
            <p role="alert">Choose an ordered period of up to 367 days.</p>
          ) : (
            <ReadState query={query} />
          )}
          {r && (
            <>
              <div className="rk-report-grid">
                {display !== 'Table' && (
                  <article className="rk-report-block">
                    <h3>{group === 'Network performance' ? 'Trip outcomes' : group}</h3>
                    {group === 'Network performance' && (
                      <Pills
                        items={['Bars', 'Donut']}
                        label="Chart type"
                        selected={kind}
                        onSelect={setKind}
                      />
                    )}
                    <ReportChart
                      rows={rows}
                      donut={kind === 'Donut' && group === 'Network performance'}
                    />
                  </article>
                )}
                {display !== 'Charts' && (
                  <article className="rk-report-block">
                    <h3>Metric details</h3>
                    <table>
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th>Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(([k, n]) => (
                          <tr key={k}>
                            <td>{k}</td>
                            <td>{n}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </article>
                )}
              </div>
              {group === 'Payments & refunds' && (
                <p>
                  {money(r.payments.collected)} collected · {r.payments.openReviews} open reviews
                </p>
              )}
              {group === 'Rider accounts' && (
                <p>Account and subscription counts are current at report generation.</p>
              )}
            </>
          )}
        </DirectoryPanel>
      </div>
    </main>
  );
}
