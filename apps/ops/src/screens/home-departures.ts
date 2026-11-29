import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { readPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import { homeTrips } from './overview-view';

type Overview = components['schemas']['OpsOverview'];
type Departure = components['schemas']['OpsTrip'];

export function useHomeDepartures(overview: Overview | null) {
  const { session } = useAuth();
  const serviceDate = overview?.serviceDate;
  const trips = overview?.trips ?? [];
  const relevant = new Set(
    [...homeTrips(trips), ...trips.filter((t) => t.status === 'completed')].map((t) => t.tripId),
  );
  // Preserve a prior lookup across GPS polls. A new run or lifecycle transition refreshes it.
  const selection = trips
    .filter((t) => relevant.has(t.tripId))
    .map((t) => t.tripId + ':' + t.status)
    .sort()
    .join(',');
  return useQuery<Departure[]>(
    async (signal) => {
      if (!serviceDate || !relevant.size) return [];
      const remaining = new Set(relevant);
      const result: Departure[] = [];
      const pages = readPages<Departure>(async (cursor) => {
        const response = await session.client.GET('/v1/ops/trips', {
          params: {
            query: {
              fromDate: serviceDate,
              toDate: serviceDate,
              limit: 200,
              ...(cursor ? { cursor } : {}),
            },
            header: opsHeaders,
          },
          signal,
        });
        if (response.error) throw new Error(response.error.error.message);
        return response.data;
      });
      for await (const page of pages) {
        for (const item of page) if (remaining.delete(item.id)) result.push(item);
        if (!remaining.size) break;
      }
      return result;
    },
    [session, serviceDate, selection],
    Boolean(serviceDate && relevant.size),
  );
}

/** Only runs with a recorded start and scheduled minute are eligible. GPS freshness is independent. */
export function departureAdherence(overview: Overview | null, departures: Departure[] | null) {
  if (!overview || !departures) return null;
  const startedTrips = new Set(
    overview.trips
      .filter((t) => t.status === 'active' || t.status === 'completed')
      .map((t) => t.tripId),
  );
  let measured = 0;
  let onTime = 0;
  for (const trip of departures) {
    if (!startedTrips.has(trip.id) || !trip.startedAt) continue;
    const actual = Date.parse(trip.startedAt);
    const scheduled = Date.parse(trip.scheduledAt);
    if (!Number.isFinite(actual) || !Number.isFinite(scheduled)) continue;
    measured++;
    if (Math.floor(actual / 60000) <= Math.floor(scheduled / 60000)) onTime++;
  }
  return { measured, onTime, total: startedTrips.size };
}
