import { Button, Input, Tab, TabList } from '@fluentui/react-components';
import { AddRegular, ArrowClockwiseRegular } from '@fluentui/react-icons';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { Empty, ErrorState, LoadingRows, Page, Panel, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import { accraLocalToIso } from '../api/accra-time';
import { ActionDialog } from '../components/ActionDialog';
import { dispatchDate } from './dispatch-context';

type Trip = components['schemas']['OpsTrip'];
type Driver = components['schemas']['Driver'];
type Vehicle = components['schemas']['Vehicle'];
type Schedule = components['schemas']['Schedule'];
type Route = components['schemas']['Route'];
type Pattern = components['schemas']['Pattern'];
type OverviewData = components['schemas']['OpsOverview'];
type Manifest = components['schemas']['Manifest'];
const emptyCursors: string[] = [];
const LiveMap = lazy(() =>
  import('../components/LiveMap').then((module) => ({ default: module.LiveMap })),
);

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function initialRange() {
  const today = new Date();
  return { fromDate: isoDay(today), toDate: isoDay(today) };
}

export function Trips() {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTripId = searchParams.get('trip');
  const assignmentOnly = searchParams.get('assignment') === 'needed';
  const defaults = useMemo(initialRange, []);
  const dateFromUrl = dispatchDate(searchParams.get('date'));
  const fromDate = dispatchDate(searchParams.get('from')) ?? dateFromUrl ?? defaults.fromDate;
  const toDate = dispatchDate(searchParams.get('to')) ?? dateFromUrl ?? defaults.toDate;
  const direction =
    searchParams.get('direction') === 'outbound'
      ? 'outbound'
      : searchParams.get('direction') === 'return'
        ? 'return'
        : 'all';
  const search = searchParams.get('search') ?? '';
  const rangeKey = `${fromDate}/${toDate}`;
  const [pagination, setPagination] = useState<{ key: string; cursors: string[] }>({
    key: rangeKey,
    cursors: [],
  });
  const cursors = pagination.key === rangeKey ? pagination.cursors : emptyCursors;
  const setCursors = (value: string[]) => setPagination({ key: rangeKey, cursors: value });
  const changeFilters = (values: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(searchParams);
    if (next.get('trip') && next.get('search') === next.get('trip')) next.delete('search');
    next.delete('trip');
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace });
  };
  const [mode, setMode] = useState<
    'create' | 'assign' | 'reschedule' | 'cancel' | 'allocate' | null
  >(null);
  const [actionTrip, setActionTrip] = useState<Trip | null>(null);
  const [allocationId, setAllocationId] = useState('');
  const [runNumber, setRunNumber] = useState(1);
  const [scheduleId, setScheduleId] = useState('');
  const [serviceDate, setServiceDate] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [driverId, setDriverId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [reason, setReason] = useState('');
  const [showEmptyMap, setShowEmptyMap] = useState(false);

  // The trips are per date range; the catalogue they are assigned from is not.
  // Split so changing the dates refetches one list instead of six.
  const tripsQuery = useQuery<components['schemas']['OpsTripPage']>(
    async (signal) => {
      const trips = await session.client.GET('/v1/ops/trips', {
        params: {
          query: {
            fromDate,
            toDate,
            limit: 200,
            ...(cursors.length ? { cursor: cursors[cursors.length - 1] } : {}),
          },
          header: opsHeaders,
        },
        signal,
      });
      if (trips.error) throw new Error(trips.error.error.message);
      if (!trips.data) throw new Error('The dispatch board returned an incomplete response.');
      return trips.data;
    },
    [session, fromDate, toDate, cursors],
  );
  const catalogQuery = useQuery<{
    drivers: Driver[];
    vehicles: Vehicle[];
    schedules: Schedule[];
    routes: Route[];
    patterns: Pattern[];
    routeNamesUnavailable: boolean;
  }>(
    async (signal) => {
      const [drivers, vehicles, schedules, routes, patterns] = await Promise.all([
        session.client.GET('/v1/ops/drivers', {
          params: { query: { limit: 200 }, header: opsHeaders },
          signal,
        }),
        session.client.GET('/v1/ops/vehicles', {
          params: { query: { limit: 200 }, header: opsHeaders },
          signal,
        }),
        session.client.GET('/v1/ops/service-schedules', {
          params: { query: { limit: 200 }, header: opsHeaders },
          signal,
        }),
        session.client.GET('/v1/ops/routes', {
          params: { query: { limit: 200 }, header: opsHeaders },
          signal,
        }),
        session.client.GET('/v1/ops/route-patterns', {
          params: { query: { limit: 200 }, header: opsHeaders },
          signal,
        }),
      ]);
      const failure = drivers.error ?? vehicles.error ?? schedules.error;
      if (failure) throw new Error(failure.error.message);
      if (!drivers.data || !vehicles.data || !schedules.data) {
        throw new Error('The dispatch board returned an incomplete response.');
      }
      return {
        drivers: drivers.data.data,
        vehicles: vehicles.data.data,
        schedules: schedules.data.data,
        // Route names only label schedules; a failed read leaves them plain.
        routes: routes.data?.data ?? [],
        patterns: patterns.data?.data ?? [],
        routeNamesUnavailable: Boolean(routes.error || !routes.data),
      };
    },
    [session],
  );
  const query = {
    data:
      tripsQuery.data && catalogQuery.data
        ? { trips: tripsQuery.data.data, ...catalogQuery.data }
        : null,
    loading: tripsQuery.loading || catalogQuery.loading,
    error: tripsQuery.error || catalogQuery.error,
    retry: () => {
      tripsQuery.retry();
      catalogQuery.retry();
      linkedTripQuery.retry();
    },
  };

  const liveQuery = useQuery<OverviewData['trips']>(
    async (signal) => {
      const [morning, evening] = await Promise.all(
        (['morning', 'evening'] as const).map((windowName) =>
          session.client.GET('/v1/ops/overview', {
            params: { query: { window: windowName }, header: opsHeaders },
            signal,
          }),
        ),
      );
      if (morning.error || evening.error) {
        throw new Error(
          morning.error?.error.message ?? evening.error?.error.message ?? 'Live map unavailable.',
        );
      }
      return [...(morning.data?.data.trips ?? []), ...(evening.data?.data.trips ?? [])];
    },
    [session],
  );

  useEffect(() => {
    const timer = window.setInterval(liveQuery.retry, 10_000);
    return () => window.clearInterval(timer);
  }, [liveQuery.retry]);

  const pageTrip = tripsQuery.data?.data.find((trip) => trip.id === requestedTripId);
  const linkedTripQuery = useQuery<Trip | null>(
    async (signal) => {
      if (!requestedTripId || !tripsQuery.data) return null;
      let cursor = cursors.length ? undefined : (tripsQuery.data.page?.nextCursor ?? undefined);
      const seen = new Set<string>();
      if (!cursors.length && !cursor)
        throw new Error(
          'The linked trip is not in this date range. Review the dates or choose another departure.',
        );
      for (let page = 0; page < 50; page++) {
        if (cursor && seen.has(cursor))
          throw new Error('The departure lookup could not advance. Refresh to try again.');
        if (cursor) seen.add(cursor);
        const response = await session.client.GET('/v1/ops/trips', {
          params: {
            query: { fromDate, toDate, limit: 200, ...(cursor ? { cursor } : {}) },
            header: opsHeaders,
          },
          signal,
        });
        if (response.error) throw new Error(response.error.error.message);
        if (!response.data)
          throw new Error('The departure lookup returned an incomplete response.');
        const trip = response.data.data.find((item) => item.id === requestedTripId);
        if (trip) return trip;
        cursor = response.data.page?.nextCursor ?? undefined;
        if (!cursor)
          throw new Error(
            'The linked trip is not in this date range. Review the dates or choose another departure.',
          );
      }
      throw new Error(
        'The linked trip could not be located within 50 pages. Narrow the date range or use the departure board.',
      );
    },
    [session, requestedTripId, fromDate, toDate],
    Boolean(requestedTripId && tripsQuery.data && !pageTrip),
  );
  const selected =
    pageTrip ?? (linkedTripQuery.data?.id === requestedTripId ? linkedTripQuery.data : null);
  const manifestQuery = useQuery<Manifest | null>(
    async (signal) => {
      if (!selected) return null;
      const response = await session.client.GET('/v1/ops/trips/{id}/manifest', {
        params: { path: { id: selected.id }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session, selected?.id],
  );

  useEffect(() => {
    if (!selected) return;
    const timer = window.setInterval(manifestQuery.retry, 60_000);
    return () => window.clearInterval(timer);
  }, [manifestQuery.retry, selected]);

  const selectTrip = (trip: Trip) => {
    const next = new URLSearchParams(searchParams);
    next.set('from', fromDate);
    next.set('to', toDate);
    next.set('trip', trip.id);
    setSearchParams(next);
  };
  const closeDetail = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('trip');
    setSearchParams(next, { replace: true });
  };
  const openAction = (kind: 'assign' | 'reschedule' | 'cancel' | 'allocate') => {
    setActionTrip(selected);
    setReason('');
    setMode(kind);
  };
  const routeById = new Map(query.data?.routes.map((route) => [route.id, route.name]));
  const routeName = (trip: Trip) =>
    routeById.get(trip.routeId) ??
    (trip.stops.length
      ? `${trip.stops[0].name} → ${trip.stops[trip.stops.length - 1].name}`
      : 'Route unavailable');
  const driverById = new Map(query.data?.drivers.map((driver) => [driver.id, driver]));
  const filtered = (query.data?.trips ?? []).filter((trip) => {
    if (direction !== 'all' && trip.direction !== direction) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    const driver = trip.assignedDriverId ? driverById.get(trip.assignedDriverId) : undefined;
    return [
      routeName(trip),
      trip.id,
      trip.direction,
      trip.serviceDate,
      trip.vehicleLabel,
      trip.vehiclePlate,
      driver?.name,
    ].some((value) => value?.toLowerCase().includes(needle));
  });
  const needsAssignment = filtered.filter(
    (trip) => trip.status === 'scheduled' && (!trip.assignedDriverId || !trip.vehicleId),
  );
  const boardTrips = assignmentOnly ? needsAssignment : filtered;
  const liveMarkers = (liveQuery.data ?? []).flatMap((trip) =>
    trip.status === 'active' && trip.lastPosition
      ? [
          {
            id: trip.tripId,
            ...trip.lastPosition,
            label: `${trip.routeName ?? 'Route'} · ${trip.vehiclePlate ?? trip.vehicleLabel ?? 'vehicle'}`,
            state: trip.badge,
          },
        ]
      : [],
  );
  const showMap = liveMarkers.length > 0 || showEmptyMap;

  const openCreate = () => {
    setActionTrip(null);
    setRunNumber(1);
    setScheduleId('');
    setServiceDate(defaults.fromDate);
    setScheduledAt('');
    setMode('create');
  };

  return (
    <Page
      title="Dispatch & trips"
      description="Assign buses and drivers, monitor departures and resolve exceptions."
      actions={
        <>
          <Button icon={<ArrowClockwiseRegular />} onClick={query.retry}>
            Refresh
          </Button>
          <Button appearance="primary" icon={<AddRegular />} onClick={openCreate}>
            New trip
          </Button>
        </>
      }
    >
      <div className="stat-grid dispatch-stat-grid">
        <Stat label="Departures on page" value={query.data ? filtered.length : undefined} />
        <Stat
          label="Crew & bus assigned"
          value={
            query.data
              ? filtered.filter(
                  (trip) => trip.status === 'scheduled' && trip.assignedDriverId && trip.vehicleId,
                ).length
              : undefined
          }
        />
        <Stat
          label="Unassigned"
          value={query.data ? needsAssignment.length : undefined}
          attention={needsAssignment.length > 0}
        />
        <Stat
          label="Cancelled"
          value={
            query.data ? filtered.filter((trip) => trip.status === 'cancelled').length : undefined
          }
        />
      </div>

      <div className="filter-bar dispatch-filters">
        <div className="dispatch-date-shortcuts" aria-label="Departure dates">
          {(['Today', 'Tomorrow', 'Next 7 days'] as const).map((label) => (
            <Button
              key={label}
              onClick={() => {
                const start = new Date();
                if (label === 'Tomorrow') start.setUTCDate(start.getUTCDate() + 1);
                const end = new Date(start);
                if (label === 'Next 7 days') end.setUTCDate(end.getUTCDate() + 6);
                setCursors([]);
                changeFilters({ date: null, from: isoDay(start), to: isoDay(end) });
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <label>
          From
          <input
            type="date"
            value={fromDate}
            onChange={(event) => {
              setCursors([]);
              changeFilters({ date: null, from: event.target.value, to: toDate }, true);
            }}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={toDate}
            onChange={(event) => {
              setCursors([]);
              changeFilters({ date: null, from: fromDate, to: event.target.value }, true);
            }}
          />
        </label>
        <Input
          aria-label="Search trips"
          placeholder="Search route, trip, driver or vehicle"
          value={search}
          onChange={(_, data) => changeFilters({ search: data.value }, true)}
        />
        <TabList
          selectedValue={direction}
          onTabSelect={(_, data) => changeFilters({ direction: String(data.value) })}
        >
          <Tab value="all">All</Tab>
          <Tab value="outbound">Outbound</Tab>
          <Tab value="return">Return</Tab>
        </TabList>
      </div>

      {query.error && <ErrorState message={query.error} retry={query.retry} />}
      {catalogQuery.data?.routeNamesUnavailable && (
        <div role="status" className="dispatch-live-summary">
          <span>
            Route names could not be loaded. Showing stop names where available; route-name search
            may be incomplete.
          </span>
          <Button size="small" onClick={catalogQuery.retry}>
            Retry route names
          </Button>
        </div>
      )}
      <div className="dispatch-live-summary">
        <span>
          {liveQuery.error
            ? 'Live positions could not be loaded.'
            : liveQuery.loading
              ? 'Checking live positions…'
              : liveMarkers.length
                ? `${liveMarkers.length} buses reporting`
                : 'No buses reporting live positions'}
          {' · '}
          {query.error && !query.data
            ? 'Assignment status unavailable'
            : query.loading
              ? 'Checking assignments…'
              : needsAssignment.length
                ? `${needsAssignment.length} departures need assignment`
                : 'All scheduled departures assigned'}
        </span>
        {!liveMarkers.length && (
          <Button appearance="subtle" size="small" onClick={() => setShowEmptyMap(!showEmptyMap)}>
            {showEmptyMap ? 'Hide map' : 'Show map'}
          </Button>
        )}
      </div>
      {showMap && (
        <div className="dispatch-stage dispatch-stage--single">
          {showMap && (
            <section className="dispatch-map-panel" aria-label="Current driver positions">
              <div className="overview-section-heading">
                <div>
                  <h2>Dispatch map</h2>
                  <span>Driver positions in the current service day</span>
                </div>
                <Button appearance="subtle" size="small" onClick={liveQuery.retry}>
                  Refresh map
                </Button>
              </div>
              {liveQuery.error && <p className="muted">Live positions could not be loaded.</p>}
              <Suspense fallback={<div className="map-loading">Opening dispatch map…</div>}>
                <LiveMap markers={liveMarkers} />
              </Suspense>
              <p className="dispatch-map-note">
                Showing the latest reported driver positions. Planned routes are listed in the
                departure board.
              </p>
            </section>
          )}
        </div>
      )}
      <Panel
        title="Departure board"
        action={
          <Button
            appearance={assignmentOnly ? 'primary' : 'secondary'}
            aria-pressed={assignmentOnly}
            onClick={() => changeFilters({ assignment: assignmentOnly ? null : 'needed' })}
          >
            Needs assignment
          </Button>
        }
      >
        <p className="muted">
          Showing {boardTrips.length} departures on page {cursors.length + 1}. Counts and filters
          apply to this page.
        </p>
        {requestedTripId && !selected && linkedTripQuery.error && (
          <ErrorState message={linkedTripQuery.error} retry={linkedTripQuery.retry} />
        )}
        {requestedTripId && !selected && !linkedTripQuery.error && linkedTripQuery.loading && (
          <p role="status">Finding linked departure…</p>
        )}
        {query.error && !query.data ? (
          <Empty>Departure data is unavailable. Retry to load the board.</Empty>
        ) : query.loading && !query.data ? (
          <LoadingRows />
        ) : !boardTrips.length ? (
          <Empty>No departures match this view.</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Route & departure</th>
                  <th>Direction</th>
                  <th>Driver</th>
                  <th>Vehicle</th>

                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {boardTrips.map((trip) => {
                  const driver = trip.assignedDriverId
                    ? driverById.get(trip.assignedDriverId)
                    : undefined;
                  return (
                    <tr key={trip.id} className={selected?.id === trip.id ? 'selected-row' : ''}>
                      <td>
                        <strong>{routeName(trip)}</strong>
                        <div className="muted">
                          {when(trip.scheduledAt)} · Bus run {trip.runNumber ?? 1}
                        </div>
                      </td>
                      <td>{trip.direction}</td>
                      <td>{driver?.name ?? 'Assign driver'}</td>
                      <td>{trip.vehiclePlate ?? trip.vehicleLabel ?? 'Assign bus'}</td>
                      <td>
                        <StatusBadge value={trip.status} />
                      </td>
                      <td>
                        <Button appearance="subtle" onClick={() => selectTrip(trip)}>
                          Open
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="pagination">
          <Button
            disabled={!cursors.length || tripsQuery.loading}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            Previous page
          </Button>
          <Button
            disabled={!tripsQuery.data?.page?.nextCursor || tripsQuery.loading}
            onClick={() => {
              const cursor = tripsQuery.data?.page?.nextCursor;
              if (cursor) setCursors([...cursors, cursor]);
            }}
          >
            Next page
          </Button>
        </div>
      </Panel>

      {selected && (
        <aside className="detail-drawer trip-detail-drawer" aria-label="Trip detail">
          <div className="detail-drawer-heading">
            <div>
              <span className="eyebrow">Trip detail</span>
              <h2>
                {routeName(selected)} · {selected.direction} · {when(selected.scheduledAt)} · Bus
                run {selected.runNumber ?? 1}
              </h2>
            </div>
            <Button appearance="subtle" onClick={closeDetail}>
              Close
            </Button>
          </div>
          <div className="trip-detail-layout">
            <section className="trip-detail-card" aria-label="Trip overview">
              <h3>Trip overview</h3>
              <dl className="detail-grid">
                <div>
                  <dt>Service date</dt>
                  <dd>{selected.serviceDate}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusBadge value={selected.status} />
                  </dd>
                </div>
                <div>
                  <dt>Direction</dt>
                  <dd>{selected.direction}</dd>
                </div>
                <div>
                  <dt>Stops</dt>
                  <dd>{selected.stops.length}</dd>
                </div>
              </dl>
              <h4>Route progress</h4>
              <div className="stop-list">
                {selected.stops.map((stop, index) => (
                  <div className="stop-item" key={stop.id}>
                    <span>{index + 1}</span>
                    <div>
                      <strong>{stop.name}</strong>
                      {selected.currentStopOccurrenceId === stop.id && (
                        <div className="muted">Current stop</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
            <section className="trip-detail-card" aria-label="Rider manifest">
              <div className="trip-detail-card-heading">
                <h3>Rider manifest</h3>
                <Button size="small" appearance="subtle" onClick={manifestQuery.retry}>
                  Refresh
                </Button>
              </div>
              {manifestQuery.loading ? (
                <LoadingRows rows={4} />
              ) : manifestQuery.error ? (
                <ErrorState message={manifestQuery.error} retry={manifestQuery.retry} />
              ) : !manifestQuery.data?.riders.length ? (
                <Empty>No confirmed riders on this run.</Empty>
              ) : (
                <div className="trip-manifest-list">
                  {manifestQuery.data.riders.map((rider) => (
                    <div className="trip-manifest-rider" key={rider.reservationId}>
                      {rider.avatarUrl ? (
                        <img src={rider.avatarUrl} alt="" referrerPolicy="no-referrer" />
                      ) : (
                        <span className="trip-manifest-avatar" aria-hidden="true">
                          {rider.displayName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div>
                        <strong>{rider.displayName}</strong>
                        <small>
                          Pickup:{' '}
                          {selected.stops.find((stop) => stop.id === rider.pickupOccurrenceId)
                            ?.name ?? 'Stop unavailable'}
                        </small>
                      </div>
                      <StatusBadge
                        value={
                          rider.status === 'pending' && rider.journeyConfirmed
                            ? 'Journey confirmed'
                            : rider.status
                        }
                      />
                      {rider.status === 'pending' && rider.journeyConfirmed && (
                        <Button
                          size="small"
                          disabled={!selected.vehicleId || selected.status !== 'scheduled'}
                          onClick={() => {
                            setAllocationId(rider.reservationId);
                            openAction('allocate');
                          }}
                        >
                          Allocate to this bus
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {manifestQuery.data && (
                <p className="muted">Updated {when(manifestQuery.data.generatedAt)}</p>
              )}
            </section>
            <section className="trip-detail-card" aria-label="Current assignment">
              <h3>Current assignment</h3>
              <dl className="trip-assignment-list">
                <div>
                  <dt>Driver</dt>
                  <dd>
                    {selected.assignedDriverId
                      ? (driverById.get(selected.assignedDriverId)?.name ??
                        selected.assignedDriverId)
                      : 'Unassigned'}
                  </dd>
                </div>
                <div>
                  <dt>Vehicle</dt>
                  <dd>{selected.vehiclePlate ?? selected.vehicleLabel ?? 'Unassigned'}</dd>
                </div>
                <div>
                  <dt>Departure time</dt>
                  <dd>{when(selected.scheduledAt)}</dd>
                </div>
              </dl>
              <div className="drawer-actions">
                <Button
                  appearance="primary"
                  onClick={() => {
                    setDriverId(selected.assignedDriverId ?? '');
                    setVehicleId(selected.vehicleId ?? '');
                    openAction('assign');
                  }}
                >
                  Assign crew
                </Button>
                <Button
                  onClick={() => {
                    setScheduledAt(new Date(selected.scheduledAt).toISOString().slice(0, 16));
                    openAction('reschedule');
                  }}
                >
                  Reschedule
                </Button>
                <Button
                  appearance="subtle"
                  disabled={selected.status === 'cancelled' || selected.status === 'completed'}
                  onClick={() => openAction('cancel')}
                >
                  Cancel trip
                </Button>
              </div>
            </section>
          </div>
        </aside>
      )}

      <ActionDialog
        open={mode !== null}
        title={
          mode === 'create'
            ? 'Create trip'
            : mode === 'assign'
              ? 'Assign trip'
              : mode === 'allocate'
                ? 'Allocate confirmed journey'
                : mode === 'reschedule'
                  ? 'Reschedule trip'
                  : 'Cancel trip'
        }
        description={
          actionTrip && mode !== 'create'
            ? `${routeName(actionTrip)} · ${when(actionTrip.scheduledAt)} · Bus run ${actionTrip.runNumber ?? 1}`
            : undefined
        }
        confirmLabel={mode === 'cancel' ? 'Cancel trip' : mode === 'create' ? 'Create' : 'Save'}
        danger={mode === 'cancel'}
        onClose={() => setMode(null)}
        onConfirm={async () => {
          const key = crypto.randomUUID();
          if (mode === 'create') {
            if (!Number.isInteger(runNumber) || runNumber < 1 || runNumber > 100)
              throw new Error('Enter a bus run number from 1 to 100.');
            const response = await session.client.POST('/v1/ops/trips', {
              params: { header: { ...opsHeaders, 'Idempotency-Key': key } },
              body: {
                scheduleId,
                serviceDate,
                scheduledAt: accraLocalToIso(scheduledAt),
                runNumber,
              },
            });
            if (response.error) throw new Error(response.error.error.message);
          } else if (actionTrip) {
            const header = {
              ...opsHeaders,
              'Idempotency-Key': key,
              'If-Match': actionTrip.editToken,
            };
            if (mode === 'allocate') {
              const response = await session.client.POST('/v1/ops/reservations/{id}/allocation', {
                params: {
                  path: { id: allocationId },
                  header: { ...opsHeaders, 'Idempotency-Key': key },
                },
                body: { tripId: actionTrip.id },
              });
              if (response.error) throw new Error(response.error.error.message);
              manifestQuery.retry();
              setMode(null);
              return;
            } else if (mode === 'assign') {
              const response = await session.client.PUT('/v1/ops/trips/{id}/assignment', {
                params: { path: { id: actionTrip.id }, header },
                body: { driverId: driverId || null, vehicleId: vehicleId || null },
              });
              if (response.error) throw new Error(response.error.error.message);
            } else if (mode === 'reschedule') {
              const response = await session.client.PATCH('/v1/ops/trips/{id}', {
                params: { path: { id: actionTrip.id }, header },
                body: { scheduledAt: accraLocalToIso(scheduledAt) },
              });
              if (response.error) throw new Error(response.error.error.message);
            } else {
              const response = await session.client.POST('/v1/ops/trips/{id}/cancel', {
                params: { path: { id: actionTrip.id }, header },
                body: { reason },
              });
              if (response.error) throw new Error(response.error.error.message);
            }
          }
          if (mode !== 'create' && !actionTrip)
            throw new Error('Reopen the trip before making this change.');
          setMode(null);
          closeDetail();
          query.retry();
        }}
      >
        {mode === 'create' && (
          <>
            <label>
              Bus run number
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                value={runNumber}
                onChange={(event) => setRunNumber(Number(event.target.value))}
              />
            </label>
            <p className="dialog-note">
              Use run 2, 3 and onward to provision extra buses for the same departure. Riders can
              confirm before a bus is assigned.
            </p>
            <label>
              Schedule
              <select
                required
                value={scheduleId}
                onChange={(event) => setScheduleId(event.target.value)}
              >
                <option value="">Choose a schedule</option>
                {(query.data?.schedules ?? []).map((schedule) => (
                  <option key={schedule.id} value={schedule.id}>
                    {scheduleLabel(schedule, query.data?.routes ?? [], query.data?.patterns ?? [])}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Service date
              <input
                type="date"
                required
                value={serviceDate}
                onChange={(event) => setServiceDate(event.target.value)}
              />
            </label>
            <label>
              Departure time (Accra time, GMT)
              <input
                type="datetime-local"
                required
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
              />
            </label>
          </>
        )}
        {mode === 'allocate' && (
          <p>
            Allocate this confirmed journey to {selected?.vehiclePlate ?? 'the selected bus'}.
            Subscription eligibility and available seats are checked when you save.
          </p>
        )}
        {mode === 'assign' && (
          <>
            <label>
              Driver
              <select value={driverId} onChange={(event) => setDriverId(event.target.value)}>
                <option value="">Unassigned</option>
                {(query.data?.drivers ?? [])
                  .filter((driver) => !driver.archived)
                  .map((driver) => (
                    <option key={driver.id} value={driver.id}>
                      {driver.name} {driver.userId ? '· linked' : '· invite pending'}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Vehicle
              <select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}>
                <option value="">Unassigned</option>
                {(query.data?.vehicles ?? [])
                  .filter((vehicle) => !vehicle.archived)
                  .map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.plate} · {vehicle.capacity} seats
                    </option>
                  ))}
              </select>
            </label>
            <p className="dialog-note">
              Assignment is capacity checked. A vehicle cannot replace a larger bus if existing
              seats would no longer fit.
            </p>
          </>
        )}
        {mode === 'reschedule' && (
          <label>
            New departure time (Accra time, GMT)
            <input
              type="datetime-local"
              required
              value={scheduledAt}
              onChange={(event) => setScheduledAt(event.target.value)}
            />
          </label>
        )}
        {mode === 'cancel' && (
          <>
            <p className="dialog-note">Riders holding seats on this run will be notified.</p>
            <label>
              Reason
              <textarea
                rows={4}
                required
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          </>
        )}
      </ActionDialog>
    </Page>
  );
}

function Stat({
  label,
  value,
  attention = false,
}: {
  label: string;
  value?: number;
  attention?: boolean;
}) {
  return (
    <div className={`stat-card${attention ? ' attention' : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value ?? 'Unavailable'}</div>
    </div>
  );
}

function scheduleLabel(schedule: Schedule, routes: Route[], patterns: Pattern[]) {
  const pattern = patterns.find((p) => p.id === schedule.patternId);
  const route = routes.find((r) => r.id === pattern?.routeId);
  return [route?.name, pattern?.direction, schedule.serviceWindow, schedule.localDeparture]
    .filter(Boolean)
    .join(' · ');
}
