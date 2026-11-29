import type { components } from '../generated/api';
type Trip = components['schemas']['OpsTrip'];

/** A confirmed resource collision can be identified without assuming a journey duration. */
export function simultaneousAssignments(trips: Trip[]) {
  const firstTrip = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const trip of trips) {
    if (trip.status !== 'scheduled' && trip.status !== 'active') continue;
    const time = Date.parse(trip.scheduledAt);
    if (!Number.isFinite(time)) continue;
    for (const [kind, id] of [
      ['driver', trip.assignedDriverId],
      ['vehicle', trip.vehicleId],
    ] as const) {
      if (!id) continue;
      const key = [kind, id, time].join('/');
      const first = firstTrip.get(key);
      if (first && first !== trip.id) {
        conflicts.add(first);
        conflicts.add(trip.id);
      } else firstTrip.set(key, trip.id);
    }
  }
  return conflicts;
}
