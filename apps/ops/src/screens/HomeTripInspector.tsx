import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { readPages } from '../api/read-pages';
import { ErrorState, LoadingRows, StatusBadge, when } from '../components/Page';
import { OpsArtwork } from '../components/OpsArtwork';
import { useQuery } from '../hooks/useQuery';
import { dispatchLink } from './dispatch-context';
import { fixDescription, homeTripStatus } from './overview-view';

type Run = components['schemas']['OpsOverview']['trips'][number];
type Departure = components['schemas']['OpsTrip'];
const tabs = ['Overview', 'Timeline', 'Riders', 'Incidents', 'Comms'] as const;
type View = (typeof tabs)[number];

export function HomeTripInspector({
  trip,
  departure,
  date,
}: {
  trip?: Run;
  departure?: Departure;
  date?: string;
}) {
  const [view, setView] = useState<View>('Overview');
  const [contactAction, setContactAction] = useState<'call' | 'message' | null>(null);
  const { session } = useAuth();
  const id = trip?.tripId;
  const inspectorLink = dispatchLink(date, id);
  const manifest = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/trips/{id}/manifest', {
        params: { path: { id: id! }, header: opsHeaders },
        signal,
      });
      if (r.error) throw new Error(r.error.error.message);
      return r.data.data;
    },
    [session, id, 'manifest'],
    Boolean(id && view === 'Riders'),
  );
  const incidents = useQuery(
    async (signal) => {
      const rows: components['schemas']['OpsIncident'][] = [];
      const pages = readPages<components['schemas']['OpsIncident']>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/incidents', {
          params: { query: { limit: 200, ...(cursor ? { cursor } : {}) }, header: opsHeaders },
          signal,
        });
        if (r.error) throw new Error(r.error.error.message);
        return r.data;
      });
      for await (const page of pages) rows.push(...page.filter((item) => item.tripId === id));
      return rows;
    },
    [session, id, 'incidents'],
    Boolean(id && view === 'Incidents'),
  );
  const driver = useQuery(
    async (signal) => {
      const pages = readPages<components['schemas']['Driver']>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/drivers', {
          params: { query: { limit: 200, ...(cursor ? { cursor } : {}) }, header: opsHeaders },
          signal,
        });
        if (r.error) throw new Error(r.error.error.message);
        return r.data;
      });
      for await (const page of pages) {
        const match = page.find((item) => item.id === trip?.driverId);
        if (match) return match;
      }
      return null;
    },
    [session, trip?.driverId, 'contact'],
    Boolean(trip?.driverId && view === 'Comms'),
  );
  const currentStop =
    departure?.stops.findIndex((stop) => stop.id === departure.currentStopOccurrenceId) ?? -1;
  const phone = driver.data?.phone?.replace(/[\s().-]/g, '') ?? '';
  const validPhone = /^\+?[0-9]{6,15}$/.test(phone);
  return (
    <section className="rk-inspector" aria-label="Selected trip">
      <header className="rk-inspector-heading">
        <div>
          <small>Selected trip{trip?.vehiclePlate ? ' · ' + trip.vehiclePlate : ''}</small>
          <div className="rk-inspector-title">
            <h2>{trip ? (trip.routeName ?? 'Unpublished route') : 'Trip overview'}</h2>
            {trip && <StatusBadge value={homeTripStatus(trip)} />}
          </div>
        </div>
        <div className="rk-inspector-tabs" role="group" aria-label="Trip views">
          {tabs.map((tab) => (
            <button
              type="button"
              key={tab}
              aria-pressed={view === tab}
              onClick={() => {
                setView(tab);
                setContactAction(null);
              }}
            >
              {tab}
            </button>
          ))}
        </div>
      </header>
      {!trip ? (
        <div className="rk-inspector-empty">
          <p>
            Select a trip from the roster to view its{' '}
            {view === 'Overview' ? 'details' : view.toLowerCase()}.
          </p>
          <OpsArtwork workspace="home" name="vehicle-illustration" format="webp" />
        </div>
      ) : (
        <>
          {view === 'Overview' && (
            <div className="rk-inspector-overview">
              <div>
                <strong>
                  <OpsArtwork workspace="home" name="comms-driver" />
                  {trip.driverName ?? 'Driver unassigned'}
                </strong>
                <p>{trip.vehiclePlate ?? trip.vehicleLabel ?? 'Vehicle unassigned'}</p>
              </div>
              <div>
                <small>Route progress</small>
                {departure && currentStop >= 0 ? (
                  <>
                    <progress value={currentStop + 1} max={departure.stops.length} />
                    <p>
                      Stop {currentStop + 1} of {departure.stops.length} ·{' '}
                      {departure.stops[currentStop].name}
                    </p>
                  </>
                ) : (
                  <p>Current stop unavailable</p>
                )}
                <p>
                  {trip.boarded} of {trip.confirmed} boarded
                </p>
              </div>
              <OpsArtwork workspace="home" name="vehicle-illustration" format="webp" />
            </div>
          )}
          {view === 'Timeline' && (
            <dl className="rk-trip-events">
              <div>
                <dt>
                  <OpsArtwork workspace="home" name="timeline-future" />
                  Scheduled departure
                </dt>
                <dd>{when(trip.scheduledAt)}</dd>
              </div>
              {departure?.startedAt && (
                <div>
                  <dt>
                    <OpsArtwork workspace="home" name="timeline-done" />
                    Trip started
                  </dt>
                  <dd>{when(departure.startedAt)}</dd>
                </div>
              )}
              {trip.lastFixAt && (
                <div>
                  <dt>
                    <OpsArtwork workspace="home" name="timeline-done" />
                    Latest GPS fix
                  </dt>
                  <dd>{when(trip.lastFixAt)}</dd>
                </div>
              )}
              {departure?.completedAt && (
                <div>
                  <dt>
                    <OpsArtwork workspace="home" name="timeline-done" />
                    Trip completed
                  </dt>
                  <dd>{when(departure.completedAt)}</dd>
                </div>
              )}
            </dl>
          )}
          {view === 'Riders' &&
            (manifest.error ? (
              <ErrorState message={manifest.error} retry={manifest.retry} />
            ) : manifest.loading ? (
              <LoadingRows rows={2} />
            ) : manifest.data?.riders.length ? (
              <ul className="rk-trip-records">
                {manifest.data.riders.map((rider) => (
                  <li key={rider.reservationId}>
                    <strong>
                      <OpsArtwork workspace="home" name="rider-status" />
                      {rider.displayName}
                    </strong>
                    <StatusBadge
                      value={
                        rider.status === 'pending' && rider.journeyConfirmed
                          ? 'Journey confirmed'
                          : rider.status
                      }
                    />
                  </li>
                ))}
                {!manifest.data.complete && <li>Partial manifest</li>}
              </ul>
            ) : (
              <p>
                {manifest.data?.complete
                  ? 'No riders on this manifest.'
                  : 'A complete rider manifest is unavailable.'}
              </p>
            ))}
          {view === 'Incidents' &&
            (incidents.error ? (
              <ErrorState message={incidents.error} retry={incidents.retry} />
            ) : incidents.loading ? (
              <LoadingRows rows={2} />
            ) : incidents.data?.length ? (
              <ul className="rk-trip-records">
                {incidents.data.map((item) => (
                  <li key={item.id}>
                    <strong>{item.category}</strong>
                    <span>{when(item.createdAt)}</span>
                    <StatusBadge value={item.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {incidents.data
                  ? 'No incidents recorded for this trip.'
                  : 'Incident records are unavailable.'}
              </p>
            ))}
          {view === 'Comms' && (
            <div className="rk-trip-comms">
              <strong>
                <OpsArtwork workspace="home" name="comms-driver" />
                {trip.driverName ?? 'Driver unassigned'}
              </strong>
              {driver.error ? (
                <ErrorState message={driver.error} retry={driver.retry} />
              ) : trip.driverId && driver.loading ? (
                <LoadingRows rows={1} />
              ) : validPhone ? (
                <div className="rk-contact-links">
                  {contactAction !== 'message' && (
                    <a href={'tel:' + phone}>Call driver · {driver.data?.phone}</a>
                  )}
                  {contactAction !== 'call' && <a href={'sms:' + phone}>Message by SMS</a>}
                </div>
              ) : (
                <p>No driver phone number is available for this trip.</p>
              )}
            </div>
          )}
          <footer className="rk-inspector-actions">
            {view !== 'Comms' && (
              <>
                <button
                  type="button"
                  disabled={!trip.driverId}
                  onClick={() => {
                    setView('Comms');
                    setContactAction('call');
                  }}
                >
                  Call driver
                </button>
                <button
                  type="button"
                  disabled={!trip.driverId}
                  onClick={() => {
                    setView('Comms');
                    setContactAction('message');
                  }}
                >
                  Message
                </button>
              </>
            )}
            {trip.status === 'scheduled' && (
              <Link to={inspectorLink + '&action=assign'}>Reassign</Link>
            )}
            {fixDescription(trip) && <span>{fixDescription(trip)}</span>}
            <Link className="rk-open-console" to={inspectorLink}>
              Open trip console
            </Link>
          </footer>
        </>
      )}
    </section>
  );
}
