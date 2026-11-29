import { useState } from 'react';
import { Button } from '@fluentui/react-components';
import { Link } from 'react-router-dom';
import {
  DirectoryPanel,
  DirectoryMap,
  Metrics,
  Pills,
  ReadState,
  Facts,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import { projectedRuns, useDirectoryActivity } from './directory-activity';
import type { components } from '../generated/api';
type S = components['schemas'];
type Catalogue = {
  routes: S['Route'][];
  stops: S['Stop'][];
  patterns: S['Pattern'][];
  schedules: S['Schedule'][];
};
export function RouteDirectory({
  query,
  add,
}: {
  query: { data: Catalogue | null; loading: boolean; error: string; retry: () => void };
  add: () => void;
}) {
  const [search, setSearch] = useDirectorySearch(),
    [selected, setSelected] = useState(''),
    [filter, setFilter] = useState('All'),
    [tab, setTab] = useState('Overview');
  const activity = useDirectoryActivity(),
    runs = activity.data ?? [],
    catalog = query.data,
    needle = search.trim().toLowerCase();
  const routeByPattern = new Map(catalog?.patterns.map((p) => [p.id, p.routeId]));
  const running = (id: string) => runs.filter((r) => routeByPattern.get(r.patternId) === id);
  const rows = (catalog?.routes ?? []).filter((route) => {
    const service = running(route.id);
    return (
      [route.name, route.description, ...service.map((r) => r.vehiclePlate)].some((x) =>
        x?.toLowerCase().includes(needle),
      ) &&
      (filter === 'All' ||
        (filter === 'Live' && service.some((r) => r.status === 'active')) ||
        (filter === 'Scheduled' && service.some((r) => r.status === 'scheduled')))
    );
  });
  const route = rows.find((r) => r.id === selected) ?? rows[0],
    services = route ? running(route.id) : [],
    patterns = catalog?.patterns.filter((p) => p.routeId === route?.id) ?? [],
    sche = catalog?.schedules.filter((s) => patterns.some((p) => p.id === s.patternId)) ?? [];
  const link = (step: string) =>
    '/network?step=' + step + (route ? '&route=' + encodeURIComponent(route.id) : '');
  return (
    <main className="rk-directory-page">
      <Metrics
        workspace="network"
        items={[
          {
            label: 'Routes today',
            art: 'routes-today',
            value:
              catalog && activity.data
                ? new Set(
                    runs
                      .filter((r) => r.status !== 'cancelled')
                      .map((r) => routeByPattern.get(r.patternId))
                      .filter(Boolean),
                  ).size
                : null,
            note: 'Routes with scheduled service',
          },
          {
            label: 'Stops covered',
            art: 'stops-covered',
            note: 'Service stop coverage unreported',
          },
          { label: 'On-time routes', art: 'on-time-routes', note: 'Arrival target unavailable' },
          {
            label: 'Needs attention',
            art: 'needs-attention',
            value:
              catalog && activity.data
                ? new Set(
                    runs
                      .filter(
                        (r) =>
                          r.status !== 'cancelled' &&
                          r.status !== 'completed' &&
                          (!r.driverId || !r.vehicleId || r.badge === 'stale_gps'),
                      )
                      .map((r) => routeByPattern.get(r.patternId))
                      .filter(Boolean),
                  ).size
                : null,
            note: 'Assignment or tracking exceptions',
          },
        ]}
      />
      <div className="rk-directory-board">
        <DirectoryPanel title="Route directory" actions={<Button onClick={add}>Add route</Button>}>
          <input
            type="search"
            placeholder="Find a route or vehicle"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Find a route or vehicle"
          />
          <Pills
            label="Route filters"
            items={['All', 'Live', 'Delayed', 'Scheduled']}
            selected={filter}
            onSelect={setFilter}
          />
          <ReadState
            query={query}
            empty={
              !rows.length
                ? filter === 'Delayed'
                  ? 'Arrival delay data is unavailable.'
                  : 'No matching routes.'
                : undefined
            }
          />
          <div className="rk-directory-list">
            {rows.map((r) => (
              <button
                className="rk-record"
                aria-pressed={r.id === route?.id}
                key={r.id}
                onClick={() => setSelected(r.id)}
              >
                <b>{r.name}</b>
                <small>{r.archived ? 'Archived' : r.description || 'Route details'}</small>
              </button>
            ))}
          </div>
          <div className="rk-actions">
            <Link to={link('routes')}>Route setup</Link>
            <Link to={link('stops')}>Stop library</Link>
          </div>
        </DirectoryPanel>
        <DirectoryMap
          title="Route operations map"
          markers={projectedRuns(route ? services : runs)}
          available={!!activity.data}
        />
        <DirectoryPanel title={route?.name ?? 'Route inspector'}>
          <Pills
            label="Route inspector"
            items={['Overview', 'Stops', 'Schedule', 'Vehicles', 'Alerts']}
            selected={tab}
            onSelect={setTab}
          />
          {route ? (
            <>
              <Facts
                rows={
                  tab === 'Overview'
                    ? [
                        ['Route', route.name],
                        ['Directional patterns', patterns.length],
                      ]
                    : tab === 'Schedule'
                      ? [
                          ['Recurring departures', sche.length],
                          ['Runs today', activity.data ? services.length : null],
                        ]
                      : tab === 'Vehicles'
                        ? [
                            [
                              'Assigned vehicles',
                              activity.data
                                ? new Set(services.map((s) => s.vehicleId).filter(Boolean)).size
                                : null,
                            ],
                          ]
                        : tab === 'Alerts'
                          ? [
                              [
                                'Missing assignment',
                                activity.data
                                  ? services.filter(
                                      (s) =>
                                        s.status === 'scheduled' && (!s.driverId || !s.vehicleId),
                                    ).length
                                  : null,
                              ],
                            ]
                          : [
                              [
                                'Published directions',
                                patterns.filter((p) => p.publishedVersionId).length,
                              ],
                            ]
                }
              />
              <div className="rk-actions">
                <Link to={link('patterns')}>View stops</Link>
                <Link to={link('routes')}>Open route console</Link>
                <Link to={link('schedules')}>Schedule</Link>
              </div>
            </>
          ) : (
            <p className="rk-directory-empty">
              Select a route to view its stops, schedule and vehicles.
            </p>
          )}
        </DirectoryPanel>
      </div>
    </main>
  );
}
