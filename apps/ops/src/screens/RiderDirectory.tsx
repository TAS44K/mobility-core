import { useState } from 'react';
import { Button } from '@fluentui/react-components';
import { Link, useNavigate } from 'react-router-dom';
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
export function RiderMetrics({
  summary,
  openWaitlist,
}: {
  summary: Summary | null;
  openWaitlist?: () => void;
}) {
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
          note: openWaitlist ? 'Open waitlist & offers' : 'People awaiting a place',
          onActivate: openWaitlist,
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
  order,
  setOrder,
  filter,
  setFilter,
  route,
  setRoute,
  routes,
}: {
  order: 'oldest' | 'name' | 'route';
  setOrder: (order: 'oldest' | 'name' | 'route') => void;
  filter: 'All' | 'Active' | 'Paused';
  setFilter: (filter: 'All' | 'Active' | 'Paused') => void;
  route: string;
  setRoute: (route: string) => void;
  routes: components['schemas']['Route'][];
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
  const [selected, setSelected] = useState(''),
    [tab, setTab] = useState('Overview');
  const navigate = useNavigate();
  const activity = useDirectoryActivity();
  const rows = query.data?.data ?? [];
  const rider = rows.find((r) => r.id === selected) ?? rows[0],
    runs = rider?.routeName
      ? (activity.data ?? []).filter((r) => r.routeName === rider.routeName)
      : [];
  return (
    <main className="rk-directory-page">
      <RiderMetrics summary={summary} openWaitlist={() => navigate('/standby')} />
      <div className="rk-directory-board">
        <DirectoryPanel title="Rider directory" className="rk-scroll-panel">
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
              items={['All', 'Active', 'Paused'] as const}
              selected={filter}
              onSelect={setFilter}
            />
            <Link to="/support">Support</Link>
            <Link to="/standby" className="rk-waitlist-link">
              Waitlist &amp; offers
            </Link>
          </div>
          <div className="rk-directory-filters">
            <label>
              Route
              <select value={route} onChange={(e) => setRoute(e.target.value)}>
                <option value="">All routes</option>
                {routes.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Sort
              <select value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A–Z</option>
                <option value="route">Route A–Z</option>
              </select>
            </label>
          </div>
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
          title="Rider demand · live"
          available={!!activity.data && !!rider?.routeName}
          markers={projectedRuns(runs)}
        />
        <DirectoryPanel
          title={rider?.displayName ?? 'Rider inspector'}
          className="rk-person-summary"
          actions={
            <Pills
              items={['Overview', 'Subscription', 'Ride credit', 'Contact']}
              selected={tab}
              onSelect={setTab}
              label="Rider inspector"
            />
          }
        >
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
