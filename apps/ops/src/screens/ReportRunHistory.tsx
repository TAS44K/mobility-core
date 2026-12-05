import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { collectPages } from '../api/read-pages';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { DirectoryPanel, Facts, ReadState } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { useQuery } from '../hooks/useQuery';
import { RunDownload, deliveryTime, runLabels } from './ReportRunFile';
import { ReportDeliveryAttempts, deliveryStatusLabels } from './ReportDeliveryAttempts';
import { ReportDeliveryRetry } from './ReportDeliveryRetry';
import { ReportMailReceipt } from './ReportMailReceipt';
import {
  allMailServersConfirmed,
  handoffFilters,
  isIssue,
  matchesStatus,
  mayHaveUnreportedIssue,
  runResult,
} from './reportDeliveryState';
import './report-run-history.css';

type HistoryRun = components['schemas']['OpsReportHistoryRun'];
type Schedule = components['schemas']['OpsReportSchedule'];
type QueryEdits = Record<string, string | null>;

function updatedParams(params: URLSearchParams, edits: QueryEdits) {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(edits)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  return next;
}

function route(params: URLSearchParams, edits: QueryEdits) {
  return '/reports?' + updatedParams(params, edits).toString();
}

function HistoryMetrics({ items }: { items: ReadonlyArray<[string, number | string | null]> }) {
  return (
    <dl className="rk-history-metrics">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? 'Unavailable'}</dd>
        </div>
      ))}
    </dl>
  );
}

function PeriodDialog({
  from,
  to,
  close,
  apply,
}: {
  from: string;
  to: string;
  close: () => void;
  apply: (from: string, to: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} className="rk-history-dates" aria-label="Delivery period" onCancel={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!start || !end || end < start) {
            setInvalid(true);
            return;
          }
          apply(start, end);
        }}
      >
        <h2>Delivery period</h2>
        <p>Choose the run dates in Africa/Accra.</p>
        <label>
          Start date
          <input type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          End date
          <input type="date" required value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        {invalid && <p role="alert">Choose an end date on or after the start date.</p>}
        {(from || to) && (
          <button type="button" onClick={() => apply('', '')}>
            Clear period
          </button>
        )}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit">Apply period</button>
        </footer>
      </form>
    </dialog>
  );
}

// A failed revalidation can mean the owner's access was revoked. Discard the
// previous roster and download before a subsequent retry clears the read error.
function useReportRead<T>(
  load: (signal: AbortSignal) => Promise<T>,
  dependencies: unknown[],
  enabled = true,
) {
  const query = useQuery(load, dependencies, enabled);
  const { error, setData } = query;
  useEffect(() => {
    if (error) setData(null);
  }, [error, setData]);
  return query;
}

function SelectedRun({ id, reloadHistory }: { id: string; reloadHistory: () => void }) {
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const receipt = params.get('receipt');
  const detail = useReportRead(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/reports/runs/{id}', {
        params: { path: { id }, header: opsHeaders },
        signal,
      });
      if (result.error) throw Error(result.error.error.message);
      return result.data.data;
    },
    [session, id],
  );
  const run = detail.error || detail.data?.id !== id ? null : detail.data;
  const eligibility = {
    eligible: 'Eligible',
    ineligible: 'Ineligible',
    unavailable: 'Unavailable',
  };

  return (
    <DirectoryPanel
      title="Report run details"
      subtitle={run?.scheduleName}
      className="rk-history-panel"
    >
      <ReadState query={detail} />
      {run && (
        <div className="rk-history-content">
          <HistoryMetrics
            items={[
              ['Schedule', run.scheduleName],
              ['Delivered', run.deliveredCount],
              ['Run state', runResult(run)],
            ]}
          />
          <section className="rk-history-result">
            <h3>Delivery result</h3>
            <Facts
              rows={[
                ['Run ID', run.id],
                ['Due', deliveryTime(run.dueAt)],
                [
                  'Recorded mail server receipts',
                  run.mailServerConfirmedCount?.toString() ?? 'Unavailable',
                ],
                ['Generated', run.generatedAt ? deliveryTime(run.generatedAt) : 'Unavailable'],
                [
                  'Service dates',
                  run.filePeriod
                    ? run.filePeriod.fromDate + ' to ' + run.filePeriod.toDate
                    : 'Unavailable',
                ],
              ]}
            />
            {run.fileAvailable ? <RunDownload runId={run.id} /> : <p>Report file unavailable</p>}
          </section>
          <section className="rk-history-roster">
            <h3>Recipients</h3>
            <p>
              {run.recipientCount} eligible {run.recipientCount === 1 ? 'recipient' : 'recipients'}{' '}
              on the original run roster.
            </p>
            {run.recipients.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Current access</th>
                    <th>Handoff</th>
                    <th>Delivery confirmation</th>
                  </tr>
                </thead>
                <tbody>
                  {run.recipients.map((person) => (
                    <tr key={person.id}>
                      <td data-label="Recipient">{person.name || person.id}</td>
                      <td data-label="Current access">{eligibility[person.currentEligibility]}</td>
                      <td data-label="Handoff">{deliveryStatusLabels[person.deliveryStatus]}</td>
                      <td data-label="Delivery confirmation">
                        {person.mailServerAcceptedAt ? (
                          <Link
                            to={route(params, { receipt: person.id })}
                            aria-label={'Mail server receipt for ' + (person.name || person.id)}
                          >
                            Mail server receipt
                          </Link>
                        ) : (
                          'Unavailable'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <ReportDeliveryAttempts recipients={run.recipients} />
          {receipt && (
            <ReportMailReceipt
              run={run}
              selected={receipt}
              close={() => setParams(updatedParams(params, { receipt: null }), { replace: true })}
              history={() => setParams(updatedParams(params, { receipt: null, run: null }))}
            />
          )}
        </div>
      )}
      <footer className="rk-history-actions">
        <Link to={route(params, { run: null, receipt: null })}>Back to history</Link>
        {run && (
          <ReportDeliveryRetry
            run={run}
            received={(receipt) => {
              detail.setData(receipt);
              reloadHistory();
            }}
            refresh={() => {
              detail.retry();
              reloadHistory();
            }}
          />
        )}
      </footer>
    </DirectoryPanel>
  );
}

export function useOwnerReportHistory(enabled = true) {
  const { session } = useAuth();
  return useReportRead(
    (signal) =>
      collectPages<HistoryRun>(async (cursor) => {
        const result = await session.client.GET('/v1/ops/reports/runs', {
          params: { header: opsHeaders, query: { cursor, limit: 100 } },
          signal,
        });
        if (result.error) throw Error(result.error.error.message);
        return result.data;
      }),
    [session],
    enabled,
  );
}

type HistoryRows = ReturnType<typeof useOwnerReportHistory>;

function HistoryList({
  schedules,
  history,
}: {
  schedules: Schedule[] | null;
  history: HistoryRows;
}) {
  const [params, setParams] = useSearchParams();
  const [periodOpen, setPeriodOpen] = useState(false);
  const from = params.get('from') ?? '',
    to = params.get('to') ?? '';
  const status = params.get('status') ?? '',
    scheduleId = params.get('schedule') ?? '';
  const visibleCount = Math.max(10, Number(params.get('shown')) || 10);
  const scope = history.error
    ? null
    : history.data?.filter((run) => {
        const date = run.dueAt.slice(0, 10);
        return (
          (!from || date >= from) &&
          (!to || date <= to) &&
          (!scheduleId || run.scheduleId === scheduleId)
        );
      });
  const rows = scope?.filter((run) => matchesStatus(run, status));
  // Eligibility blocks are observable locally. Any queued occurrence can still have
  // an unknown provider outcome, including when the issues filter hides that row.
  const providerIssuesUnknown = (status === 'issues' ? scope : rows)?.some(mayHaveUnreportedIssue);
  const unknownIssueRows = status === 'issues' && providerIssuesUnknown;
  const knownIssues = rows?.filter(isIssue).length ?? 0;
  const recordedReceipts =
    rows?.reduce((sum, run) => sum + (run.mailServerConfirmedCount ?? 0), 0) ?? 0;
  const completeResults = !unknownIssueRows && rows?.every((run) => run.deliveredCount !== null);
  function update(edits: QueryEdits) {
    setParams(updatedParams(params, { shown: null, ...edits }));
  }
  return (
    <DirectoryPanel
      title="Delivery history"
      subtitle="Scheduled report runs · Africa/Accra"
      className="rk-history-panel"
    >
      <div className="rk-history-filters">
        <button
          type="button"
          aria-label="Period"
          aria-haspopup="dialog"
          onClick={() => setPeriodOpen(true)}
        >
          {from || to ? (from || 'Start') + ' — ' + (to || 'Today') : 'Period · All time'}
        </button>
        <select
          aria-label="Status"
          value={status}
          onChange={(e) => update({ status: e.target.value })}
        >
          <option value="">All statuses</option>
          {Object.entries(runLabels).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
          {Object.entries(handoffFilters).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
          <option value="issues">Delivery issues</option>
          <option value="mailServerReceipts">Mail server receipts</option>
        </select>
        <select
          aria-label="Schedule"
          value={scheduleId}
          onChange={(e) => update({ schedule: e.target.value })}
        >
          <option value="">All schedules</option>
          {scheduleId && !schedules?.some((s) => s.id === scheduleId) && (
            <option value={scheduleId}>Selected schedule</option>
          )}
          {schedules?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <ReadState query={history} />
      {rows && (
        <div className="rk-history-content">
          <HistoryMetrics
            items={[
              [
                'Recipient deliveries',
                completeResults ? rows.reduce((sum, run) => sum + run.recipientCount, 0) : null,
              ],
              [
                'Successful',
                completeResults
                  ? rows.reduce((sum, run) => sum + (run.deliveredCount ?? 0), 0)
                  : recordedReceipts > 0
                    ? 'At least ' + recordedReceipts
                    : null,
              ],
              [
                'Unresolved runs',
                providerIssuesUnknown
                  ? knownIssues
                    ? 'At least ' + knownIssues
                    : null
                  : knownIssues,
              ],
            ]}
          />
          {status === 'issues' && (
            <p>Showing recorded eligibility blocks, provider rejections and cancelled handoffs.</p>
          )}
          {!rows.length ? (
            <p>{!history.data?.length ? 'No report runs recorded.' : 'No matching runs.'}</p>
          ) : (
            <table className="rk-history-list">
              <thead>
                <tr>
                  <th>Report run</th>
                  <th>Date &amp; time</th>
                  <th>Result</th>
                  <th>Recipients</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, visibleCount).map((run) => (
                  <tr key={run.id}>
                    <td data-label="Report run">
                      <Link
                        aria-label={'Open ' + run.scheduleName + ' · ' + deliveryTime(run.dueAt)}
                        to={route(params, {
                          run: run.id,
                          receipt: allMailServersConfirmed(run) ? 'all' : null,
                        })}
                      >
                        {run.scheduleName}
                      </Link>
                    </td>
                    <td data-label="Date &amp; time">{deliveryTime(run.dueAt)}</td>
                    <td data-label="Result">{runResult(run)}</td>
                    <td data-label="Recipients">{run.recipientCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rows.length > visibleCount && (
            <button type="button" onClick={() => update({ shown: String(visibleCount + 10) })}>
              Earlier deliveries
            </button>
          )}
        </div>
      )}
      <footer className="rk-history-actions">
        <Link to={route(new URLSearchParams(), { view: 'schedules', schedule: scheduleId })}>
          Back to schedules
        </Link>
        {status === 'issues' ? (
          <button onClick={() => update({ status: null })}>View all deliveries</button>
        ) : (
          <button onClick={() => update({ status: 'issues' })}>Delivery issues</button>
        )}
      </footer>
      {periodOpen && (
        <PeriodDialog
          from={from}
          to={to}
          close={() => setPeriodOpen(false)}
          apply={(first, last) => {
            update({ from: first, to: last });
            setPeriodOpen(false);
          }}
        />
      )}
    </DirectoryPanel>
  );
}

export function ReportRunHistory({
  schedules,
  history,
}: {
  schedules: Schedule[] | null;
  history: HistoryRows;
}) {
  const [params] = useSearchParams();
  const id = params.get('run');
  return id ? (
    <SelectedRun key={id} id={id} reloadHistory={history.retry} />
  ) : (
    <HistoryList schedules={schedules} history={history} />
  );
}
