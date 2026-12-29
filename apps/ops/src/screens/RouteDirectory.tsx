import { PublishedRouteMap } from './PublishedRouteMap';
import { RouteStopsDrawer } from './RouteStopsDrawer';
import { OpsArtwork } from '../components/OpsArtwork';
import { arrivalHealth, capacityStatus, vehicleFacts } from './route-coverage';
import { readPages } from '../api/read-pages';
import { timetableFacts } from './route-timetable';
import { useMemo, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { RouteDraftNotice } from './RouteDraftNotice';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  DirectoryPanel,
  Metrics,
  Pills,
  ReadState,
  Facts,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import { projectedRuns, useDirectoryActivity } from './directory-activity';
import type { components } from '../generated/api';
type S = components['schemas'];
type Catalogue = {
  routes: S['Route'][];
  stops: S['Stop'][];
  patterns: S['Pattern'][];
  schedules: S['Schedule'][];
};
const inspectorTabs = ['Overview', 'Stops', 'Schedule', 'Vehicles', 'Alerts'];

export function RouteDirectory({
  query,
  add,
  edit,
}: {
  query: { data: Catalogue | null; loading: boolean; error: string; retry: () => void };
  add?: (source: S['Route'] | null) => void;
  edit?: (route: S['Route']) => void;
}) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [contactOpen, setContactOpen] = useState(false);
  const day = new Date().toISOString().slice(0, 10);
  const serviceDay = useQuery<S['OpsRouteServiceDay']>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/network/service-day', {
        params: { header: opsHeaders, query: { date: day } },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session, day],
  );
  const [search, setSearch] = useDirectorySearch();
  const selected = params.get('route') ?? '';
  const filter = params.get('filter') ?? 'All';
  const tab =
    inspectorTabs.find((item) => item.toLowerCase() === params.get('inspector')) ?? 'Overview';
  const select = (key: string, value: string) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };
  const activity = useDirectoryActivity(),
    runs = activity.data ?? [],
    catalog = query.data,
    needle = search.trim().toLowerCase();
  const routeByPattern = new Map(catalog?.patterns.map((p) => [p.id, p.routeId]));
  const evidence = serviceDay.data?.date === day ? serviceDay.data : null;
  const byRoute = new Map(evidence?.routes.map((row) => [row.routeId, row]));
  const stopNames = new Map(catalog?.stops.map((stop) => [stop.id, stop.name]));
  const measuredRoutes = evidence?.routes.filter(
    (row) => row.completed > 0 && row.measuredArrivals === row.completed,
  );
  const onTimeRoutes = measuredRoutes?.filter((row) => row.onTimeArrivals === row.completed).length;
  const running = (id: string) => runs.filter((r) => routeByPattern.get(r.patternId) === id);
  const rows = (catalog?.routes ?? []).filter((route) => {
    const service = running(route.id);
    const daily = byRoute.get(route.id);
    return (
      [
        route.name,
        route.description,
        ...service.map((r) => r.vehiclePlate),
        ...(daily?.stopIds ?? []).map((id) => stopNames.get(id)),
      ].some((x) => x?.toLowerCase().includes(needle)) &&
      (filter === 'All' ||
        (filter === 'Live' && service.some((r) => r.status === 'active')) ||
        (filter === 'Delayed' && daily && daily.onTimeArrivals < daily.measuredArrivals) ||
        (filter === 'Scheduled' && service.some((r) => r.status === 'scheduled')))
    );
  });
  const route = rows.find((r) => r.id === selected) ?? rows[0],
    services = route ? running(route.id) : [],
    patterns = catalog?.patterns.filter((p) => p.routeId === route?.id) ?? [],
    sche = catalog?.schedules.filter((s) => patterns.some((p) => p.id === s.patternId)) ?? [];
  const routeId = route?.id;
  const partner = useQuery<S['OpsRoutePartner']>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/routes/{id}/partner', {
        params: { path: { id: routeId! }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session, routeId],
    !!routeId && tab === 'Vehicles',
  );
  const partnerKnown = !!routeId && !partner.error && partner.data?.routeId === routeId;
  const company = partnerKnown ? partner.data?.operator : null;
  const published = patterns.filter((p) => p.publishedVersionId);
  const [patternChoice, setPatternChoice] = useState('');
  const [allStopsFor, setAllStopsFor] = useState<string | undefined>();
  const [mapExpanded, setMapExpanded] = useState(false);
  const chooseDirection = (id: string) => {
    setAllStopsFor(id ? undefined : routeId);
    if (id) setPatternChoice(id);
  };
  const pattern =
    published.find((p) => p.id === patternChoice) ??
    published.find((p) => p.direction === 'outbound') ??
    published[0];
  const [showStops, setShowStops] = useState(false);
  const versionId = pattern?.publishedVersionId;
  const patternId = pattern?.id;
  const detail = useQuery<S['PatternVersion']>(
    async (signal) => {
      const response = await session.client.GET(
        '/v1/ops/route-patterns/{id}/versions/{versionId}',
        {
          params: { path: { id: patternId!, versionId: versionId! }, header: opsHeaders },
          signal,
        },
      );
      if (response.error) throw new Error(response.error.error.message);
      const data = response.data.data;
      if (
        data.id !== versionId ||
        data.patternId !== patternId ||
        // A future publication retires the previous version immediately in
        // storage. The catalogue keeps its ID active until the changeover.
        data.state === 'draft' ||
        (data.state === 'retired' &&
          (!data.effectiveTo || !(Date.parse(data.effectiveTo) > Date.now()))) ||
        !Array.isArray(data.stops)
      ) {
        throw new Error('Published direction unavailable.');
      }
      return data;
    },
    [session, patternId, versionId],
    !!versionId && !query.error,
  );
  const version =
    detail.data &&
    detail.data.id === versionId &&
    detail.data.patternId === patternId &&
    !detail.error &&
    !query.error
      ? detail.data
      : null;
  const orderedStops = useMemo(
    () => (version ? [...version.stops].sort((a, b) => a.ordinal - b.ordinal) : null),
    [version],
  );
  const showAll = !pattern || allStopsFor === routeId;
  const mapVehicles = useMemo(() => {
    if (!activity.data || activity.error) return null;
    const routeIds = new Set(
      catalog?.patterns.filter((p) => p.routeId === routeId).map((p) => p.id),
    );
    return projectedRuns(
      activity.data.filter(
        (run) => !routeId || (showAll ? routeIds.has(run.patternId) : run.patternId === patternId),
      ),
    );
  }, [activity.data, activity.error, catalog, routeId, patternId, showAll]);
  const currentSchedules = sche.filter(
    (s) =>
      s.effectiveFrom <= day &&
      (!s.effectiveTo || s.effectiveTo >= day) &&
      published.some((p) => p.id === s.patternId && p.publishedVersionId === s.patternVersionId),
  );
  const incidents = useQuery<string[]>(
    async (signal) => {
      const unresolved = new Map<string, string>();
      for (const status of ['open', 'acknowledged']) {
        for await (const page of readPages<S['Incident']>(async (cursor) => {
          const response = await session.client.GET('/v1/ops/incidents', {
            params: { query: { limit: 200, cursor, status }, header: opsHeaders },
            signal,
          });
          if (response.error) throw new Error(response.error.error.message);
          return response.data;
        })) {
          for (const incident of page) {
            if (incident.tripId && incident.status !== 'resolved')
              unresolved.set(incident.id, incident.tripId);
          }
        }
      }
      return [...unresolved.values()];
    },
    [session],
    tab === 'Alerts' && !!route,
  );
  const tripIds = new Set(services.map((run) => run.tripId));
  const knownServices = activity.data && !activity.error ? services : null;
  const statusLabel = knownServices?.some((run) => run.status === 'active')
    ? 'Live'
    : knownServices?.some((run) => run.status === 'scheduled')
      ? 'Scheduled'
      : knownServices
        ? 'No active service'
        : null;
  const detailed = !!route && tab !== 'Overview';
  const link = (step: string) =>
    '/network?step=' + step + (route ? '&route=' + encodeURIComponent(route.id) : '');
  return (
    <main className="rk-directory-page rk-route-directory">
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
            value: evidence ? new Set(evidence.routes.flatMap((row) => row.stopIds)).size : null,
            note: 'Distinct stops on today’s service',
          },
          {
            label: 'On-time routes',
            art: 'on-time-routes',
            value:
              measuredRoutes?.length && onTimeRoutes != null
                ? Math.round((100 * onTimeRoutes) / measuredRoutes.length) + '%'
                : null,
            note: measuredRoutes?.length
              ? onTimeRoutes + ' of ' + measuredRoutes.length + ' fully measured routes'
              : 'Requires measured terminal arrivals',
            detail: evidence
              ? 'A route qualifies when all completed trips today arrived on or before the target plus ' +
                evidence.toleranceMinutes +
                ' minutes. Only fully measured routes contribute.'
              : 'Route punctuality requires recorded terminal arrivals and schedule targets for every completed trip.',
          },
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
      <div
        className={mapExpanded ? 'rk-directory-board rk-route-map-expanded' : 'rk-directory-board'}
      >
        <DirectoryPanel
          title="Service routes"
          actions={add && <Button onClick={() => add(route ?? null)}>Add route</Button>}
        >
          <input
            type="search"
            placeholder="Find a route or stop"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Find a route or stop"
          />
          <Pills
            label="Route filters"
            items={['All', 'Live', 'Delayed', 'Scheduled']}
            selected={filter}
            onSelect={(value) => select('filter', value === 'All' ? '' : value)}
          />
          <ReadState
            query={query}
            empty={
              !rows.length && (filter !== 'Delayed' || evidence) ? 'No matching routes.' : undefined
            }
          />
          {filter === 'Delayed' && (
            <>
              <ReadState query={serviceDay} />
              {evidence && <small>Routes with a recorded late terminal arrival today.</small>}
            </>
          )}
          <div className="rk-directory-list">
            {rows.map((r) => (
              <button
                className="rk-record"
                aria-pressed={r.id === route?.id}
                key={r.id}
                onClick={() => select('route', r.id)}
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
        <PublishedRouteMap
          name={route?.name}
          pattern={pattern}
          published={published}
          version={version}
          orderedStops={orderedStops}
          catalogue={catalog && !query.error ? catalog.stops : null}
          vehicles={mapVehicles}
          error={detail.error || query.error}
          retry={query.error ? query.retry : detail.retry}
          showAll={showAll}
          onSelect={chooseDirection}
          expanded={mapExpanded}
          toggle={() => setMapExpanded((value) => !value)}
        />
        <DirectoryPanel
          title={route?.name ?? 'Route inspector'}
          className={detailed ? 'rk-route-summary rk-route-detail' : 'rk-route-summary'}
          eyebrow={route ? 'Selected route' : undefined}
          actions={
            route && statusLabel ? (
              <span className="rk-route-status" data-live={statusLabel === 'Live'}>
                {statusLabel}
              </span>
            ) : undefined
          }
        >
          <Pills
            label="Route inspector"
            items={inspectorTabs}
            selected={tab}
            onSelect={(value) =>
              select('inspector', value === 'Overview' ? '' : value.toLowerCase())
            }
          />
          {route ? (
            <>
              <div className="rk-route-measures">
                <Facts
                  rows={
                    tab === 'Overview'
                      ? [
                          ['Published directions', published.length + ' of ' + patterns.length],
                          [
                            'Stops in today’s service',
                            evidence ? (byRoute.get(route.id)?.stopIds.length ?? 0) : null,
                          ],
                          [
                            'Recurring departures',
                            new Set(currentSchedules.map((s) => s.departureId ?? s.id)).size,
                          ],
                          ['Runs today', activity.data ? services.length : null],
                          [
                            'Assigned vehicles',
                            activity.data
                              ? new Set(services.map((s) => s.vehicleId).filter(Boolean)).size
                              : null,
                          ],
                          [
                            'Missing assignment',
                            activity.data
                              ? services.filter(
                                  (s) => s.status === 'scheduled' && (!s.driverId || !s.vehicleId),
                                ).length
                              : null,
                          ],
                        ]
                      : tab === 'Schedule'
                        ? timetableFacts(currentSchedules)
                        : tab === 'Vehicles'
                          ? vehicleFacts(
                              knownServices,
                              company?.name ?? (partnerKnown ? 'Unknown company' : null),
                            )
                          : tab === 'Alerts'
                            ? [
                                [
                                  'Active incidents',
                                  knownServices && incidents.data && !incidents.error
                                    ? incidents.data.filter((id) => tripIds.has(id)).length
                                    : null,
                                ],
                                [
                                  'Route health',
                                  arrivalHealth(
                                    !serviceDay.error ? byRoute.get(route.id) : undefined,
                                  ),
                                ],
                                ['Capacity', capacityStatus(knownServices)],
                              ]
                            : [
                                ['Total stops', orderedStops?.length ?? null],
                                ['Origin', orderedStops?.[0]?.name ?? null],
                                ['Destination', orderedStops?.at(-1)?.name ?? null],
                              ]
                  }
                />
                {detailed && (
                  <OpsArtwork
                    workspace="network"
                    name="route-van"
                    format="png"
                    className="rk-route-detail-van"
                  />
                )}
              </div>
              <div className="rk-route-footer">
                {tab === 'Stops' && pattern && (
                  <div className="rk-route-detail-note">
                    {published.length > 1 ? (
                      <label>
                        Direction{' '}
                        <select
                          value={pattern.id}
                          onChange={(e) => chooseDirection(e.target.value)}
                        >
                          {published.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.direction}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <span>{pattern.direction} stops</span>
                    )}
                    {detail.error && (
                      <button type="button" onClick={detail.retry}>
                        Retry stop details
                      </button>
                    )}
                  </div>
                )}
                {tab === 'Stops' && !pattern && (
                  <small className="rk-route-detail-note">No published direction</small>
                )}
                {tab === 'Schedule' && (
                  <small
                    className="rk-route-detail-note"
                    title="Median gap between distinct scheduled departures within the same direction, weekday and service window."
                  >
                    Scheduled departures · Accra time
                  </small>
                )}
                {tab === 'Vehicles' && (
                  <div className="rk-route-detail-note">
                    <small>Distinct vehicles on active runs</small>
                    <Button onClick={() => setContactOpen(true)}>Contact operator</Button>
                  </div>
                )}
                {tab === 'Alerts' && (
                  <div className="rk-route-detail-note">
                    {incidents.error ? (
                      <button type="button" onClick={incidents.retry}>
                        Retry incident count
                      </button>
                    ) : (
                      <small>Incidents on today’s route trips</small>
                    )}
                  </div>
                )}

                <div className="rk-actions">
                  <Button onClick={() => setShowStops(true)}>View stops</Button>

                  {edit && <Button onClick={() => edit(route)}>Edit route</Button>}
                  <Link to={link('schedules')}>Manage departures</Link>
                  <Link className="rk-route-console-link" to={link('routes')}>
                    Open route console
                  </Link>
                </div>
              </div>
            </>
          ) : (
            <p className="rk-directory-empty">
              Select a route to view its stops, schedule and vehicles.
            </p>
          )}
        </DirectoryPanel>
      </div>
      {contactOpen && route && (
        <RouteDraftNotice
          title="Contact operator"
          context={route.name}
          closeLabel="Close operator contact"
          close={() => setContactOpen(false)}
          fields={[
            ['Operator', company?.name ?? (partnerKnown ? 'Unknown company' : '—')],
            ['Fleet desk', company?.fleetDesk ?? '—'],
            [
              'Contact details',
              company
                ? [company.phone, company.email].filter(Boolean).join(' · ') ||
                  'Contact details not added'
                : '—',
            ],
          ]}
          guidance={
            partner.error
              ? 'Operator details could not be loaded.'
              : !partnerKnown
                ? 'Loading operator details…'
                : company
                  ? 'Review the operator profile for fleet-desk contact details.'
                  : 'No fleet company is recorded for this route.'
          }
          actions={
            <>
              <button type="button" onClick={() => setContactOpen(false)}>
                Back to route
              </button>
              {partner.error ? (
                <button type="button" onClick={partner.retry}>
                  Retry operator details
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!company}
                  onClick={() => {
                    if (company)
                      navigate(
                        '/fleet?' + new URLSearchParams({ operator: company.id, route: route.id }),
                      );
                  }}
                >
                  Open operator profile
                </button>
              )}
            </>
          }
        />
      )}
      {showStops && route && (
        <RouteStopsDrawer
          routeName={route.name}
          direction={pattern?.direction}
          directions={published}
          selectedId={patternId}
          onDirectionChange={chooseDirection}
          window={timetableFacts(currentSchedules.filter((s) => s.patternId === patternId))[1][1]}
          stops={orderedStops}
          error={query.error || detail.error}
          retry={query.error ? query.retry : detail.retry}
          editUrl={link('patterns') + (pattern ? '&pattern=' + encodeURIComponent(pattern.id) : '')}
          onDismiss={() => setShowStops(false)}
        />
      )}
    </main>
  );
}
