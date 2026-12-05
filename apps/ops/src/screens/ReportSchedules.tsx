import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { opsHeaders } from '../api/session';
import { collectPages } from '../api/read-pages';
import { useAuth } from '../auth/AuthContext';
import { OpsArtwork } from '../components/OpsArtwork';
import { DirectoryPanel, Facts, Pills, ReadState } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { useQuery } from '../hooks/useQuery';
import { useSearchText } from '../hooks/useSearchText';
import { CreateReportSchedule, frequencyLabel } from './CreateReportSchedule';
import { RunDownload, deliveryTime, runLabels } from './ReportRunFile';
import { isIssue } from './reportDeliveryState';
import { ReportRunHistory, useOwnerReportHistory } from './ReportRunHistory';
import { ReportScheduleMetrics } from './ReportScheduleMetrics';
import './report-schedules.css';

type Schedule = components['schemas']['OpsReportSchedule'];
type Run = components['schemas']['OpsReportRun'];

function ScheduleDetails({ id }: { id: string }) {
  const { session } = useAuth();
  const detail = useQuery(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/reports/schedules/{id}', {
        params: { path: { id }, header: opsHeaders },
        signal,
      });
      if (result.error) throw Error(result.error.error.message);
      return result.data.data;
    },
    [session, id],
  );
  const history = useQuery(
    (signal) =>
      collectPages<Run>(async (cursor) => {
        const result = await session.client.GET('/v1/ops/reports/schedules/{id}/runs', {
          params: { path: { id }, header: opsHeaders, query: { cursor, limit: 100 } },
          signal,
        });
        if (result.error) throw Error(result.error.error.message);
        return result.data;
      }),
    [session, id],
    detail.data?.id === id,
  );
  const selected = detail.data?.id === id ? detail.data : null;
  return (
    <DirectoryPanel title={selected?.name ?? 'Schedule detail'}>
      <ReadState query={detail} />
      {selected && (
        <>
          <Facts
            rows={[
              ['Report', 'Network performance'],
              ['Frequency', frequencyLabel[selected.frequency]],
              ['Delivery time', selected.localTime + ' GMT'],
              ['Time zone', selected.timezone],
              ['Format', selected.format.toUpperCase()],
              ['Next run', deliveryTime(selected.nextRunAt)],
            ]}
          />
          <h3>Recipients</h3>
          {selected.recipients.length ? (
            <ul>
              {selected.recipients.map((person) => (
                <li key={person.id}>{person.name ?? person.id}</li>
              ))}
            </ul>
          ) : (
            <p>No recipients recorded.</p>
          )}
          <h3>Delivery history</h3>
          <ReadState
            query={history}
            empty={history.data?.length === 0 ? 'No runs recorded for this schedule.' : undefined}
          />
          {history.error && history.data && history.data.length > 0 && (
            <p>Showing the last recorded runs.</p>
          )}
          {history.data && history.data.length > 0 && (
            <ul className="rk-schedule-runs">
              {history.data.map((run) => (
                <li key={run.id}>
                  <b>{deliveryTime(run.dueAt)}</b>
                  <span>
                    {runLabels[run.status]} · {run.recipientCount}{' '}
                    {run.recipientCount === 1 ? 'recipient' : 'recipients'}
                  </span>
                  <span>Confirmed deliveries · {run.deliveredCount ?? 'Unavailable'}</span>
                  {run.mailServerConfirmedCount != null && (
                    <span>Recorded mail server receipts · {run.mailServerConfirmedCount}</span>
                  )}
                  {run.filePeriod && (
                    <span>
                      Service dates · {run.filePeriod.fromDate} to {run.filePeriod.toDate}
                    </span>
                  )}
                  {run.fileAvailable ? (
                    <RunDownload runId={run.id} />
                  ) : (
                    <span>Report file unavailable</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </DirectoryPanel>
  );
}

export function ReportSchedules() {
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('schedule');
  const historyMode = params.get('view') === 'history';
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const schedules = useQuery(
    (signal) =>
      collectPages<Schedule>(async (cursor) => {
        const result = await session.client.GET('/v1/ops/reports/schedules', {
          params: { header: opsHeaders, query: { cursor, limit: 100 } },
          signal,
        });
        if (result.error) throw Error(result.error.error.message);
        return result.data;
      }),
    [session],
  );
  const history = useOwnerReportHistory(historyMode);
  const records = history.error ? null : history.data;
  const knownSchedules = schedules.error ? null : schedules.data;
  const issueSchedules = new Set(records?.filter(isIssue).map((run) => run.scheduleId));
  const issueOnly = historyMode && params.get('queue') === 'issues';
  const order = historyMode ? (params.get('sort') ?? '') : '';
  const [query, enterQuery] = useSearchText(
    historyMode ? (params.get('q') ?? '') : search,
    (value) => {
      if (historyMode) setQueue('q', value);
      else setSearch(value);
    },
  );
  const filterable = historyMode ? knownSchedules : schedules.data;
  const filtered = filterable?.filter(
    (item) =>
      (!issueOnly || issueSchedules.has(item.id)) &&
      item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  if (order === 'name')
    filtered?.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  if (order === 'next')
    filtered?.sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt) || a.id.localeCompare(b.id));
  function setQueue(key: string, value: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }
  function select(id: string) {
    setParams({ view: 'schedules', schedule: id });
  }
  return (
    <main
      className={'rk-directory-page rk-schedules-page' + (historyMode ? ' rk-history-page' : '')}
    >
      <nav aria-label="Reporting workspace">
        <Link to="/reports">Back to reports</Link>
        {!historyMode && (
          <Link
            to={
              selectedId
                ? '?view=history&schedule=' + encodeURIComponent(selectedId)
                : '?view=history'
            }
          >
            Delivery history
          </Link>
        )}
      </nav>
      {historyMode && <ReportScheduleMetrics schedules={knownSchedules} runs={records} />}
      <div className="rk-two-panels">
        <DirectoryPanel
          title={historyMode ? 'Schedule queue' : 'Scheduled reports'}
          actions={
            historyMode ? (
              <span className="rk-history-queue-count">
                {!schedules.error && schedules.data
                  ? schedules.data.length +
                    (schedules.data.length === 1 ? ' schedule' : ' schedules')
                  : 'Count unavailable'}
              </span>
            ) : (
              <button type="button" onClick={() => setCreating(true)}>
                Create schedule
              </button>
            )
          }
        >
          <label className="rk-roster-search">
            <OpsArtwork workspace="home" name="roster-search" />
            <input
              type="search"
              aria-label="Find a schedule"
              placeholder="Find a schedule"
              value={query}
              onChange={(event) => enterQuery(event.target.value)}
            />
          </label>
          {historyMode && (
            <>
              <Pills
                items={['All', 'Issues'] as const}
                selected={issueOnly ? 'Issues' : 'All'}
                onSelect={(item) => setQueue('queue', item === 'Issues' ? 'issues' : '')}
                label="Filter schedule queue"
              />
              <select
                aria-label="Schedule order"
                value={order}
                onChange={(e) => setQueue('sort', e.target.value)}
              >
                <option value="">Default order</option>
                <option value="next">Next scheduled</option>
                <option value="name">Name</option>
              </select>
            </>
          )}
          <ReadState
            query={schedules}
            empty={schedules.data?.length === 0 ? 'No schedules yet.' : undefined}
          />
          {issueOnly && !records && <ReadState query={history} />}
          {issueOnly && records && (
            <p className="rk-directory-empty">Schedules with recorded delivery issues.</p>
          )}
          {!schedules.error &&
          (!issueOnly || records) &&
          filtered &&
          (schedules.data?.length ?? 0) > 0 &&
          !filtered.length ? (
            <p>No matching schedules.</p>
          ) : null}
          {!historyMode && schedules.error && schedules.data && schedules.data.length > 0 && (
            <p>Showing the last loaded schedules.</p>
          )}
          {filterable && (!issueOnly || records) && (
            <div className="rk-directory-list">
              {filtered?.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="rk-record"
                  aria-pressed={item.id === selectedId}
                  onClick={() => select(item.id)}
                >
                  <b>{item.name}</b>
                  <span>
                    {frequencyLabel[item.frequency]} · {item.localTime} GMT
                  </span>
                </button>
              ))}
            </div>
          )}
          {historyMode && (
            <footer className="rk-history-queue-footer">
              <button type="button" onClick={() => setCreating(true)}>
                Create schedule
              </button>
            </footer>
          )}
        </DirectoryPanel>
        {historyMode ? (
          <ReportRunHistory schedules={knownSchedules} history={history} />
        ) : selectedId ? (
          <ScheduleDetails key={selectedId} id={selectedId} />
        ) : (
          <DirectoryPanel title="Schedule detail">
            <p>Select a schedule to see its recipients and delivery history.</p>
          </DirectoryPanel>
        )}
      </div>
      {creating && (
        <CreateReportSchedule
          close={() => setCreating(false)}
          saved={schedules.retry}
          view={(id) => {
            setCreating(false);
            select(id);
          }}
        />
      )}
    </main>
  );
}
