import { Button } from '@fluentui/react-components';
import { ArrowClockwiseRegular } from '@fluentui/react-icons';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { ErrorState, LoadingRows, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { opsHeaders } from '../api/session';
import { formatAccraClock } from '../api/accra-time';
import { OpsArtwork } from '../components/OpsArtwork';
import { WorkspaceMetric } from '../components/WorkspaceMetric';
import { useDirectorySearch } from '../components/WorkspaceDirectory';
import { HomeTripInspector } from './HomeTripInspector';
import { departureAdherence, useHomeDepartures } from './home-departures';
import { dispatchLink } from './dispatch-context';
import {
  boardingShare,
  fixDescription,
  homeTrips,
  homeTripStatus,
  needsOperatorAttention,
  withObservedAge,
} from './overview-view';

type OverviewData = components['schemas']['OpsOverview'];
type Point = { latitude: number; longitude: number };
type TripLine = {
  versionId: string;
  points: Point[];
  source: 'geometry' | 'stops' | 'unavailable';
};
const emptyLine: Point[] = [];
const LiveMap = lazy(() =>
  import('../components/LiveMap').then((module) => ({ default: module.LiveMap })),
);

export function Overview() {
  const { session } = useAuth();
  const [windowName, setWindowName] = useState<'morning' | 'evening'>('morning');
  const [date, setDate] = useState('');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'All' | 'Running' | 'Needs attention'>('All');
  const [search, setSearch] = useDirectorySearch();
  const [showEmptyMap, setShowEmptyMap] = useState(true);
  const [tripLine, setTripLine] = useState<TripLine | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [snapshot, setSnapshot] = useState<{ data: OverviewData | null; receivedAt: number }>({
    data: null,
    receivedAt: Date.now(),
  });
  const query = useQuery<OverviewData>(
    async (signal) => {
      const { data, error } = await session.client.GET('/v1/ops/overview', {
        params: { query: { window: windowName, ...(date ? { date } : {}) }, header: opsHeaders },
        signal,
      });
      if (error) throw new Error(error.error.message);
      return data.data;
    },
    [session, windowName, date],
  );

  const hasActiveTrips = Boolean(query.data?.trips.some((trip) => trip.status === 'active'));
  const isCurrentDate = !date || date === new Date().toISOString().slice(0, 10);
  const departures = useHomeDepartures(query.data);
  const refresh = () => {
    query.retry();
    if (query.data?.trips.length) departures.retry();
  };
  useAutoRefresh(query.retry, isCurrentDate ? (hasActiveTrips ? 15_000 : 60_000) : null);
  useAutoRefresh(departures.retry, isCurrentDate && hasActiveTrips ? 60_000 : null);

  useEffect(() => {
    setSnapshot({ data: query.data, receivedAt: Date.now() });
  }, [query.data]);
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const tiles = query.data?.tiles;
  const elapsedSeconds =
    snapshot.data === query.data ? Math.max(0, (clockNow - snapshot.receivedAt) / 1000) : 0;
  const trips = (query.data?.trips ?? []).map((trip) =>
    withObservedAge(trip, elapsedSeconds, query.data?.staleFixAfterSeconds ?? 300),
  );
  const priorityTrips = homeTrips(trips);
  const visibleTrips = priorityTrips.filter((trip) => {
    if (filter === 'Needs attention' && !needsOperatorAttention(trip)) return false;
    if (filter === 'Running' && trip.status !== 'active') return false;
    const needle = search.trim().toLowerCase();
    return (
      !needle ||
      [trip.routeName, trip.driverName, trip.vehiclePlate, trip.vehicleLabel].some((value) =>
        value?.toLowerCase().includes(needle),
      )
    );
  });
  const selectedTrip =
    visibleTrips.find((trip) => trip.tripId === selectedTripId) ?? visibleTrips[0];
  const selectedPatternId = selectedTrip?.patternId;
  const selectedVersionId = selectedTrip?.patternVersionId;
  useEffect(() => {
    setTripLine(null);
    if (!selectedPatternId || !selectedVersionId) return;
    const controller = new AbortController();
    const load = async () => {
      const version = await session.client.GET('/v1/ops/route-patterns/{id}/versions/{versionId}', {
        params: {
          path: { id: selectedPatternId, versionId: selectedVersionId },
          header: opsHeaders,
        },
        signal: controller.signal,
      });
      if (version.error || !version.data) {
        if (!controller.signal.aborted)
          setTripLine({ versionId: selectedVersionId, points: [], source: 'unavailable' });
        return;
      }
      const fallback = [...version.data.data.stops]
        .sort((a, b) => a.ordinal - b.ordinal)
        .map((stop) => stop.location);
      const geometryId = version.data.data.geometryId;
      if (geometryId) {
        try {
          const geometry = await session.client.GET('/v1/route-geometries/{id}', {
            params: { path: { id: geometryId }, header: opsHeaders },
            signal: controller.signal,
          });
          if (!geometry.error && geometry.data && geometry.data.data.points.length >= 2) {
            if (!controller.signal.aborted)
              setTripLine({
                versionId: selectedVersionId,
                points: geometry.data.data.points,
                source: 'geometry',
              });
            return;
          }
        } catch {
          // A missing geometry does not hide the ordered stop path.
        }
      }
      if (!controller.signal.aborted)
        setTripLine({
          versionId: selectedVersionId,
          points: fallback.length >= 2 ? fallback : [],
          source: fallback.length >= 2 ? 'stops' : 'unavailable',
        });
    };
    void load().catch(() => {
      if (!controller.signal.aborted)
        setTripLine({ versionId: selectedVersionId, points: [], source: 'unavailable' });
    });
    return () => controller.abort();
  }, [session, selectedPatternId, selectedVersionId]);
  const liveMarkers = trips.flatMap((trip) =>
    trip.status === 'active' && trip.lastPosition
      ? [
          {
            id: trip.tripId,
            ...trip.lastPosition,
            label: `${trip.routeName ?? 'Route'} · ${trip.vehiclePlate ?? trip.vehicleLabel ?? 'vehicle'} · ${fixDescription(trip)}`,
            state: trip.badge,
          },
        ]
      : [],
  );
  const showMap = Boolean(selectedTrip || hasActiveTrips || showEmptyMap);
  const selectedLine = tripLine?.versionId === selectedVersionId ? tripLine : null;
  const seats = boardingShare(trips);
  const timing = departureAdherence(query.data, departures.data);
  const attention = query.data ? trips.filter(needsOperatorAttention).length : undefined;
  const unknown = query.loading && !query.data ? 'Loading…' : 'Not reported';
  const onTimeValue = timing?.measured
    ? Math.round((100 * timing.onTime) / timing.measured) + '%'
    : undefined;
  const timingNote = timing?.measured
    ? timing.onTime + ' of ' + timing.measured + ' recorded starts'
    : query.data && !trips.some((t) => t.status === 'active' || t.status === 'completed')
      ? 'No departures started'
      : departures.error
        ? 'Start times unavailable'
        : departures.loading
          ? 'Checking start times…'
          : 'No measured starts';
  const dateValue = date || query.data?.serviceDate || new Date().toISOString().slice(0, 10);
  return (
    <main className="rk-home" aria-label="Live operations">
      <div className="rk-metrics" aria-label="Live operations indicators">
        <WorkspaceMetric
          label="Active trips"
          value={tiles?.inProgress}
          note={query.data ? 'In this service window' : unknown}
          tone="rk-active"
          artwork={<OpsArtwork workspace="home" name="active-van" />}
        />
        <WorkspaceMetric
          label="On-time"
          value={onTimeValue}
          note={query.data ? timingNote : unknown}
          tone="rk-on-time"
          detail={
            'Departed by the end of the scheduled minute. ' +
            (timing
              ? timing.measured +
                ' of ' +
                timing.total +
                ' started trips have a recorded departure.'
              : 'Requires recorded departure times.')
          }
          artwork={<OpsArtwork workspace="home" name="on-time" />}
        />
        <WorkspaceMetric
          label="Seats occupied"
          value={seats ? seats.percent + '%' : undefined}
          note={
            seats
              ? seats.boarded + ' boarded / ' + seats.seats + ' seats'
              : query.data && !hasActiveTrips
                ? 'No active trips'
                : unknown
          }
          detail="Recorded boardings divided by assigned seating on active trips. Alightings are not recorded."
          tone="rk-seats"
          artwork={
            <span className="rk-seat-grid">
              {Array.from({ length: 10 }, (_, i) => (
                <span
                  key={i}
                  style={{ opacity: seats && i < Math.round(seats.percent / 10) ? 1 : 0.18 }}
                >
                  <OpsArtwork workspace="home" name="seat-unit" />
                </span>
              ))}
            </span>
          }
        />
        <WorkspaceMetric
          label="Needs attention"
          value={attention}
          note={query.data ? 'Trips requiring review' : unknown}
          tone={'rk-attention' + (attention ? ' rk-has-attention' : '')}
          artwork={<OpsArtwork workspace="home" name="attention" />}
        />
      </div>
      <div className={'rk-home-board' + (!showMap ? ' rk-map-hidden' : '')}>
        <section className="rk-roster" aria-label="Live runs and exceptions">
          <div className="rk-panel-heading">
            <h2>Trips in motion</h2>
            {tiles && <span className="rk-count">{tiles.inProgress} active</span>}
          </div>
          {query.error && <ErrorState message={query.error} retry={query.retry} />}
          <label className="rk-roster-search">
            <OpsArtwork workspace="home" name="roster-search" />
            <input
              aria-label="Find a trip or driver"
              placeholder="Find a trip or driver"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="rk-pills" role="group" aria-label="Filter trips">
            {(['All', 'Running', 'Needs attention'] as const).map((v) => (
              <button
                type="button"
                key={v}
                aria-pressed={filter === v}
                onClick={() => setFilter(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="rk-roster-list">
            {query.loading && !query.data ? (
              <LoadingRows rows={3} />
            ) : !visibleTrips.length ? (
              <div className="rk-roster-empty">
                <p>
                  {!query.data
                    ? 'Trip records are unavailable.'
                    : priorityTrips.length
                      ? 'No runs match this filter.'
                      : 'No buses are running or need attention in this window. ' +
                        trips.filter((t) => t.status === 'scheduled').length +
                        ' departures are scheduled.'}
                </p>
                <Link to={dispatchLink(query.data?.serviceDate ?? dateValue)}>
                  View scheduled departures in Dispatch
                </Link>
              </div>
            ) : (
              visibleTrips.map((trip) => (
                <button
                  key={trip.tripId}
                  type="button"
                  className="rk-run"
                  aria-pressed={selectedTrip?.tripId === trip.tripId}
                  onClick={() => setSelectedTripId(trip.tripId)}
                >
                  <span className="rk-driver-initial" aria-hidden="true">
                    {trip.driverName
                      ?.trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((n) => n[0])
                      .join('') || '—'}
                  </span>
                  <span className="rk-run-route">
                    <small>{trip.driverName ?? 'Driver unassigned'}</small>
                    <strong>{trip.routeName ?? 'Unpublished route'}</strong>
                    <small>
                      {trip.vehiclePlate ?? trip.vehicleLabel ?? 'Vehicle unassigned'} ·{' '}
                      {trip.boarded}/{trip.confirmed} boarded
                    </small>
                  </span>
                  <span className="rk-run-state">
                    <StatusBadge value={homeTripStatus(trip)} />
                    <small>{formatAccraClock(trip.scheduledAt)}</small>
                    {fixDescription(trip) && <small>{fixDescription(trip)}</small>}
                  </span>
                </button>
              ))
            )}
          </div>
          <div className="rk-board-controls">
            <label>
              Service date
              <input
                aria-label="Service date"
                type="date"
                value={dateValue}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <div className="rk-pills" role="group" aria-label="Service window">
              {(['morning', 'evening'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={w === windowName}
                  onClick={() => setWindowName(w)}
                >
                  {w === 'morning' ? 'Morning' : 'Evening'}
                </button>
              ))}
            </div>
            <Button
              size="small"
              appearance="subtle"
              icon={<ArrowClockwiseRegular />}
              onClick={refresh}
            >
              Refresh
            </Button>
            {!selectedTrip && !hasActiveTrips && (
              <button
                type="button"
                className="rk-text-action"
                onClick={() => setShowEmptyMap((v) => !v)}
              >
                {showEmptyMap ? 'Hide map' : 'Show map'}
              </button>
            )}
          </div>
        </section>
        {showMap && (
          <section className="rk-home-map" aria-label="Accra network live map">
            <div className="rk-map-title">
              <h2>{selectedTrip && !hasActiveTrips ? 'Route preview' : 'Accra network · live'}</h2>
              <span>
                {query.data
                  ? 'Updated ' + when(query.data.generatedAt)
                  : 'Vehicle positions unavailable'}
              </span>
            </div>
            <Suspense fallback={<div className="map-loading">Opening live map…</div>}>
              <LiveMap
                markers={liveMarkers}
                line={selectedLine?.points ?? emptyLine}
                positionsAvailable={Boolean(query.data)}
              />
            </Suspense>
            {query.data && !liveMarkers.length && (
              <p className="rk-map-status">
                {hasActiveTrips
                  ? 'No vehicle has sent a GPS fix in this window.'
                  : selectedTrip
                    ? 'Planned route only. There is no live bus location.'
                    : 'No trips are running. Showing the Accra basemap.'}
              </p>
            )}
            {selectedLine?.source === 'stops' && (
              <p className="rk-line-status">
                Showing the ordered stops. Route geometry is unavailable.
              </p>
            )}
            {selectedLine?.source === 'unavailable' && (
              <p className="rk-line-status">Route geometry unavailable.</p>
            )}
          </section>
        )}
        <HomeTripInspector
          key={selectedTrip?.tripId ?? 'no-trip'}
          trip={selectedTrip}
          departure={departures.data?.find((t) => t.id === selectedTrip?.tripId)}
          date={query.data?.serviceDate}
        />
      </div>
    </main>
  );
}
