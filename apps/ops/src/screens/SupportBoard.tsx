import { Button } from '@fluentui/react-components';
import { useState, type ReactNode } from 'react';
import type { components } from '../generated/api';
import {
  DirectoryPanel,
  DirectoryMap,
  Metrics,
  Pills,
  ReadState,
  Facts,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import { when } from '../components/Page';
type Incident = components['schemas']['OpsIncident'];
export function SupportMetrics({ count }: { count?: number }) {
  return (
    <Metrics
      workspace="support"
      items={[
        { label: 'Open cases', art: 'open-cases', value: count, note: 'Unresolved incident cases' },
        { label: 'First-response SLA', art: 'sla-met', note: 'Response target unavailable' },
        { label: 'Awaiting reply', art: 'awaiting-reply', note: 'Case replies unreported' },
        { label: 'Escalated', art: 'escalated', note: 'Escalation records unavailable' },
      ]}
    />
  );
}
export function SupportBoard({
  query,
  review,
  navigation,
}: {
  query: {
    data: { incidents: Incident[] } | null;
    loading: boolean;
    error: string;
    retry: () => void;
  };
  review: (i: Incident) => void;
  navigation: ReactNode;
}) {
  const [q, setSearch] = useDirectorySearch(),
    [filter, setFilter] = useState('All'),
    [id, setId] = useState(''),
    [tab, setTab] = useState('Overview');
  const needle = q.trim().toLowerCase(),
    rows = query.data?.incidents ?? [];
  const matched = rows.filter(
    (r) =>
      [r.id, r.driverName, r.category, r.note, r.vehicleId, r.tripId].some((v) =>
        v?.toLowerCase().includes(needle),
      ) &&
      (filter === 'All' ||
        (filter === 'Open' && r.status !== 'resolved') ||
        (filter === 'Closed' && r.status === 'resolved')),
  );
  const incident = matched.find((r) => r.id === id) ?? matched[0];
  return (
    <main className="rk-directory-page">
      <SupportMetrics
        count={query.data ? rows.filter((r) => r.status !== 'resolved').length : undefined}
      />
      <div className="rk-directory-board rk-support-board">
        <DirectoryPanel title="Support queue">
          <input
            type="search"
            aria-label="Find a case or person"
            placeholder="Find a case or person"
            value={q}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Pills
            items={['All', 'Open', 'Closed', 'Reviews']}
            label="Case filters"
            selected={filter}
            onSelect={setFilter}
          />
          <ReadState
            query={query}
            empty={
              !matched.length
                ? filter === 'Reviews'
                  ? 'Case reviews are unavailable.'
                  : 'No matching incident cases.'
                : undefined
            }
          />
          <div className="rk-directory-list">
            {matched.map((r) => (
              <button
                className="rk-record"
                aria-pressed={r.id === incident?.id}
                key={r.id}
                onClick={() => setId(r.id)}
              >
                <b>{r.category.replaceAll('_', ' ')}</b>
                <small>
                  {r.driverName} · {r.status}
                </small>
              </button>
            ))}
          </div>
          {navigation}
        </DirectoryPanel>
        <DirectoryMap
          title="Incident hotspots · live"
          markers={matched.flatMap((r) =>
            r.location
              ? [
                  {
                    ...r.location,
                    id: r.id,
                    label: r.category.replaceAll('_', ' '),
                    state: 'incident',
                  },
                ]
              : [],
          )}
          available={query.data !== null}
        />
        <DirectoryPanel
          title={incident ? incident.category.replaceAll('_', ' ') : 'Case inspector'}
        >
          <Pills
            label="Case inspector"
            items={['Overview', 'Timeline', 'Ownership', 'Conversation', 'Resolution']}
            selected={tab}
            onSelect={setTab}
          />
          {incident ? (
            <>
              <Facts
                rows={
                  tab === 'Timeline'
                    ? [
                        ['Reported', when(incident.createdAt)],
                        ['Handled', when(incident.handledAt)],
                      ]
                    : tab === 'Ownership'
                      ? [
                          ['Reported by', incident.driverName],
                          ['Handled by', incident.handledBy],
                        ]
                      : tab === 'Conversation'
                        ? [['Original report', incident.note]]
                        : tab === 'Resolution'
                          ? [
                              ['Status', incident.status],
                              ['Resolution', incident.resolution],
                            ]
                          : [
                              ['Reported by', incident.driverName],
                              ['Status', incident.status],
                              ['Incident', incident.note],
                              ['Vehicle', incident.vehicleId],
                            ]
                }
              />
              <div className="rk-actions">
                <Button onClick={() => review(incident)}>Open case</Button>
              </div>
            </>
          ) : (
            <p className="rk-directory-empty">Select a case to see its history and resolution.</p>
          )}
        </DirectoryPanel>
      </div>
    </main>
  );
}
