import type { components } from '../generated/api';

type Run = components['schemas']['OpsOverview']['trips'][number];
type ServiceDay = components['schemas']['OpsRouteServiceDay']['routes'][number];

export function vehicleFacts(runs: Run[] | null, partner: string | null = null) {
  const vehicles = new Map<string, number | null>();
  for (const run of runs ?? []) {
    if (run.status !== 'active' || !run.vehicleId) continue;
    const previous = vehicles.get(run.vehicleId);
    vehicles.set(
      run.vehicleId,
      previous !== undefined && previous !== run.capacity ? null : run.capacity,
    );
  }
  const capacities = [...vehicles.values()];
  const average =
    capacities.length && capacities.every((value): value is number => value != null)
      ? Math.round((10 * capacities.reduce((sum, value) => sum + value, 0)) / capacities.length) /
        10
      : null;
  return [
    ['Operating partner', partner],
    ['Active fleet', runs ? vehicles.size : null],
    ['Average capacity', average === null ? null : average + ' seats'],
  ] as const;
}

export function capacityStatus(runs: Run[] | null) {
  if (!runs) return null;
  const open = runs.filter((run) => run.status === 'scheduled' || run.status === 'active');
  if (open.some((run) => run.capacity != null && run.confirmed > run.capacity))
    return 'Over capacity';
  if (!open.length || open.some((run) => !run.vehicleId || run.capacity == null)) return null;
  return open.some((run) => run.confirmed === run.capacity) ? 'At capacity' : 'Seats available';
}

export function arrivalHealth(row: ServiceDay | undefined) {
  if (!row || !row.measuredArrivals) return null;
  if (row.onTimeArrivals < row.measuredArrivals) return 'Late arrival recorded';
  return row.measuredArrivals === row.completed ? 'On time' : null;
}
