import { OpsArtwork } from '../components/OpsArtwork';
import { Button } from '@fluentui/react-components';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FleetCompanyList } from './FleetCompanyProfile';
import {
  DirectoryPanel,
  DirectoryMap,
  Metrics,
  Pills,
  ReadState,
  Facts,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { projectedRuns, useDirectoryActivity } from './directory-activity';
type Driver = components['schemas']['Driver'];
type Vehicle = components['schemas']['Vehicle'];
type Registry = { drivers: Driver[]; vehicles: Vehicle[] };
type Props = {
  view: 'drivers' | 'vehicles';
  query: { data: Registry | null; loading: boolean; error: string; retry: () => void };
  add: () => void;
  manageDriver: (d: Driver) => void;
  manageVehicle: (v: Vehicle) => void;
};
export function FleetDirectory({ view, query, add, manageDriver, manageVehicle }: Props) {
  const [search, setSearch] = useDirectorySearch(),
    [selection, setSelection] = useState(''),
    [filter, setFilter] = useState('All');
  const [params, setParams] = useSearchParams();
  const group =
    params.get('group') === 'operators'
      ? 'By operator'
      : params.get('group') === 'vehicles'
        ? 'All vehicles'
        : 'By route';
  const [inspect, setInspect] = useState('Overview'),
    [routeGroup, setRouteGroup] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const activity = useDirectoryActivity(),
    runs = activity.data ?? [],
    needle = search.trim().toLowerCase();
  const allDrivers = query.data?.drivers ?? [],
    allVehicles = query.data?.vehicles ?? [];
  const activeDrivers = allDrivers.filter((d) => !d.archived);
  const availabilityKnown = activeDrivers.every((d) => d.availableNow != null);
  const isAssigned = (id: string) =>
    runs.some((r) => r.driverId === id && ['scheduled', 'active'].includes(r.status));
  const searchDriver = (d: Driver) =>
    [
      d.name,
      d.id,
      d.email,
      d.phone,
      d.licenseNumber,
      d.fleetOperator?.name,
      ...runs.filter((r) => r.driverId === d.id).map((r) => r.routeName),
    ].some((x) => x?.toLowerCase().includes(needle));
  const drivers = allDrivers.filter(
    (d) =>
      searchDriver(d) &&
      (filter === 'All' ||
        (filter === 'Available' && !d.archived && d.availableNow === true) ||
        (filter === 'Assigned' && isAssigned(d.id)) ||
        (filter === 'Attention' && !d.archived && (!d.licenseNumber || !d.credential))),
  );
  const noMatches = Boolean(
    needle && query.data && activity.data && !drivers.length && filter !== 'Available',
  );
  const current = drivers.find((d) => d.id === selection) ?? drivers[0];
  const assigned = runs.filter((r) => r.driverId === current?.id);
  const vehicles = allVehicles.filter((v) =>
    [
      v.plate,
      v.label,
      v.make,
      ...runs.filter((r) => r.vehicleId === v.id).flatMap((r) => [r.driverName, r.routeName]),
    ].some((x) => x?.toLowerCase().includes(needle)),
  );
  const directoryGroups = new Map<string, Vehicle[]>();
  if (activity.data)
    for (const v of vehicles) {
      const names = new Set(
        runs
          .filter((r) => r.vehicleId === v.id && r.status !== 'cancelled')
          .map((r) => r.routeName ?? 'Route name unavailable'),
      );
      if (!names.size) names.add('No assigned route today');
      for (const g of names) directoryGroups.set(g, [...(directoryGroups.get(g) ?? []), v]);
    }
  const isDrivers = view === 'drivers';
  const cards = isDrivers
    ? [
        {
          label: 'Active drivers',
          art: 'active-drivers',
          value: query.data ? activeDrivers.length : undefined,
          note: 'Operating driver records',
        },
        {
          label: 'Available now',
          art: 'available-now',
          value:
            query.data && availabilityKnown
              ? activeDrivers.filter((d) => d.availableNow).length
              : undefined,
          note:
            query.data && !availabilityKnown
              ? 'Availability partially reported'
              : 'Confirmed availability windows',
        },
        {
          label: 'Driver compliance',
          art: 'driver-compliance',
          note: 'Verified checks unavailable',
        },
        {
          label: 'Needs attention',
          art: 'needs-attention',
          value: query.data
            ? activeDrivers.filter((d) => !d.credential || !d.licenseNumber).length
            : undefined,
          note: 'Missing licence or credentials',
        },
      ]
    : [
        {
          label: 'Fleet size',
          art: 'fleet-size',
          value: query.data ? allVehicles.filter((v) => !v.archived).length : undefined,
          note: 'Operating vehicles',
        },
        { label: 'Available now', art: 'available-now', note: 'Availability unreported' },
        { label: 'Fleet health', art: 'fleet-health', note: 'Inspection records unavailable' },
        {
          label: 'Maintenance due',
          art: 'maintenance-due',
          note: 'Maintenance records unavailable',
        },
      ];
  return (
    <main className="rk-directory-page">
      <Metrics workspace={isDrivers ? 'drivers' : 'fleet'} items={cards} />
      {isDrivers ? (
        <div
          className={
            'rk-directory-board' + (expanded && !noMatches ? ' rk-expanded-directory-map' : '')
          }
        >
          <DirectoryPanel title="Driver roster" actions={<Button onClick={add}>Add driver</Button>}>
            <input
              type="search"
              aria-label="Find a driver"
              placeholder="Find a driver, operator, ID or route"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Pills
              items={['All', 'Available', 'Assigned', 'Attention']}
              selected={filter}
              onSelect={setFilter}
              label="Driver filters"
            />
            <ReadState
              query={query}
              empty={
                !drivers.length
                  ? filter === 'Available'
                    ? availabilityKnown
                      ? 'No confirmed available drivers match.'
                      : 'Shift availability is incomplete.'
                    : noMatches
                      ? '0 matching drivers'
                      : needle && !activity.data
                        ? 'Route assignment results are unavailable.'
                        : 'No matching drivers.'
                  : undefined
              }
            />
            <div className="rk-directory-list">
              {drivers.map((d) => (
                <button
                  key={d.id}
                  className="rk-record"
                  aria-pressed={d.id === current?.id}
                  onClick={() => setSelection(d.id)}
                >
                  <b>{d.name}</b>
                  <small>
                    {d.archived
                      ? 'Archived'
                      : isAssigned(d.id)
                        ? 'Assigned today'
                        : 'Operating driver'}
                  </small>
                </button>
              ))}
            </div>
            <div className="rk-actions">
              <Link to="/fleet">Vehicle directory</Link>
            </div>
          </DirectoryPanel>
          {noMatches ? (
            <section className="rk-search-empty" aria-label="Driver search results">
              <h2>No matching drivers</h2>
              <p>No drivers match “{search.trim()}”. Try another driver, operator, ID or route.</p>
              <button type="button" onClick={() => setSearch('')}>
                Clear search
              </button>
            </section>
          ) : (
            <>
              <DirectoryMap
                title="Driver coverage · live"
                expand={{ active: expanded, toggle: () => setExpanded(!expanded) }}
                markers={projectedRuns(!expanded && current ? assigned : runs)}
                available={activity.data !== null}
              />
              <DirectoryPanel
                title={current?.name ?? 'Driver inspector'}
                className="rk-person-summary"
                actions={
                  <Pills
                    items={['Overview', 'Schedule', 'Performance', 'Compliance', 'Comms']}
                    selected={inspect}
                    onSelect={setInspect}
                    label="Driver inspector"
                  />
                }
              >
                {current ? (
                  <>
                    <Facts
                      rows={
                        inspect === 'Overview'
                          ? [
                              ['Driver', current.name],
                              ['Fleet operator', current.fleetOperator?.name ?? 'Unknown'],
                              ['Licence', current.licenseNumber],
                            ]
                          : inspect === 'Compliance'
                            ? [
                                ['Licence on file', current.licenseNumber],
                                ['App credentials', current.credential ? 'Issued' : 'Not issued'],
                              ]
                            : inspect === 'Comms'
                              ? [
                                  ['Phone', current.phone],
                                  ['Email', current.email],
                                ]
                              : inspect === 'Schedule'
                                ? [
                                    [
                                      'Assigned departures today',
                                      activity.data ? assigned.length : null,
                                    ],
                                    [
                                      'Routes',
                                      [
                                        ...new Set(
                                          assigned.map((r) => r.routeName).filter(Boolean),
                                        ),
                                      ].join(', ') || null,
                                    ],
                                  ]
                                : [
                                    [
                                      'Completed trips today',
                                      activity.data
                                        ? assigned.filter((r) => r.status === 'completed').length
                                        : null,
                                    ],
                                  ]
                      }
                    />
                    <div className="rk-actions">
                      {current.phone && <a href={'tel:' + current.phone}>Call driver</a>}
                      {current.email && <a href={'mailto:' + current.email}>Email driver</a>}
                      <Button onClick={() => manageDriver(current)}>Open driver profile</Button>
                      <Link to={'/trips?search=' + encodeURIComponent(current.name)}>
                        Dispatch assignments
                      </Link>
                    </div>
                  </>
                ) : (
                  <p className="rk-directory-empty">
                    Select a driver to inspect their assignment and readiness.
                  </p>
                )}
              </DirectoryPanel>
            </>
          )}
        </div>
      ) : (
        <DirectoryPanel
          title="Fleet overview"
          className="rk-fleet-overview"
          actions={
            <div className="rk-actions">
              <Link to="/network?step=routes">Add route</Link>
              <Button onClick={add}>Add vehicle</Button>
            </div>
          }
        >
          <Pills
            items={['By route', 'By operator', 'All vehicles']}
            selected={group}
            label="Fleet grouping"
            onSelect={(g) => {
              const next = new URLSearchParams(params);
              if (g === 'By route') next.delete('group');
              else next.set('group', g === 'By operator' ? 'operators' : 'vehicles');
              setParams(next);
              setRouteGroup(null);
            }}
          />
          <input
            type="search"
            aria-label={group === 'By operator' ? 'Find a fleet operator' : 'Find a vehicle'}
            placeholder={
              group === 'By operator'
                ? 'Search operator name or region'
                : 'Search vehicles, plates, routes or drivers'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {group !== 'By operator' && <ReadState query={query} />}
          {group === 'By route' && <ReadState query={activity} />}
          {group === 'By operator' ? (
            <FleetCompanyList search={search} />
          ) : (
            <div className="rk-vehicle-grid">
              {group === 'By route' && routeGroup === null
                ? [...directoryGroups].map(([name, list]) => (
                    <article key={name}>
                      <OpsArtwork
                        name="journey-line"
                        workspace="fleet"
                        className="rk-fleet-journey"
                      />
                      <h3>{name}</h3>
                      <p>
                        {list.length} {list.length === 1 ? 'vehicle' : 'vehicles'}
                      </p>
                      <Button onClick={() => setRouteGroup(name)}>View vehicles</Button>
                    </article>
                  ))
                : (routeGroup === null ? vehicles : (directoryGroups.get(routeGroup) ?? [])).map(
                    (v) => (
                      <article key={v.id}>
                        <h3>{v.plate}</h3>
                        <p>
                          {v.label} · {v.capacity} seats · {v.archived ? 'Archived' : 'Operating'}
                        </p>
                        <Button onClick={() => manageVehicle(v)}>Manage vehicle</Button>
                      </article>
                    ),
                  )}
            </div>
          )}
          {query.data && group === 'All vehicles' && !vehicles.length && (
            <p className="rk-directory-empty">No matching vehicles.</p>
          )}
          <div className="rk-actions">
            {routeGroup !== null && (
              <Button onClick={() => setRouteGroup(null)}>Back to routes</Button>
            )}
            <Link to="/drivers">Driver directory</Link>
          </div>
        </DirectoryPanel>
      )}
    </main>
  );
}
