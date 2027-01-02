import { MapLoading } from '../components/MapLoading';
import { ReliefReview } from './ReliefReview';
import { Button, Input, Tab, TabList } from '@fluentui/react-components';
import { AddRegular, ArrowClockwiseRegular } from '@fluentui/react-icons';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { Empty, ErrorState, LoadingRows, Panel, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { useSearchText } from '../hooks/useSearchText';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { opsHeaders } from '../api/session';
import { formatAccraClock, accraLocalToIso } from '../api/accra-time';
import { ActionDialog } from '../components/ActionDialog';
import { createRecurringTrips, planRecurringTrips, type TripCreation } from './recurring-trips';
import { OpsArtwork } from '../components/OpsArtwork';
import { fixDescription } from './overview-view';
import { WorkspaceMetric } from '../components/WorkspaceMetric';
import { readPages, collectPages } from '../api/read-pages';
import { assignmentConflict, simultaneousAssignments } from './dispatch-conflicts';
import {
  DispatchQueue,
  confirmedDriverCount,
  useDispatchPanel,
  useManifestHeading,
} from './DispatchQueue';
import { useTripRouteLine } from './useTripRouteLine';
import { dispatchDate, isReliefView } from './dispatch-context';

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
  const reliefView = isReliefView(searchParams);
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
  const shiftValue = searchParams.get('window');
  const shift = shiftValue === 'morning' || shiftValue === 'evening' ? shiftValue : 'all';
  const timeline = searchParams.get('view') === 'timeline';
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
    next.delete('manual');
    if (reliefView) {
      next.delete('view');
      next.delete('action');
    }
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace });
  };
  const [search, setSearch] = useSearchText(searchParams.get('search') ?? '', (value) =>
    changeFilters({ search: value }, true),
  );
  const [mode, setMode] = useState<
    'create' | 'assign' | 'reschedule' | 'cancel' | 'allocate' | null
  >(null);
  const [actionTrip, setActionTrip] = useState<Trip | null>(null);
  const [allocationId, setAllocationId] = useState('');
  const [runNumber, setRunNumber] = useState(1);
  const [scheduleId, setScheduleId] = useState('');
  const [serviceDate, setServiceDate] = useState('');
  const [repeatTrips, setRepeatTrips] = useState(false);
  const [repeatEnd, setRepeatEnd] = useState('');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [repeatStarted, setRepeatStarted] = useState(false);
  const repeatAttempt = useRef<TripCreation[] | null>(null);
  const [tripReceipt, setTripReceipt] = useState<{
    range: string;
    created: number;
    retained: number;
  } | null>(null);
  const [scheduledAt, setScheduledAt] = useState('');
  const [driverId, setDriverId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [reliefReceipt, setReliefReceipt] = useState<{
    id: string;
    version: number;
    previous: string;
    driver: string;
  } | null>(null);
  const receiptFocus = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (reliefReceipt) receiptFocus.current?.focus({ preventScroll: true });
  }, [reliefReceipt]);
  const [reason, setReason] = useState('');
  const panel = useDispatchPanel(searchParams, changeFilters);
  const queueView = panel.view;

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
        collectPages<Driver>(async (cursor) => {
          const r = await session.client.GET('/v1/ops/drivers', {
            params: { query: { limit: 200, cursor }, header: opsHeaders },
            signal,
          });
          if (r.error) throw Error(r.error.error.message);
          if (!r.data) throw Error('The driver roster is unavailable.');
          return r.data;
        }),
        collectPages<Vehicle>(async (cursor) => {
          const r = await session.client.GET('/v1/ops/vehicles', {
            params: { query: { limit: 200, cursor }, header: opsHeaders },
            signal,
          });
          if (r.error) throw Error(r.error.error.message);
          if (!r.data) throw Error('The vehicle roster is unavailable.');
          return r.data;
        }),
        (async () => {
          const rows: Schedule[] = [];
          const pages = readPages<Schedule>(async (cursor) => {
            const response = await session.client.GET('/v1/ops/service-schedules', {
              params: { query: { limit: 200, ...(cursor ? { cursor } : {}) }, header: opsHeaders },
              signal,
            });
            if (response.error) throw new Error(response.error.error.message);
            return response.data;
          });
          for await (const page of pages) rows.push(...page);
          return rows;
        })(),
        session.client.GET('/v1/ops/routes', {
          params: { query: { limit: 200 }, header: opsHeaders },
          signal,
        }),
        session.client.GET('/v1/ops/route-patterns', {
          params: { query: { limit: 200 }, header: opsHeaders },
          signal,
        }),
      ]);
      return {
        drivers,
        vehicles,
        schedules,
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
      const windows = shift === 'all' ? (['morning', 'evening'] as const) : ([shift] as const);
      const results = await Promise.all(
        windows.map((window) =>
          session.client.GET('/v1/ops/overview', {
            params: { query: { window, date: fromDate }, header: opsHeaders },
            signal,
          }),
        ),
      );
      return results.flatMap((result) => {
        if (result.error) throw new Error(result.error.error.message);
        return result.data.data.trips;
      });
    },
    [session, fromDate, shift],
  );

  useAutoRefresh(
    liveQuery.retry,
    fromDate === defaults.fromDate
      ? liveQuery.data?.some((t) => t.status === 'active')
        ? 15_000
        : 60_000
      : null,
  );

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
  const openAction = useCallback(
    (kind: 'assign' | 'reschedule' | 'cancel' | 'allocate') => {
      if (!selected) return;
      if (kind === 'assign') {
        setDriverId(selected.assignedDriverId ?? '');
        setVehicleId(selected.vehicleId ?? '');
      }
      setActionTrip(selected);
      setReason('');
      setMode(kind);
    },
    [selected],
  );
  useEffect(() => {
    const action = searchParams.get('action');
    if (!selected || action !== 'assign') return;
    if (selected.status === 'scheduled') openAction('assign');
    const next = new URLSearchParams(searchParams);
    next.delete('action');
    setSearchParams(next, { replace: true });
  }, [selected, openAction, searchParams, setSearchParams]);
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

  useAutoRefresh(manifestQuery.retry, selected?.status === 'active' ? 60_000 : null);

  const manifestHeading = useManifestHeading(
    searchParams.get('panel') === 'manifest' ? (selected?.id ?? null) : null,
  );
  const selectTrip = (trip: Trip, manifest = false, relief = false) => {
    const next = new URLSearchParams(searchParams);
    next.set('from', fromDate);
    next.set('to', toDate);
    next.set('trip', trip.id);
    next.delete('manual');
    if (relief) {
      next.set('view', 'relief');
      next.set('action', 'relief');
    } else if (reliefView) {
      next.delete('action');
      next.delete('view');
    }
    if (manifest) next.set('panel', 'manifest');
    else next.delete('panel');
    setSearchParams(next);
  };
  const closeDetail = () => {
    if (searchParams.get('panel') === 'manifest') {
      panel.open('ready', true, true);
      return;
    }
    const next = new URLSearchParams(searchParams);
    if (next.get('trip') === next.get('search')) next.delete('search');
    next.delete('trip');
    if (next.get('view') === 'console' || reliefView) next.delete('view');
    next.delete('action');
    next.delete('manual');
    setSearchParams(next, { replace: true });
  };
  const routeById = new Map(query.data?.routes.map((route) => [route.id, route.name]));
  const routeName = (trip: Trip) =>
    routeById.get(trip.routeId) ??
    (trip.stops.length
      ? `${trip.stops[0].name} → ${trip.stops[trip.stops.length - 1].name}`
      : 'Route unavailable');
  const driverById = new Map(query.data?.drivers.map((driver) => [driver.id, driver]));
  const schedulesById = new Map(
    (query.data?.schedules ?? []).map((schedule) => [schedule.id, schedule]),
  );
  const chosenSchedule = schedulesById.get(scheduleId);
  const sameStart = simultaneousAssignments(query.data?.trips ?? []);
  const filtered = (query.data?.trips ?? []).filter((trip) => {
    if (shift !== 'all' && schedulesById.get(trip.scheduleId)?.serviceWindow !== shift)
      return false;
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
  const ready = filtered.filter(
    (trip) =>
      trip.status === 'scheduled' &&
      trip.assignedDriverId &&
      trip.vehicleId &&
      assignmentConflict(trip, sameStart) !== 'confirmed',
  );
  const conflictsHere = filtered.filter(
    (trip) => assignmentConflict(trip, sameStart) === 'confirmed',
  );
  const unknownConflicts = filtered.filter(
    (trip) => assignmentConflict(trip, sameStart) === 'unknown',
  ).length;
  const conflictValue =
    !query.data || query.error
      ? undefined
      : !unknownConflicts
        ? conflictsHere.length
        : conflictsHere.length
          ? '≥' + conflictsHere.length
          : undefined;
  const boardTrips = [...(assignmentOnly ? needsAssignment : filtered)].sort(
    (a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt),
  );
  const queue =
    queueView === 'assignment' ? needsAssignment : queueView === 'ready' ? ready : conflictsHere;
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

  const choosingRelief = searchParams.get('action') === 'relief';
  const reliefDepartures = boardTrips.filter((trip) => trip.status === 'scheduled');
  const manual = !!requestedTripId && searchParams.get('manual') === requestedTripId;
  const mapTrip = manual || reliefView ? selected : null;
  const [mapRefresh, setMapRefresh] = useState(0);
  const stopMarkers = useMemo(() => {
    const stops = new Map(mapTrip?.stops.map((stop) => [stop.stopId, stop]));
    return [...stops.values()].map((stop) => ({
      id: 'stop-' + stop.stopId,
      ...stop.location,
      label: 'Stop · ' + stop.name,
      state: 'stop',
    }));
  }, [mapTrip?.stops]);
  const selectedLine = useTripRouteLine(
    mapTrip?.patternId,
    mapTrip?.patternVersionId,
    mapTrip?.stops,
    mapRefresh,
  );
  const consoleOpen =
    !manual && !reliefView && (!!selected || searchParams.get('view') === 'console');
  // Only return to a row when this board opened the console. Direct links and
  // manifest navigation have their own destinations.
  const boardOpener = useRef<string | null>(null);
  useEffect(() => {
    if (consoleOpen || requestedTripId || !boardOpener.current) return;
    const opener = boardOpener.current;
    // The shell resets the workspace scroll position when the console closes.
    const frame = requestAnimationFrame(() => {
      boardOpener.current = null;
      const button = document.getElementById(opener);
      if (!button || document.activeElement !== document.body) return;
      button.focus({ preventScroll: true });
      button.closest('tr')?.scrollIntoView?.({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [consoleOpen, requestedTripId]);
  function openManual(id: string) {
    const next = new URLSearchParams(searchParams);
    next.set('trip', id);
    next.set('manual', id);
    next.set('queue', 'conflicts');
    next.delete('action');
    next.delete('view');
    setSearchParams(next);
  }
  function recordRelief(updated: Trip, previous: string, driver: string) {
    tripsQuery.setData(
      (page) =>
        page && { ...page, data: page.data.map((row) => (row.id === updated.id ? updated : row)) },
    );
    linkedTripQuery.setData((trip) => (trip?.id === updated.id ? updated : trip));
    setReliefReceipt({ id: updated.id, version: updated.version, previous, driver });
    const next = new URLSearchParams(searchParams);
    next.delete('manual');
    next.delete('action');
    next.set('view', 'relief');
    setSearchParams(next, { replace: true });
    query.retry();
  }
  const roster = catalogQuery.data?.drivers.filter((d) => !d.archived);
  const confirmedAvailable = confirmedDriverCount(roster);
  const selectedRun = liveQuery.data?.find((t) => t.tripId === selected?.id);
  const loadPercent = selectedRun?.capacity
    ? Math.round((100 * selectedRun.boarded) / selectedRun.capacity) + '%'
    : undefined;
  let serviceHealth: string | undefined;
  if (selectedRun && !liveQuery.error) {
    if (selectedRun.status === 'active') {
      serviceHealth = fixDescription(selectedRun) ?? undefined;
    } else if (selectedRun.status === 'scheduled') {
      serviceHealth = selectedRun.badge === 'unassigned' ? 'Unassigned' : 'Not started';
    } else {
      serviceHealth = selectedRun.status === 'completed' ? 'Ended' : 'Cancelled';
    }
  }
  const openCreate = () => {
    setTripReceipt(null);
    setActionTrip(null);
    setRunNumber(1);
    setScheduleId('');
    setServiceDate(fromDate);
    setRepeatEnd(toDate);
    setRepeatTrips(false);
    setRepeatDays([]);
    setRepeatStarted(false);
    repeatAttempt.current = null;
    setScheduledAt('');
    setMode('create');
  };

  const departurePicker = (
    <div className="rk-trip-picker">
      <label>
        Departure{' '}
        <select
          aria-label={choosingRelief ? 'Choose a departure for relief' : 'Choose a departure'}
          value=""
          onChange={(e) => {
            const trip = query.data?.trips.find((t) => t.id === e.target.value);
            if (trip) selectTrip(trip, false, choosingRelief);
          }}
        >
          <option value="">Choose a departure</option>
          {(choosingRelief ? reliefDepartures : query.data?.trips)?.map((t) => (
            <option value={t.id} key={t.id}>
              {routeName(t)} · {formatAccraClock(t.scheduledAt)}
            </option>
          ))}
        </select>
      </label>
      <Button onClick={closeDetail}>Back to dispatch</Button>
    </div>
  );
  const assignmentPanel = selected && (
    <section
      className={reliefView ? 'rk-dispatch-queue rk-relief-inspector' : 'trip-detail-card'}
      aria-label="Current assignment"
    >
      {reliefView && (
        <div className="rk-panel-heading">
          <strong>
            {routeName(selected)} · {formatAccraClock(selected.scheduledAt)}
          </strong>
          <Button size="small" onClick={closeDetail}>
            Back to dispatch
          </Button>
        </div>
      )}
      {choosingRelief && selected.status === 'scheduled' ? (
        <ReliefReview
          key={selected.id}
          trip={selected}
          routeName={routeName(selected)}
          currentDriver={
            selected.assignedDriverId
              ? (driverById.get(selected.assignedDriverId)?.name ?? 'Driver name unavailable')
              : 'Unassigned'
          }
          vehicles={query.data?.vehicles ?? []}
          cancel={() => {
            const next = new URLSearchParams(searchParams);
            next.delete('action');
            next.set('view', 'relief');
            setSearchParams(next);
          }}
          refreshTrip={query.retry}
          assigned={recordRelief}
        />
      ) : (
        <>
          <h3>Current assignment</h3>
          {reliefReceipt?.id === selected.id && reliefReceipt.version === selected.version && (
            <p role="status" tabIndex={-1} ref={receiptFocus}>
              <strong>Relief assigned</strong> · {reliefReceipt.previous} → {reliefReceipt.driver}
            </p>
          )}
          <dl className="trip-assignment-list">
            <div>
              <dt>Driver</dt>
              <dd>
                {selected.assignedDriverId
                  ? (driverById.get(selected.assignedDriverId)?.name ?? selected.assignedDriverId)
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
            {selected.status === 'scheduled' &&
              queueView === 'conflicts' &&
              assignmentConflict(selected, sameStart) === 'confirmed' && (
                <Button appearance="primary" onClick={() => openManual(selected.id)}>
                  Reassign
                </Button>
              )}
            {selected.status === 'scheduled' && (
              <Button onClick={() => selectTrip(selected, false, true)}>
                Suggest relief match
              </Button>
            )}
            <Button appearance="primary" onClick={() => openAction('assign')}>
              Edit assignment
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
        </>
      )}
    </section>
  );

  return (
    <main
      className={consoleOpen ? 'rk-console-page' : 'rk-dispatch'}
      aria-label={consoleOpen ? 'Trip console' : 'Dispatch'}
    >
      {!consoleOpen && (
        <>
          <div className="rk-metrics" aria-label="Dispatch indicators">
            {(
              [
                {
                  label: 'Unassigned trips',
                  value: query.data ? needsAssignment.length : undefined,
                  note: 'This page · Needs crew or vehicle',
                  artwork: 'unassigned-trips',
                  view: 'assignment',
                },
                {
                  label: 'Ready to depart',
                  value: query.data ? ready.length : undefined,
                  note: 'This page · Driver and vehicle matched',
                  artwork: 'ready-to-depart',
                  view: 'ready',
                },
                {
                  label: 'Available drivers',
                  value: confirmedAvailable,
                  note:
                    roster && confirmedAvailable == null
                      ? 'Availability partially reported'
                      : 'Confirmed availability now',
                  artwork: 'available-drivers',
                  view: 'drivers',
                },
                {
                  label: 'Schedule conflicts',
                  value: conflictValue,
                  note: unknownConflicts
                    ? 'Some intervals unverified'
                    : 'Overlapping assignments · this page',
                  artwork: 'schedule-conflicts',
                  view: 'conflicts',
                },
              ] as const
            ).map((item) => {
              const metric = (
                <WorkspaceMetric
                  label={item.label}
                  value={item.value}
                  note={item.note}
                  detail={
                    item.view !== 'drivers'
                      ? 'Counts apply to the filtered departures on this page.'
                      : undefined
                  }
                  artwork={<OpsArtwork workspace="dispatch" name={item.artwork} format="png" />}
                />
              );
              return (
                <button
                  type="button"
                  className="rk-metric-action"
                  key={item.label}
                  aria-label={'Show ' + item.label.toLowerCase()}
                  aria-description={String(item.value ?? 'Count unavailable') + '. ' + item.note}
                  aria-pressed={!timeline && queueView === item.view}
                  aria-controls={timeline ? undefined : 'dispatch-queue'}
                  onClick={() => panel.open(item.view)}
                >
                  {metric}
                </button>
              );
            })}
          </div>
          <div className="rk-planning-bar">
            <input
              aria-label="Planning date"
              type="date"
              value={fromDate}
              onChange={(e) => {
                if (e.target.value) {
                  setCursors([]);
                  changeFilters({ date: e.target.value, from: null, to: null });
                }
              }}
            />
            <div className="rk-pills" role="group" aria-label="Service window">
              {(['all', 'morning', 'evening'] as const).map((w) => (
                <button
                  type="button"
                  key={w}
                  aria-pressed={shift === w}
                  onClick={() => {
                    setCursors([]);
                    changeFilters({ window: w === 'all' ? null : w });
                  }}
                >
                  {w === 'all' ? 'Both shifts' : w === 'morning' ? 'Morning' : 'Evening'}
                </button>
              ))}
            </div>
            <div className="rk-pills rk-view-switch" role="group" aria-label="Board view">
              <button
                type="button"
                aria-pressed={!timeline}
                onClick={() => changeFilters({ view: null })}
              >
                Map
              </button>
              <button
                type="button"
                aria-pressed={timeline}
                onClick={() => changeFilters({ view: 'timeline' })}
              >
                Timeline
              </button>
              <button
                type="button"
                onClick={() => changeFilters({ view: 'relief', action: 'relief' })}
              >
                Auto-match
              </button>
            </div>
          </div>
          {timeline && query.error && <ErrorState message={query.error} retry={query.retry} />}
          {catalogQuery.data?.routeNamesUnavailable && (
            <div role="status" className="dispatch-live-summary">
              <span>
                Route names could not be loaded. Showing stop names where available; route-name
                search may be incomplete.
              </span>
              <Button size="small" onClick={catalogQuery.retry}>
                Retry route names
              </Button>
            </div>
          )}
          {!timeline && (
            <div className="rk-planning-workspace">
              <section
                className="rk-planning-map"
                aria-label={mapTrip ? 'Selected departure map' : 'Current driver positions'}
              >
                <div className="rk-panel-heading">
                  <div>
                    <h2>{mapTrip ? routeName(mapTrip) : 'Dispatch planning · Accra'}</h2>
                    <span>
                      {fromDate} ·{' '}
                      {liveQuery.error
                        ? 'Vehicle positions unavailable'
                        : liveQuery.loading && !liveQuery.data
                          ? 'Checking positions…'
                          : liveMarkers.length + ' reported positions'}
                    </span>
                  </div>
                  <Button
                    size="small"
                    appearance="subtle"
                    onClick={() => {
                      liveQuery.retry();
                      if (mapTrip) setMapRefresh((value) => value + 1);
                    }}
                  >
                    Refresh map
                  </Button>
                </div>
                <Suspense fallback={<MapLoading />}>
                  <LiveMap
                    fullscreen
                    markers={[...liveMarkers, ...stopMarkers]}
                    line={selectedLine?.points}
                    positionsAvailable={Boolean(liveQuery.data)}
                  />
                </Suspense>
                {mapTrip && (
                  <small>
                    {!selectedLine
                      ? 'Loading route…'
                      : selectedLine.source === 'geometry'
                        ? 'Published route'
                        : selectedLine.source === 'stops'
                          ? 'Ordered stops · route geometry unavailable'
                          : 'Route geometry unavailable'}
                  </small>
                )}
              </section>
              {manual ? (
                <section
                  className="rk-dispatch-queue rk-manual-queue"
                  aria-label="Manual reassignment"
                >
                  {selected?.status === 'scheduled' ? (
                    <ReliefReview
                      key={selected.id}
                      manual
                      trip={selected}
                      routeName={routeName(selected)}
                      currentDriver={
                        driverById.get(selected.assignedDriverId ?? '')?.name ??
                        (selected.assignedDriverId ? 'Driver name unavailable' : 'Unassigned')
                      }
                      vehicles={query.data?.vehicles ?? []}
                      assigned={recordRelief}
                      refreshTrip={query.retry}
                      cancel={() => panel.open('assignment')}
                    />
                  ) : (
                    <>
                      <h2>Manual reassignment</h2>
                      {(query.loading || linkedTripQuery.loading) && !selected ? (
                        <LoadingRows rows={3} />
                      ) : (
                        <p>
                          {query.error ||
                            linkedTripQuery.error ||
                            'This departure is unavailable for reassignment.'}
                        </p>
                      )}
                      <Button onClick={() => panel.open('conflicts')}>
                        Back to schedule conflicts
                      </Button>
                    </>
                  )}
                </section>
              ) : reliefView ? (
                (assignmentPanel ?? (
                  <section
                    className="rk-dispatch-queue rk-relief-inspector"
                    aria-label="Relief departure"
                  >
                    <h2>Choose a departure</h2>
                    {departurePicker}
                    {query.error || linkedTripQuery.error ? (
                      <ErrorState
                        message={query.error || linkedTripQuery.error}
                        retry={query.retry}
                      />
                    ) : query.loading || (requestedTripId && linkedTripQuery.loading) ? (
                      <LoadingRows rows={2} />
                    ) : (
                      !reliefDepartures.length && <p>No scheduled departures on this page.</p>
                    )}
                  </section>
                ))
              ) : (
                <DispatchQueue
                  panel={panel}
                  trips={
                    query.data && !(queueView === 'conflicts' && query.error) ? queue : undefined
                  }
                  unknownConflicts={unknownConflicts}
                  roster={roster}
                  loading={queueView === 'drivers' ? catalogQuery.loading : query.loading}
                  error={queueView === 'drivers' ? catalogQuery.error : query.error}
                  retry={queueView === 'drivers' ? catalogQuery.retry : query.retry}
                  page={cursors.length + 1}
                  routeName={routeName}
                  driverForTrip={(trip) =>
                    trip.assignedDriverId ? driverById.get(trip.assignedDriverId) : undefined
                  }
                  selectTrip={selectTrip}
                  openBoard={() => changeFilters({ view: 'timeline', panel: null })}
                />
              )}
            </div>
          )}
          <div className="rk-departure-tools">
            <h2>{timeline ? 'Departure timeline' : 'Departure tools'}</h2>
            <Button size="small" icon={<ArrowClockwiseRegular />} onClick={query.retry}>
              Refresh
            </Button>
            <Button size="small" onClick={() => changeFilters({ view: 'console' })}>
              Open trip console
            </Button>
            <Button size="small" appearance="primary" icon={<AddRegular />} onClick={openCreate}>
              New trip
            </Button>
          </div>
          {tripReceipt && tripReceipt.range === rangeKey && (
            <div className="dispatch-live-summary trip-receipt">
              <span role="status">
                {tripReceipt.created} {tripReceipt.created === 1 ? 'trip' : 'trips'} created.{' '}
                {tripReceipt.retained} existing {tripReceipt.retained === 1 ? 'trip' : 'trips'}{' '}
                retained.
              </span>
              {(search ||
                shift !== 'all' ||
                direction !== 'all' ||
                assignmentOnly ||
                cursors.length > 0) && (
                <Button
                  size="small"
                  onClick={() => {
                    setCursors([]);
                    changeFilters({
                      search: null,
                      window: null,
                      direction: null,
                      assignment: null,
                    });
                  }}
                >
                  Clear board filters
                </Button>
              )}
              <Button size="small" appearance="subtle" onClick={() => setTripReceipt(null)}>
                Dismiss
              </Button>
            </div>
          )}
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
              onChange={(_, data) => setSearch(data.value)}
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
            {query.data && (
              <p className="muted">
                Showing {boardTrips.length} departures on page {cursors.length + 1}. Counts and
                filters apply to this page.
              </p>
            )}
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
              <div className="rk-departure-table">
                <table className="data-table" aria-label="Departures">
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
                        <tr key={trip.id}>
                          <td id={'departure-' + trip.id}>
                            <strong>{routeName(trip)}</strong>
                            <div className="muted">
                              {when(trip.scheduledAt)} · Bus run {trip.runNumber ?? 1}
                            </div>
                          </td>
                          <td id={'direction-' + trip.id}>
                            <span className="rk-departure-label" aria-hidden="true">
                              Direction
                            </span>
                            {trip.direction}
                          </td>
                          <td>
                            <span className="rk-departure-label" aria-hidden="true">
                              Driver
                            </span>
                            {driver?.name ?? 'Assign driver'}
                          </td>
                          <td>
                            <span className="rk-departure-label" aria-hidden="true">
                              Vehicle
                            </span>
                            {trip.vehiclePlate ?? trip.vehicleLabel ?? 'Assign bus'}
                          </td>
                          <td>
                            <StatusBadge value={trip.status} />
                          </td>
                          <td>
                            <Button
                              appearance="subtle"
                              aria-describedby={'departure-' + trip.id + ' direction-' + trip.id}
                              id={'open-departure-' + trip.id}
                              onClick={(event) => {
                                boardOpener.current = event.currentTarget.id;
                                selectTrip(trip);
                              }}
                            >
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
        </>
      )}
      {consoleOpen && (
        <section className="rk-trip-console" aria-label="Trip detail">
          <div className="rk-metrics" aria-label="Trip indicators">
            <WorkspaceMetric
              label="Status"
              value={selected?.status}
              note={selected?.direction ?? 'Current service state'}
              artwork={<OpsArtwork workspace="trip" name="assignment-status" />}
            />
            <WorkspaceMetric
              label="Departure"
              value={selected ? formatAccraClock(selected.scheduledAt) : undefined}
              note={selected?.serviceDate ?? 'Scheduled service time'}
              artwork={<OpsArtwork workspace="trip" name="departure-van" />}
            />
            <WorkspaceMetric
              label="Occupancy"
              value={loadPercent}
              note="Recorded boardings / seats"
              artwork={<OpsArtwork workspace="home" name="seat-unit" />}
            />
            <WorkspaceMetric
              label="Service health"
              value={serviceHealth}
              note={liveQuery.error ? 'Tracking unavailable' : 'At last refresh'}
              artwork={<OpsArtwork workspace="trip" name="service-health" />}
            />
          </div>
          {selected ? (
            <>
              <div className="rk-trip-panels">
                <section className="trip-detail-card" aria-label="Trip overview">
                  <div className="rk-trip-heading">
                    <h3>Trip overview</h3>
                    <Button appearance="subtle" onClick={closeDetail}>
                      Back to dispatch
                    </Button>
                  </div>
                  <h2 className="rk-trip-description">
                    {routeName(selected)} · {selected.direction} · {when(selected.scheduledAt)} ·
                    Bus run {selected.runNumber ?? 1}
                  </h2>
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
                        <OpsArtwork
                          workspace="trip"
                          name={
                            selected.status === 'completed' ||
                            index <
                              selected.stops.findIndex(
                                (item) => item.id === selected.currentStopOccurrenceId,
                              )
                              ? 'completed-stop'
                              : 'upcoming-stop'
                          }
                        />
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
                    <h3 ref={manifestHeading} tabIndex={-1}>
                      Rider manifest
                    </h3>
                    <Button
                      size="small"
                      appearance="subtle"
                      onClick={() => {
                        query.retry();
                        manifestQuery.retry();
                        liveQuery.retry();
                      }}
                    >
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
                {assignmentPanel}
              </div>
            </>
          ) : (
            <>
              <div className="rk-trip-panels">
                {[
                  ['Trip overview', 'Select a departure to see route progress.'],
                  ['Rider manifest', 'Confirmed riders appear for a selected departure.'],
                  ['Current assignment', 'Driver and vehicle assignments appear here.'],
                ].map(([title, copy]) => (
                  <section key={title} aria-label={title}>
                    <h3>{title}</h3>
                    {title === 'Trip overview' && departurePicker}
                    <p className="rk-directory-empty">
                      {choosingRelief && title === 'Trip overview'
                        ? query.error
                          ? 'Departure list unavailable.'
                          : query.loading
                            ? 'Loading departures…'
                            : !reliefDepartures.length
                              ? 'No scheduled departures on this page.'
                              : 'Choose a scheduled departure to compare relief crews.'
                        : copy}
                    </p>
                  </section>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <ActionDialog
        open={mode !== null}
        validationKey={mode === 'create' && repeatTrips ? 'repeat' : undefined}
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
        confirmLabel={
          mode === 'cancel'
            ? 'Cancel trip'
            : mode === 'create'
              ? repeatStarted
                ? 'Retry'
                : 'Create'
              : 'Save'
        }
        danger={mode === 'cancel'}
        onClose={() => setMode(null)}
        onConfirm={async () => {
          const key = crypto.randomUUID();
          if (mode === 'create') {
            if (!Number.isInteger(runNumber) || runNumber < 1 || runNumber > 100)
              throw new Error('Enter a bus run number from 1 to 100.');
            if (repeatTrips) {
              const schedule = query.data?.schedules.find((item) => item.id === scheduleId);
              if (!schedule) throw new Error('Choose a schedule.');
              repeatAttempt.current ??= planRecurringTrips(
                schedule,
                serviceDate,
                repeatEnd,
                repeatDays,
                runNumber,
              );
              setRepeatStarted(true);
              try {
                const counts = await createRecurringTrips(
                  session,
                  schedule,
                  query.data?.schedules ?? [],
                  repeatAttempt.current,
                );
                setTripReceipt({ range: serviceDate + '/' + repeatEnd, ...counts });
              } finally {
                query.retry();
              }
              setCursors([]);
              changeFilters({ date: null, from: serviceDate, to: repeatEnd });
              setMode(null);
              return;
            }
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
          <div className="trip-creation">
            <label>
              Bus run number
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                disabled={repeatStarted}
                value={runNumber}
                onChange={(event) => setRunNumber(Number(event.target.value))}
              />
            </label>
            <p className="dialog-note">
              Use run 2 or higher for an extra bus on the same departure.
            </p>
            <label>
              Schedule
              <select
                required
                value={scheduleId}
                disabled={repeatStarted}
                onChange={(event) => {
                  setScheduleId(event.target.value);
                  const schedule = query.data?.schedules.find(
                    (item) => item.id === event.target.value,
                  );
                  setRepeatDays(schedule?.weekdays ?? []);
                }}
              >
                <option value="">Choose a schedule</option>
                {(query.data?.schedules ?? []).map((schedule) => (
                  <option key={schedule.id} value={schedule.id}>
                    {scheduleLabel(schedule, query.data?.routes ?? [], query.data?.patterns ?? [])}
                  </option>
                ))}
              </select>
            </label>
            {chosenSchedule && (
              <p className="trip-schedule-summary">
                {scheduleLabel(
                  chosenSchedule,
                  query.data?.routes ?? [],
                  query.data?.patterns ?? [],
                )}
              </p>
            )}
            <label className="trip-repeat-option">
              <input
                type="checkbox"
                checked={repeatTrips}
                disabled={repeatStarted}
                onChange={(event) => setRepeatTrips(event.target.checked)}
              />
              Repeat across selected days
            </label>
            <div className="trip-dates">
              <label>
                {repeatTrips ? 'Start date' : 'Service date'}
                <input
                  type="date"
                  required
                  disabled={repeatStarted}
                  value={serviceDate}
                  onChange={(event) => setServiceDate(event.target.value)}
                />
              </label>
              {repeatTrips && (
                <label>
                  End date (inclusive)
                  <input
                    type="date"
                    required
                    min={serviceDate}
                    value={repeatEnd}
                    disabled={repeatStarted}
                    onChange={(event) => setRepeatEnd(event.target.value)}
                  />
                </label>
              )}
            </div>
            {repeatTrips ? (
              <>
                <fieldset className="trip-weekdays" disabled={repeatStarted}>
                  <legend>Operating days</legend>
                  <div>
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, index) => (
                      <label key={name}>
                        <input
                          type="checkbox"
                          checked={repeatDays.includes(index + 1)}
                          disabled={!chosenSchedule?.weekdays.includes(index + 1)}
                          onChange={(event) =>
                            setRepeatDays((previous) =>
                              event.target.checked
                                ? [...previous, index + 1]
                                : previous.filter((day) => day !== index + 1),
                            )
                          }
                        />
                        {name}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <p className="dialog-note">
                  Up to 31 days at the scheduled time. Existing runs are kept.
                </p>
                {repeatStarted && (
                  <p role="status">
                    The dates and days are saved for this attempt. Retry continues the remaining
                    dates.
                  </p>
                )}
              </>
            ) : (
              <label>
                Departure time (Accra time, GMT)
                <input
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(event) => setScheduledAt(event.target.value)}
                />
              </label>
            )}
          </div>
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
    </main>
  );
}

function scheduleLabel(schedule: Schedule, routes: Route[], patterns: Pattern[]) {
  const pattern = patterns.find((p) => p.id === schedule.patternId);
  const route = routes.find((r) => r.id === pattern?.routeId);
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return [
    route?.name,
    pattern?.direction,
    schedule.serviceWindow,
    schedule.localDeparture,
    schedule.weekdays.map((day) => days[day - 1]).join(', '),
    `${schedule.effectiveFrom} to ${schedule.effectiveTo ?? 'ongoing'}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
