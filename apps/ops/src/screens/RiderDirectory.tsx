import { useState } from 'react';
import { Button } from '@fluentui/react-components';
import { Link } from 'react-router-dom';
import type { components } from '../generated/api';
import {
  DirectoryPanel,
  DirectoryMap,
  Metrics,
  Pills,
  ReadState,
  Facts,
} from '../components/WorkspaceDirectory';
import { money } from '../components/Page';
import { useDirectoryActivity, projectedRuns } from './directory-activity';
type Rider = components['schemas']['OpsRider'];
type Summary = components['schemas']['OpsRiderSummary'];
export function RiderMetrics({ summary }: { summary: Summary | null }) {
  return (
    <Metrics
      workspace="riders"
      items={[
        {
          label: 'Active riders',
          art: 'active-riders',
          value: summary?.enabledAccounts,
          note: 'Enabled commuter accounts',
        },
        {
          label: 'Active subscriptions',
          art: 'active-subscriptions',
          value: summary?.active,
          note: 'Current unpaused plans',
        },
        {
          label: 'Waitlisted riders',
          art: 'waitlisted-riders',
          value: summary?.waitingRiders,
          note: 'People awaiting a place',
        },
        {
          label: 'Needs attention',
          art: 'needs-attention',
          note: 'Case and payment links unavailable',
        },
      ]}
    />
  );
}
export function RiderDirectory({
  query,
  summary,
  search,
  setSearch,
  manage,
  previous,
  next,
  hasPrev,
  hasNext,
}: {
  query: {
    data: components['schemas']['OpsRiderPage'] | null;
    error: string;
    loading: boolean;
    retry: () => void;
  };
  summary: Summary | null;
  search: string;
  setSearch: (s: string) => void;
  manage: (r: Rider) => void;
  previous: () => void;
  next: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}) {
  const [filter, setFilter] = useState('All'),
    [sort, setSort] = useState('Directory order'),
    [selected, setSelected] = useState(''),
    [tab, setTab] = useState('Overview');
  const activity = useDirectoryActivity();
  const rows = [...(query.data?.data ?? [])].filter(
    (r) => filter === 'All' || r.status === filter.toLowerCase(),
  );
  if (sort === 'Name') rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
  else if (sort === 'Route')
    rows.sort((a, b) => (a.routeName ?? '').localeCompare(b.routeName ?? ''));
  const rider = rows.find((r) => r.id === selected) ?? rows[0],
    runs = rider?.routeName
      ? (activity.data ?? []).filter((r) => r.routeName === rider.routeName)
      : [];
  return (
    <main className="rk-directory-page">
      <RiderMetrics summary={summary} />
      <div className="rk-directory-board">
        <DirectoryPanel title="Rider directory">
          <input
            type="text"
            aria-label="Search riders"
            placeholder="Find a rider or route"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="rk-actions">
            <Pills
              label="Rider filters"
              items={['All', 'Active', 'Paused']}
              selected={filter}
              onSelect={setFilter}
            />
            <Link to="/support">Support</Link>
            <Link to="/standby">Waitlist</Link>
          </div>
          <label>
            Sort{' '}
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {['Directory order', 'Name', 'Route'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <ReadState
            query={query}
            empty={!rows.length ? 'No matching riders on this page.' : undefined}
          />
          <div className="rk-directory-list">
            {rows.map((r) => (
              <button
                className="rk-record"
                aria-pressed={r.id === rider?.id}
                key={r.id}
                onClick={() => setSelected(r.id)}
              >
                <b>{r.displayName}</b>
                <small>{[r.routeName, r.status].filter(Boolean).join(' · ')}</small>
              </button>
            ))}
          </div>
          {(hasPrev || hasNext) && (
            <div className="rk-actions">
              <Button onClick={previous} disabled={!hasPrev}>
                Previous page
              </Button>
              <Button disabled={!hasNext} onClick={next}>
                Next page
              </Button>
            </div>
          )}
        </DirectoryPanel>
        <DirectoryMap
          title="Rider route map"
          available={!!activity.data && !!rider?.routeName}
          markers={projectedRuns(runs)}
        />
        <DirectoryPanel title={rider?.displayName ?? 'Rider inspector'}>
          <Pills
            items={['Overview', 'Subscription', 'Ride credit', 'Contact']}
            selected={tab}
            onSelect={setTab}
            label="Rider inspector"
          />
          {rider ? (
            <>
              <Facts
                rows={
                  tab === 'Overview'
                    ? [
                        ['Route', rider.routeName],
                        ['Account role', rider.role],
                      ]
                    : tab === 'Subscription'
                      ? [
                          ['Plan', rider.plan],
                          ['Status', rider.status],
                        ]
                      : tab === 'Ride credit'
                        ? [
                            ['Available credit', money(rider.availableCredit)],
                            ['Rides left', rider.ridesLeft],
                          ]
                        : [
                            ['Email', rider.email],
                            ['Phone', rider.phone],
                          ]
                }
              />
              <div className="rk-actions">
                <Button onClick={() => manage(rider)}>Open rider profile</Button>
                <Link to="/payments">Financial accounts</Link>
              </div>
            </>
          ) : (
            <p className="rk-directory-empty">
              Select a rider to inspect their account and commute plan.
            </p>
          )}
        </DirectoryPanel>
      </div>
    </main>
  );
}
