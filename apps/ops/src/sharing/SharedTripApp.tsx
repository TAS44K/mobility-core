import { useEffect, useRef, useState } from 'react';
import { LiveMap } from '../components/LiveMap';
import { SharingSession, SharingError, sharingRefreshDelay, type SharedTrip } from './session';
import type { components } from '../generated/api';
import './sharing.css';
const baseUrl = String(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
// Invitation fragments are removed before rendering or contacting any service.
const fragment = new URLSearchParams(window.location.hash.slice(1));
let invitation: string | null = fragment.get('share');
if (!invitation || !/^[A-Za-z0-9_-]{43}$/.test(invitation)) invitation = null;
const savedAccess = invitation
  ? null
  : (fragment.get('access') ?? sessionStorage.getItem('trotxi.sharing.access'));
if (invitation) sessionStorage.removeItem('trotxi.sharing.access');
window.history.replaceState(null, '', window.location.pathname);
document.title = 'Trotxi | Shared journey';
const uuid = /^[0-9a-f-]{36}$/i;
export function SharedTripApp() {
  const [session] = useState(() => new SharingSession(baseUrl));
  const [signedIn, setSignedIn] = useState(false),
    [busy, setBusy] = useState(true),
    [error, setError] = useState('');
  const [accessId, setAccessId] = useState<string | null>(
    savedAccess && uuid.test(savedAccess) ? savedAccess : null,
  );
  const [trip, setTrip] = useState<SharedTrip | null>(null);
  const [line, setLine] = useState<{ latitude: number; longitude: number }[]>([]);
  const geometry = useRef<components['schemas']['Geometry'] | null>(null);
  const [terms, setTerms] = useState<components['schemas']['TermsStatus'] | null>(null);
  const [accepted, setAccepted] = useState(false);
  const revision = useRef(0);
  const mutation = useRef(false);
  const [mutating, setMutating] = useState(false);
  const current = useRef(true);
  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (cause) {
      if (!current.current) return;
      setTrip(null);
      if (cause instanceof SharingError && cause.status === 401) setSignedIn(false);
      setError(
        cause instanceof SharingError ? cause.message : 'Could not connect. Please try again.',
      );
    } finally {
      if (current.current) setBusy(false);
    }
  }
  async function checkTerms() {
    const status = await session.request<components['schemas']['TermsStatus']>('/v1/me/terms');
    if (current.current) setTerms(status);
  }
  useEffect(() => {
    current.current = true;
    void run(async () => {
      await session.restore();
      if (current.current) setSignedIn(session.signedIn);
      if (session.signedIn) await checkTerms();
    });
    return () => {
      current.current = false;
      revision.current++;
    };
  }, [session]);
  async function refresh() {
    if (!accessId || document.hidden || mutation.current) return;
    const epoch = session.generation,
      seq = ++revision.current;
    const value = await session.request<SharedTrip>(`/v1/me/shared-trips/${accessId}`);
    if (
      !current.current ||
      epoch !== session.generation ||
      seq !== revision.current ||
      document.hidden
    )
      return;
    setTrip(value);
    const geometryId = value.journey?.live.geometryId;
    if (value.state !== 'approved' || !geometryId) {
      geometry.current = null;
      setLine([]);
    } else {
      try {
        const route =
          geometry.current?.id === geometryId
            ? geometry.current
            : await session.request<components['schemas']['Geometry']>(
                `/v1/route-geometries/${geometryId}`,
              );
        if (
          !current.current ||
          seq !== revision.current ||
          epoch !== session.generation ||
          document.hidden
        )
          return;
        if (route.patternVersionId === value.journey?.live.patternVersionId) {
          geometry.current = route;
          setLine(route.points);
        } else {
          geometry.current = null;
          setLine([]);
        }
      } catch {
        if (current.current && seq === revision.current) {
          geometry.current = null;
          setLine([]);
        }
      }
    }
    return value;
  }
  useEffect(() => {
    if (!signedIn || !terms || terms.acceptanceRequired || !accessId || mutating) return;
    let disposed = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      clearTimeout(timer);
      let retryAt = 0;
      let value: SharedTrip | undefined;
      try {
        value = await refresh();
        setError('');
      } catch (cause) {
        if (disposed) return;
        setTrip(null);
        if (cause instanceof SharingError) {
          retryAt = cause.retryAt;
          if (cause.status === 401) setSignedIn(false);
        }
        setError('Could not verify access. Check status to try again.');
      }
      if (
        !disposed &&
        !document.hidden &&
        (retryAt > Date.now() ||
          ['live', 'stale', 'awaiting_fix'].includes(value?.journey?.live.state ?? ''))
      ) {
        timer = setTimeout(() => {
          void load();
        }, sharingRefreshDelay(retryAt));
      }
    }
    const visibility = () => {
      clearTimeout(timer);
      revision.current++;
      setTrip(null);
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', visibility);
    void load();
    return () => {
      disposed = true;
      revision.current++;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [
    signedIn,
    terms?.acceptanceRequired,
    accessId,
    trip?.state,
    trip?.journey?.live.state,
    mutating,
  ]);
  async function requestAccess() {
    if (!invitation) return;
    const value = await session.request<SharedTrip>('/v1/me/shared-trips/request-access', {
      method: 'POST',
      body: JSON.stringify({ token: invitation }),
    });
    if (!current.current) return;
    invitation = null;
    sessionStorage.setItem('trotxi.sharing.access', value.id);
    setAccessId(value.id);
    setTrip(value);
  }
  const journey = trip?.journey,
    live = journey?.live;
  const position = live && ['live', 'stale'].includes(live.state) ? live.position : null;
  const pickupEta =
    live?.position && live.position.ageSeconds <= 120
      ? live.etas?.find((eta) => eta.stopOccurrenceId === journey?.pickupStop?.occurrenceId)
      : null;
  const headings: Record<SharedTrip['state'], string> = {
    pending: 'Waiting for approval',
    approved: 'Following this journey',
    declined: 'Request declined',
    revoked: 'Access removed',
    withdrawn: 'You stopped following',
    expired: 'Invitation expired',
    ended: 'Journey ended',
    unavailable: 'Journey unavailable',
  };
  return (
    <main className="shared-trip">
      <header>
        <a href="https://trotxi.com">Trotxi</a>
        <span>Trip sharing</span>
        {signedIn && (
          <button
            onClick={() =>
              void run(async () => {
                revision.current++;
                setTrip(null);
                setAccessId(null);
                sessionStorage.removeItem('trotxi.sharing.access');
                await session.logout();
                setSignedIn(false);
              })
            }
          >
            Sign out
          </button>
        )}
      </header>
      <h1>{trip ? headings[trip.state] : 'Follow a Trotxi journey'}</h1>
      <p className="muted">
        Sign in with your commuter account. The rider must approve you before any journey or bus
        location is shared.
      </p>
      {error && <p role="alert">{error}</p>}
      {!signedIn ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            void run(async () => {
              await session.signIn(String(values.get('phone')), String(values.get('password')));
              if (current.current) {
                setSignedIn(true);
                await checkTerms();
              }
            });
          }}
        >
          <h2>Sign in</h2>
          <label>
            Ghana mobile number
            <input name="phone" type="tel" autoComplete="tel" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button disabled={busy} className="primary">
            {busy ? 'Connecting…' : 'Sign in'}
          </button>
          <p className="muted">
            New to Trotxi? Create your account in the Trotxi commuter app, then reopen this
            invitation.
          </p>
        </form>
      ) : terms?.acceptanceRequired ? (
        <section>
          <h2>Review the current terms</h2>
          <p>
            Read our{' '}
            <a href="https://trotxi.com/terms" target="_blank" rel="noreferrer">
              Terms and Conditions
            </a>{' '}
            and{' '}
            <a href="https://trotxi.com/privacy" target="_blank" rel="noreferrer">
              Privacy Notice
            </a>
            .
          </p>
          <label className="consent">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            I agree to the Terms and Conditions.
          </label>
          <button
            className="primary"
            disabled={busy || !accepted}
            onClick={() =>
              void run(async () => {
                await session.request('/v1/me/terms', {
                  method: 'POST',
                  body: JSON.stringify({ acceptedTerms: true, termsVersion: terms.currentVersion }),
                });
                await checkTerms();
              })
            }
          >
            Continue
          </button>
        </section>
      ) : !accessId ? (
        <section>
          <h2>Request permission to follow</h2>
          <p>
            Your name will appear in the rider’s request list. This invitation alone gives no access
            to their journey.
          </p>
          <button
            className="primary"
            disabled={busy || !invitation}
            onClick={() => void run(requestAccess)}
          >
            Request access
          </button>
          {!invitation && <p>Open the invitation sent by the rider to continue.</p>}
        </section>
      ) : (
        <>
          {trip?.state === 'pending' && (
            <section>
              <h2>Request sent</h2>
              <p>
                The rider will receive your request. No route, bus, ETA or location details are
                available until they approve.
              </p>
            </section>
          )}
          {journey && (
            <section>
              <p className="badge">
                {live?.state === 'not_started'
                  ? 'Trip has not started'
                  : live?.state === 'live'
                    ? 'Bus location snapshot'
                    : 'No fresh location'}
              </p>
              <h2>
                {journey.ownerName} · {journey.routeName}
              </h2>
              <p>
                {journey.vehiclePlate ? `Bus: ${journey.vehiclePlate}` : 'Bus details will follow.'}
              </p>
              {journey.pickupStop && <p>Pickup: {journey.pickupStop.name}</p>}
              {journey.dropoffStop && <p>Drop-off: {journey.dropoffStop.name}</p>}
              {pickupEta && <p>Pickup estimate: {Math.ceil(pickupEta.durationSeconds / 60)} min</p>}
              {(position || line.length > 1) && (
                <div className="sharing-map">
                  <LiveMap
                    line={line}
                    markers={
                      position
                        ? [
                            {
                              id: trip!.id,
                              ...position.location,
                              state: live!.state,
                              label: 'Shared bus',
                            },
                          ]
                        : []
                    }
                  />
                </div>
              )}
              {position && (
                <p className="muted">
                  Location received{' '}
                  {new Date(position.receivedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
              <p className="muted">
                Only the bus location is shown. Location may be delayed. This page does not collect
                your location.
              </p>
            </section>
          )}
          <div className="sharing-actions">
            <button disabled={busy} className="primary" onClick={() => void run(refresh)}>
              Check status
            </button>
            {trip && ['pending', 'approved'].includes(trip.state) && (
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    mutation.current = true;
                    setMutating(true);
                    revision.current++;
                    setTrip(null);
                    try {
                      const value = await session.request<SharedTrip>(
                        `/v1/me/shared-trips/${accessId}/withdraw`,
                        { method: 'POST' },
                      );
                      if (current.current) setTrip(value);
                    } finally {
                      mutation.current = false;
                      if (current.current) setMutating(false);
                    }
                  })
                }
              >
                {trip.state === 'pending' ? 'Cancel request' : 'Stop following'}
              </button>
            )}
          </div>
        </>
      )}
      <footer>
        <a href="https://trotxi.com/privacy">Privacy Notice</a>
        <a href="https://trotxi.com/terms">Terms and Conditions</a>
      </footer>
    </main>
  );
}
