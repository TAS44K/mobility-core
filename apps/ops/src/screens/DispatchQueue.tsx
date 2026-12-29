import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { components } from '../generated/api';
import { ErrorState, LoadingRows, when } from '../components/Page';
import { conflictLabel } from './dispatch-conflicts';
import { formatAccraClock } from '../api/accra-time';

type Trip = components['schemas']['OpsTrip'];
type Driver = components['schemas']['Driver'];
type QueueView = 'assignment' | 'ready' | 'drivers' | 'conflicts';

const titles: Record<QueueView, string> = {
  assignment: 'Assignment queue',
  ready: 'Ready to depart',
  drivers: 'Available drivers',
  conflicts: 'Schedule conflicts',
};

function reveal(heading: HTMLHeadingElement | null) {
  if (!heading) return;
  heading.focus({ preventScroll: true });
  const toolbar = heading.closest('.rk-workspace')?.querySelector('.rk-command');
  const inset =
    toolbar && getComputedStyle(toolbar).position === 'sticky'
      ? toolbar.getBoundingClientRect().height +
        (parseFloat(getComputedStyle(toolbar).top) || 0) +
        12
      : 12;
  heading.style.scrollMarginTop = inset + 'px';
  const box = heading.getBoundingClientRect();
  // Keep the destination and its first rows below the sticky command bar in either orientation.
  if (box.top < inset || box.bottom > (window.innerHeight + inset) / 2) {
    heading.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }
}

export function useDispatchPanel(
  params: URLSearchParams,
  changeFilters: (values: Record<string, string | null>, replace?: boolean) => void,
) {
  const requested = params.get('queue');
  const view: QueueView =
    requested === 'ready' || requested === 'conflicts' || requested === 'drivers'
      ? requested
      : 'assignment';
  const choosingManifest = view === 'ready' && params.get('panel') === 'manifests';
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = useRef(false);
  useEffect(() => {
    if (!pending.current || !heading.current) return;
    // The shell resets its scroll when entering or leaving the trip console.
    const frame = requestAnimationFrame(() => {
      pending.current = false;
      reveal(heading.current);
    });
    return () => cancelAnimationFrame(frame);
  });
  function open(next: QueueView, chooseManifest = false, replace = false) {
    if (heading.current && next === view && choosingManifest === chooseManifest) {
      reveal(heading.current);
      return;
    }
    pending.current = true;
    changeFilters({ queue: next, view: null, panel: chooseManifest ? 'manifests' : null }, replace);
  }
  return { view, choosingManifest, heading, open };
}

export function useManifestHeading(activeTripId: string | null) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!activeTripId) return;
    const frame = requestAnimationFrame(() => reveal(heading.current));
    return () => cancelAnimationFrame(frame);
  }, [activeTripId]);
  return heading;
}

export function confirmedDriverCount(roster: Driver[] | undefined) {
  return roster?.every((driver) => driver.availableNow != null)
    ? roster.filter((driver) => driver.availableNow).length
    : undefined;
}

function DriverAvailability({ roster }: { roster: Driver[] }) {
  const confirmed = roster.filter((driver) => driver.availableNow);
  return (
    <>
      {confirmedDriverCount(roster) == null ? (
        <p>Availability is unreported for some drivers.</p>
      ) : !confirmed.length ? (
        <p>No drivers are currently confirmed available.</p>
      ) : null}
      {confirmed.map((driver) => (
        <Link
          className="rk-queue-row"
          key={driver.id}
          to={'/drivers?search=' + encodeURIComponent(driver.id)}
        >
          <strong>{driver.name}</strong>
          <span className="rk-queue-status" data-confirmed="true">
            Available
          </span>
          <small>
            {driver.fleetOperator?.name ?? 'Operator unavailable'}
            {driver.availability?.until &&
              ' · Until ' + formatAccraClock(driver.availability.until)}
          </small>
        </Link>
      ))}
    </>
  );
}

export function DispatchQueue({
  panel,
  trips,
  roster,
  unknownConflicts,
  loading,
  error,
  retry,
  page,
  routeName,
  driverForTrip,
  selectTrip,
  openBoard,
}: {
  panel: ReturnType<typeof useDispatchPanel>;
  trips: Trip[] | undefined;
  roster: Driver[] | undefined;
  unknownConflicts: number;
  loading: boolean;
  error: string | null;
  retry: () => void;
  page: number;
  routeName: (trip: Trip) => string;
  driverForTrip: (trip: Trip) => Driver | undefined;
  selectTrip: (trip: Trip, manifest?: boolean) => void;
  openBoard: () => void;
}) {
  const { view, choosingManifest } = panel;
  const drivers = view === 'drivers';
  const incomplete = view === 'conflicts' && unknownConflicts > 0;
  const count = drivers ? confirmedDriverCount(roster) : trips?.length;
  const title = choosingManifest ? 'Choose a departure manifest' : titles[view];
  const subtitle = drivers
    ? 'Confirmed availability now'
    : (view === 'ready' ? 'Drivers and vehicles matched' : 'Filtered departures') +
      ' · page ' +
      page;
  return (
    <section
      className="rk-dispatch-queue"
      id="dispatch-queue"
      aria-labelledby="dispatch-queue-title"
    >
      <div className="rk-panel-heading">
        <div>
          <h2 id="dispatch-queue-title" tabIndex={-1} ref={panel.heading}>
            {title}
          </h2>
          <span>{subtitle}</span>
        </div>
        {count != null && (!incomplete || count > 0) && (
          <span className="rk-count">
            {count}
            {drivers
              ? ' available'
              : view === 'ready'
                ? ' ready'
                : view === 'assignment'
                  ? ' open'
                  : incomplete
                    ? ' confirmed'
                    : ''}
          </span>
        )}
      </div>
      {error && <ErrorState message={error} retry={retry} />}
      {incomplete && trips && (
        <p role="status">
          Conflict status unavailable for {unknownConflicts}{' '}
          {unknownConflicts === 1 ? 'departure' : 'departures'} on this page.
        </p>
      )}
      <div className="rk-queue-list">
        {(drivers ? !roster : !trips) ? (
          loading ? (
            <LoadingRows rows={3} />
          ) : (
            <p>
              {drivers
                ? 'Driver availability is unavailable.'
                : 'Departure records are unavailable.'}
            </p>
          )
        ) : drivers ? (
          <DriverAvailability roster={roster!} />
        ) : !trips?.length ? (
          <p>
            {view === 'conflicts'
              ? incomplete
                ? 'No overlaps confirmed from the available timing records.'
                : 'No overlapping assignments on this page.'
              : view === 'ready'
                ? 'No departures on this page are ready.'
                : 'No departures on this page need assignment.'}
          </p>
        ) : (
          trips.map((trip) => {
            const driver = driverForTrip(trip);
            const status =
              view === 'conflicts'
                ? conflictLabel(trip)
                : view === 'ready'
                  ? 'Ready'
                  : !trip.assignedDriverId && !trip.vehicleId
                    ? 'Crew and vehicle needed'
                    : !trip.assignedDriverId
                      ? 'Driver needed'
                      : 'Vehicle needed';
            return (
              <button
                type="button"
                key={trip.id}
                className="rk-queue-row"
                onClick={() => selectTrip(trip, choosingManifest)}
              >
                <strong>{routeName(trip)}</strong>
                <span className="rk-queue-status" data-confirmed={view === 'ready'}>
                  {status}
                </span>
                <small>
                  {when(trip.scheduledAt)} ·{' '}
                  {view === 'ready' && (
                    <>
                      {driver?.name ?? 'Driver name unavailable'} ·{' '}
                      {driver?.fleetOperator?.name ?? 'Operator unavailable'} ·{' '}
                    </>
                  )}
                  {trip.vehiclePlate ??
                    trip.vehicleLabel ??
                    (trip.vehicleId ? 'Vehicle label unavailable' : 'Vehicle unassigned')}
                  {trip.runNumber != null && ' · Run ' + trip.runNumber}
                </small>
              </button>
            );
          })
        )}
      </div>
      <div className="rk-queue-actions">
        {drivers && <Link to="/drivers">Open driver roster</Link>}
        <button type="button" onClick={openBoard}>
          {view === 'ready' ? 'Open departure board' : 'Open scheduling board'}
        </button>
        {view === 'ready' ? (
          <button type="button" onClick={() => panel.open('ready', !choosingManifest)}>
            {choosingManifest ? 'Back to ready departures' : 'Open manifests'}
          </button>
        ) : (
          !drivers && <Link to="/network">Open routes &amp; stops</Link>
        )}
        <Link to="/">Open live board</Link>
      </div>
    </section>
  );
}
