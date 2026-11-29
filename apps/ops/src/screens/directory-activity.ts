import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { useQuery } from '../hooks/useQuery';
import type { components } from '../generated/api';
type Run = components['schemas']['OpsOverview']['trips'][number];
export function useDirectoryActivity() {
  const { session } = useAuth();
  const date = new Date().toISOString().slice(0, 10);
  return useQuery<Run[]>(
    async (signal) => {
      const windows = await Promise.all(
        (['morning', 'evening'] as const).map((window) =>
          session.client.GET('/v1/ops/overview', {
            params: { header: opsHeaders, query: { window, date } },
            signal,
          }),
        ),
      );
      const byId = new Map<string, Run>();
      for (const w of windows) {
        if (w.error) throw Error(w.error.error.message);
        if (!Array.isArray(w.data?.data?.trips)) throw Error('The service board is unavailable.');
        for (const trip of w.data.data.trips) byId.set(trip.tripId, trip);
      }
      return [...byId.values()];
    },
    [session, date],
  );
}
export function projectedRuns(runs: Run[]) {
  return runs.flatMap((r) =>
    r.lastPosition && r.status === 'active'
      ? [
          {
            id: r.tripId,
            label: [r.vehiclePlate, r.routeName].filter(Boolean).join(' · '),
            state: r.badge,
            ...r.lastPosition,
          },
        ]
      : [],
  );
}
