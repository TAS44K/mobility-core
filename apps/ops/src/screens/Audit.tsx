import { Button } from '@fluentui/react-components';
import { Link } from 'react-router-dom';
import {
  DirectoryPanel,
  Metrics,
  Pills,
  Facts,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import { readPages } from '../api/read-pages';
import { useState } from 'react';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { Empty, ErrorState, LoadingRows, Page, Panel, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';

type AuditEvent = components['schemas']['OpsAuditEvent'];
type AuditPage = { items: AuditEvent[]; nextCursor: string | null };
type AuditFilters = {
  actorId: string;
  action: string;
  targetId: string;
  fromDate: string;
  toDate: string;
};
const emptyFilters: AuditFilters = {
  actorId: '',
  action: '',
  targetId: '',
  fromDate: '',
  toDate: '',
};

export function Audit() {
  const { session, account } = useAuth();
  const [search, setSearch] = useDirectorySearch(),
    [tab, setTab] = useState('Audit activity'),
    [event, setEvent] = useState<AuditEvent | null>(null),
    [exportError, setExportError] = useState(''),
    [exporting, setExporting] = useState(false);

  const [area, setArea] = useState('');
  const [draft, setDraft] = useState<AuditFilters>(emptyFilters);
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters);
  const [cursor, setCursor] = useState<string | undefined>();
  const [history, setHistory] = useState<(string | undefined)[]>([]);
  const query = useQuery<AuditPage>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/audit-events', {
        params: {
          query: {
            limit: 50,
            ...(area ? { area } : {}),
            ...(cursor ? { cursor } : {}),
            ...(filters.actorId ? { actorId: filters.actorId } : {}),
            ...(filters.action ? { action: filters.action } : {}),
            ...(filters.targetId ? { targetId: filters.targetId } : {}),
            ...(filters.fromDate ? { fromDate: filters.fromDate } : {}),
            ...(filters.toDate ? { toDate: filters.toDate } : {}),
          },
          header: opsHeaders,
        },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return { items: response.data.data, nextCursor: response.data.page.nextCursor ?? null };
    },
    [session, area, filters, cursor],
  );
  const items = query.data?.items ?? [],
    actors = new Map(items.map((e) => [e.actorId, e.actorName]));
  const people = [...actors].filter(([, name]) =>
    name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  function reset() {
    setFilters(emptyFilters);
    setDraft(emptyFilters);
    setArea('');
    setHistory([]);
    setCursor(undefined);
    setEvent(null);
  }
  async function exportRows() {
    setExportError('');
    setExporting(true);
    try {
      const exported: AuditEvent[] = [];
      for await (const rows of readPages<AuditEvent>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/audit-events', {
          params: {
            header: opsHeaders,
            query: {
              area: (area as AuditEvent['area']) || undefined,
              action: filters.action || undefined,
              actorId: filters.actorId || undefined,
              targetId: filters.targetId || undefined,
              fromDate: filters.fromDate || undefined,
              toDate: filters.toDate || undefined,
              cursor,
              limit: 200,
            },
          },
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        exported.push(...rows);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'trotxi-audit.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Audit export failed.');
    } finally {
      setExporting(false);
    }
  }
  return (
    <main className="rk-directory-page">
      <Metrics
        workspace="audit"
        items={[
          {
            label: 'Pending access reviews',
            art: 'pending-access-reviews',
            note: 'Access reviews unreported',
          },
          { label: 'Privileged users', art: 'privileged-users', note: 'Elevated directory' },
          {
            label: 'Audit events',
            art: 'audit-events',
            value:
              query.data && !query.data.nextCursor && !history.length ? items.length : undefined,
            note: 'Events matching the current filters',
          },
          { label: 'Flagged events', art: 'flagged-events', note: 'Review flags unreported' },
        ]}
      />
      <div className="rk-two-panels">
        <DirectoryPanel title="People with activity">
          <input
            type="search"
            aria-label="Find a person"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a person"
          />
          <div className="rk-directory-list">
            {people.map(([id, name]) => (
              <button
                className="rk-record"
                key={id}
                aria-pressed={filters.actorId === id}
                onClick={() => {
                  setFilters({ ...filters, actorId: id });
                  setDraft({ ...draft, actorId: id });
                  setHistory([]);
                  setCursor(undefined);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <Button onClick={reset}>Show all activity</Button>
        </DirectoryPanel>
        <DirectoryPanel
          title="Audit activity"
          subtitle="Activity and access history across your organisation"
        >
          <Pills
            items={['Audit activity', 'Access reviews', 'Flagged events', 'Privileged users']}
            label="Audit views"
            selected={tab}
            onSelect={setTab}
          />
          {tab === 'Privileged users' ? (
            <>
              {account?.isSuperadmin ? (
                <Link to="/team">Manage roles and privileged users</Link>
              ) : (
                <p>Superadmin access is required to manage elevated accounts.</p>
              )}
            </>
          ) : tab !== 'Audit activity' ? (
            <p className="rk-directory-empty">
              {tab === 'Access reviews'
                ? 'An access-review register is unavailable.'
                : 'Event classification is unavailable.'}
            </p>
          ) : (
            <>
              <div className="rk-actions">
                <Button
                  onClick={() => {
                    const d = new Date().toISOString().slice(0, 10);
                    setFilters({ ...filters, fromDate: d, toDate: d });
                    setDraft({ ...draft, fromDate: d, toDate: d });
                    setCursor(undefined);
                    setHistory([]);
                  }}
                >
                  Today
                </Button>
                <Button onClick={reset}>Full history</Button>
                <Button onClick={reset}>Clear filters</Button>
                <Button disabled={!query.data || exporting} onClick={() => void exportRows()}>
                  Export audit
                </Button>
              </div>
              {exportError && <p role="alert">{exportError}</p>}
              <div>
                <div className="filter-bar">
                  <label>
                    Area
                    <select
                      value={area}
                      onChange={(event) => {
                        setArea(event.target.value);
                        setCursor(undefined);
                        setHistory([]);
                      }}
                    >
                      <option value="">All activity</option>
                      {[
                        'catalog',
                        'trip',
                        'schedule',
                        'fleet',
                        'driver',
                        'membership',
                        'standby',
                        'communications',
                        'boarding',
                        'pricing',
                        'configuration',
                        'security',
                        'payments',
                        'gps',
                        'maintenance',
                      ].map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <details className="audit-search">
                  <summary>Find a specific event</summary>
                  <form
                    className="filter-bar"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setFilters(draft);
                      setCursor(undefined);
                      setHistory([]);
                    }}
                  >
                    <label>
                      Operator ID
                      <input
                        value={draft.actorId}
                        onChange={(event) =>
                          setDraft({ ...draft, actorId: event.target.value.trim() })
                        }
                        placeholder="UUID"
                      />
                    </label>
                    <label>
                      Action
                      <input
                        value={draft.action}
                        onChange={(event) => setDraft({ ...draft, action: event.target.value })}
                        placeholder="Exact action"
                      />
                    </label>
                    <label>
                      Target ID
                      <input
                        value={draft.targetId}
                        onChange={(event) =>
                          setDraft({ ...draft, targetId: event.target.value.trim() })
                        }
                        placeholder="Resource ID"
                      />
                    </label>
                    <label>
                      From (UTC)
                      <input
                        type="date"
                        value={draft.fromDate}
                        onChange={(event) => setDraft({ ...draft, fromDate: event.target.value })}
                      />
                    </label>
                    <label>
                      To (UTC)
                      <input
                        type="date"
                        value={draft.toDate}
                        onChange={(event) => setDraft({ ...draft, toDate: event.target.value })}
                      />
                    </label>
                    <button type="submit">Search</button>
                  </form>
                </details>
                {query.error && <ErrorState message={query.error} retry={query.retry} />}
                <Panel title="Recent changes">
                  {query.loading ? (
                    <LoadingRows />
                  ) : query.error && !query.data ? null : !query.data?.items.length ? (
                    <Empty>No audited changes match this view.</Empty>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Area</th>
                          <th>Action</th>
                          <th>Actor</th>
                          <th>Target</th>
                          <th>Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {query.data.items.map((row) => (
                          <tr key={row.id}>
                            <td>{when(row.occurredAt)}</td>
                            <td>
                              <StatusBadge value={row.area} />
                            </td>
                            <td>{row.action.replaceAll('_', ' ')}</td>
                            <td>
                              <strong>{row.actorName}</strong>
                            </td>
                            <td className="mono">
                              {row.targetId.length > 18
                                ? `${row.targetId.slice(0, 14)}…`
                                : row.targetId}
                            </td>
                            <td>{row.reason ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {(history.length > 0 || query.data?.nextCursor) && (
                    <div className="filter-bar">
                      <button
                        type="button"
                        disabled={!history.length || query.loading}
                        onClick={() => {
                          const previous = history.at(-1);
                          setHistory(history.slice(0, -1));
                          setCursor(previous);
                        }}
                      >
                        Newer
                      </button>
                      <button
                        type="button"
                        disabled={!query.data?.nextCursor || query.loading}
                        onClick={() => {
                          setHistory([...history, cursor]);
                          setCursor(query.data!.nextCursor!);
                        }}
                      >
                        Older
                      </button>
                    </div>
                  )}
                </Panel>
                {event && (
                  <section aria-label="Event record">
                    <h3>Event record</h3>
                    <Facts
                      rows={[
                        ['Action', event.action],
                        ['Actor', event.actorName],
                        ['Target', event.targetId],
                        ['Occurred', when(event.occurredAt)],
                        ['Reason', event.reason],
                      ]}
                    />
                    <Button onClick={() => setEvent(null)}>Close record</Button>
                  </section>
                )}
              </div>
            </>
          )}
        </DirectoryPanel>
      </div>
    </main>
  );
}
