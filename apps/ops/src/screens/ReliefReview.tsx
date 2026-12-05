import { useEffect, useRef, useState } from 'react';
import { ReviewDialog } from '../components/ReviewDialog';
import './relief-confirm.css';
import { Button } from '@fluentui/react-components';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import { formatAccraClock } from '../api/accra-time';
import { ReadState } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';

type Vehicle = components['schemas']['Vehicle'];
type Trip = components['schemas']['OpsTrip'];
type ProposedRelief = {
  tripId: string;
  editToken: string;
  driverId: string;
  vehicleId: string;
  route: string;
  previousDriver: string;
  driver: string;
  previousVehicle: string;
  vehicle: string;
  key: string;
};
function vehicleDescription(plate: string | null, owner: string | null | undefined) {
  return [plate ?? 'Plate unavailable', owner ? 'Owner: ' + owner : 'Owner not recorded'].join(
    ' · ',
  );
}

const labels = {
  driverCredentials: 'Linked driver, active sign-in and licence on file',
  confirmedWindow: 'Confirmed availability covers the trip',
  leaveClear: 'No approved leave during the trip',
  driverSchedule: 'Driver schedule is clear',
  vehicleSeats: 'Operating vehicle fits allocated riders',
  vehicleSchedule: 'Vehicle schedule is clear',
};
export function ReliefReview({
  trip,
  manual = false,
  routeName,
  currentDriver,
  vehicles,
  assigned,
  refreshTrip,
  cancel,
}: {
  trip: Trip;
  manual?: boolean;
  routeName: string;
  currentDriver: string;
  vehicles: Vehicle[];
  assigned: (trip: Trip, previous: string, driver: string) => void;
  refreshTrip: () => void;
  cancel: () => void;
}) {
  const { session } = useAuth();
  const tripId = trip.id,
    assignedVehicle = trip.vehicleId;
  const [vehicle, setVehicle] = useState(assignedVehicle ?? '');
  const [driver, setDriver] = useState('');
  const alert = useRef<HTMLParagraphElement>(null);
  const [proposal, setProposal] = useState<ProposedRelief | null>(null);
  const [busy, setBusy] = useState(false),
    sending = useRef(false);
  const [error, setError] = useState(''),
    [stale, setStale] = useState(false);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  const query = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/trips/{id}/relief-candidates', {
        params: {
          path: { id: tripId },
          header: opsHeaders,
          query: { vehicleId: vehicle || undefined },
        },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data.data;
    },
    [session, tripId, vehicle],
  );
  const review = query.data;
  const current =
    review?.candidates.find((c) => c.driverId === driver) ??
    (manual ? undefined : review?.candidates[0]);
  const manualHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (manual && manualHeading.current) {
      manualHeading.current.focus({ preventScroll: true });
      manualHeading.current.scrollIntoView({ block: 'nearest' });
    }
  }, [manual]);
  function openConfirmation() {
    if (!review || !current || current.status !== 'matched' || review.vehicleId !== vehicle) return;
    const selectedVehicle = vehicles.find((v) => v.id === vehicle);
    setProposal({
      tripId,
      editToken: trip.editToken,
      key: crypto.randomUUID(),
      driverId: current.driverId,
      vehicleId: vehicle,
      route: routeName,
      previousDriver: currentDriver,
      driver: current.name,
      previousVehicle: trip.vehicleId
        ? vehicleDescription(trip.vehiclePlate, review.currentVehicleOwner)
        : 'Unassigned',
      vehicle: vehicleDescription(selectedVehicle?.plate ?? null, review.proposedVehicleOwner),
    });
    setStale(false);
    setError('');
  }
  function reviewAgain() {
    setProposal(null);
    query.retry();
    refreshTrip();
  }
  async function confirm() {
    if (!proposal || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await session.client.PUT('/v1/ops/trips/{id}/assignment', {
        params: {
          path: { id: proposal.tripId },
          header: {
            ...opsHeaders,
            'If-Match': proposal.editToken,
            'Idempotency-Key': proposal.key,
          },
        },
        body: { driverId: proposal.driverId, vehicleId: proposal.vehicleId, confirmRelief: true },
      });
      if (r.error) {
        if ([404, 409, 412].includes(r.response.status)) setStale(true);
        throw Error(r.error.error.message);
      }
      if (!r.data) throw Error('Receipt unavailable. Retry to check the assignment.');
      assigned(r.data.data, proposal.previousDriver, proposal.driver);
    } catch (e) {
      setError(
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : 'Receipt unavailable. Retry to check the assignment.',
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const checkList = current && (
    <ul>
      {current.checks.map((c) => (
        <li key={c.key}>
          <span>{labels[c.key]}</span>
          <b>{c.state === 'met' ? 'Met' : c.state === 'failed' ? 'Failed' : 'Unknown'}</b>
        </li>
      ))}
    </ul>
  );
  const offeredVehicle = vehicles.find((v) => v.id === vehicle);
  return (
    <div className="rk-relief-review">
      {manual ? (
        <div className="rk-panel-heading">
          <div>
            <h2 tabIndex={-1} ref={manualHeading}>
              Manual reassignment
            </h2>
            <span>Choose a relief crew for {routeName}</span>
          </div>
          {review && !query.error && (
            <span className="rk-count">
              {review.candidates.filter((candidate) => candidate.status === 'matched').length}{' '}
              available{review.total > review.candidates.length ? ' shown' : ''}
            </span>
          )}
        </div>
      ) : (
        <h3>Compare relief drivers</h3>
      )}
      <label>
        Proposed vehicle
        <select
          value={vehicle}
          onChange={(e) => {
            setVehicle(e.target.value);
            if (manual) setDriver('');
          }}
        >
          <option value={assignedVehicle ?? ''}>
            {assignedVehicle ? 'Current vehicle' : 'Choose a vehicle'}
          </option>
          {vehicles
            .filter((v) => !v.archived && v.id !== assignedVehicle)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate} · {v.capacity} seats
              </option>
            ))}
        </select>
      </label>
      <ReadState
        query={query}
        empty={review && !review.total ? 'No alternative drivers in the roster.' : undefined}
      />
      {manual && review && !query.error && (
        <fieldset className="rk-manual-options">
          <legend>Relief crews</legend>
          {review.candidates.map((candidate) => (
            <label
              className="rk-manual-option"
              key={candidate.driverId}
              data-selected={driver === candidate.driverId}
            >
              <input
                type="radio"
                name="manual-relief-driver"
                checked={driver === candidate.driverId}
                value={candidate.driverId}
                onChange={() => setDriver(candidate.driverId)}
              />
              <span>
                <strong>{candidate.name}</strong>
                <small>
                  {offeredVehicle?.plate ?? 'Vehicle unreported'} · {candidate.percent}% verified
                </small>
              </span>
              <span className="rk-queue-status" data-confirmed={candidate.status === 'matched'}>
                {driver === candidate.driverId
                  ? 'Selected'
                  : candidate.status === 'matched'
                    ? 'Available'
                    : candidate.status === 'unavailable'
                      ? 'Conflict'
                      : 'Unverified'}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {current && review && (
        <>
          {!manual && (
            <label>
              Relief driver
              <select value={current.driverId} onChange={(e) => setDriver(e.target.value)}>
                {review.candidates.map((c) => (
                  <option value={c.driverId} key={c.driverId}>
                    {c.name} · {c.percent}% verified
                  </option>
                ))}
              </select>
            </label>
          )}
          <strong>
            {current.passed} of {current.total} assignment checks met · {current.percent}%
          </strong>
          <small>
            {current.status === 'matched'
              ? 'All checks met'
              : current.status === 'unavailable'
                ? 'Assignment conflict'
                : 'Needs confirmation'}{' '}
            · Checked {formatAccraClock(review.checkedAt)}
          </small>
          {manual ? (
            <details className="rk-manual-checks">
              <summary>Assignment checks</summary>
              {checkList}
            </details>
          ) : (
            checkList
          )}
          {review.total > review.candidates.length && (
            <small>
              Showing the top {review.candidates.length} of {review.total} drivers.
            </small>
          )}
        </>
      )}
      {(manual || current) && (
        <Button
          appearance="primary"
          className={manual ? 'rk-manual-submit' : undefined}
          disabled={
            !current ||
            current.status !== 'matched' ||
            !vehicle ||
            review?.vehicleId !== vehicle ||
            query.loading ||
            !!query.error
          }
          onClick={openConfirmation}
        >
          {manual ? 'Assign selected crew' : 'Assign relief'}
        </Button>
      )}
      {manual && (
        <Button className="rk-manual-secondary" disabled={!driver} onClick={() => setDriver('')}>
          Clear selection
        </Button>
      )}
      {proposal && (
        <ReviewDialog
          title="Confirm relief reassignment?"
          subtitle={proposal.route}
          stage="form"
          busy={busy}
          close={stale ? reviewAgain : () => setProposal(null)}
          footer={
            <>
              <button
                type="button"
                disabled={busy}
                onClick={stale ? reviewAgain : () => setProposal(null)}
              >
                Cancel
              </button>
              {stale ? (
                <button type="button" onClick={reviewAgain}>
                  Review updated checks
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => void confirm()}>
                  {busy ? 'Confirming…' : 'Confirm reassignment'}
                </button>
              )}
            </>
          }
        >
          <dl className="relief-comparison">
            <div>
              <dt>Route</dt>
              <dd>{proposal.route}</dd>
            </div>
            <div>
              <dt>Driver change</dt>
              <dd>
                {proposal.previousDriver} → {proposal.driver}
              </dd>
            </div>
            <div>
              <dt>Vehicle and operator</dt>
              <dd>
                {proposal.previousVehicle} → {proposal.vehicle}
              </dd>
            </div>
          </dl>
          <p>Confirm to assign the proposed relief crew to this trip.</p>
          {error && (
            <p role="alert" ref={alert}>
              {error}
            </p>
          )}
        </ReviewDialog>
      )}
      <Button appearance="subtle" onClick={query.retry}>
        Refresh checks
      </Button>
      <Button
        className={manual ? 'rk-manual-secondary' : undefined}
        appearance="subtle"
        onClick={cancel}
      >
        {manual ? 'Back to unassigned trips' : 'Back to current assignment'}
      </Button>
    </div>
  );
}
