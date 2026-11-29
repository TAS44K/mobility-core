import { useState } from 'react';
import { Button } from '@fluentui/react-components';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import { formatAccraClock } from '../api/accra-time';
import { ReadState } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';

type Vehicle = components['schemas']['Vehicle'];
const labels = {
  driverCredentials: 'Linked driver, active sign-in and licence on file',
  confirmedWindow: 'Confirmed availability covers the trip',
  leaveClear: 'No approved leave during the trip',
  driverSchedule: 'Driver schedule is clear',
  vehicleSeats: 'Operating vehicle fits allocated riders',
  vehicleSchedule: 'Vehicle schedule is clear',
};
export function ReliefReview({
  tripId,
  assignedVehicle,
  vehicles,
  select,
  cancel,
}: {
  tripId: string;
  assignedVehicle: string | null;
  vehicles: Vehicle[];
  select: (driver: string, vehicle: string) => void;
  cancel: () => void;
}) {
  const { session } = useAuth();
  const [vehicle, setVehicle] = useState(assignedVehicle ?? '');
  const [driver, setDriver] = useState('');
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
  const current = review?.candidates.find((c) => c.driverId === driver) ?? review?.candidates[0];
  return (
    <div className="rk-relief-review">
      <h3>Compare relief drivers</h3>
      <label>
        Proposed vehicle
        <select value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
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
      {current && review && (
        <>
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
          <ul>
            {current.checks.map((c) => (
              <li key={c.key}>
                <span>{labels[c.key]}</span>
                <b>{c.state === 'met' ? 'Met' : c.state === 'failed' ? 'Failed' : 'Unknown'}</b>
              </li>
            ))}
          </ul>
          {review.total > review.candidates.length && (
            <small>
              Showing the top {review.candidates.length} of {review.total} drivers.
            </small>
          )}
          <Button
            appearance="primary"
            disabled={current.status !== 'matched' || !vehicle || query.loading || !!query.error}
            onClick={() => select(current.driverId, vehicle)}
          >
            Review assignment
          </Button>
        </>
      )}
      <Button onClick={query.retry}>Refresh checks</Button>
      <Button appearance="subtle" onClick={cancel}>
        Back to current assignment
      </Button>
    </div>
  );
}
