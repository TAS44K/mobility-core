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

/** Older trip responses can establish an identical-start collision, but cannot certify a clear interval. */
export function assignmentConflict(
  trip: Trip,
  sameStart?: Set<string>,
): 'confirmed' | 'unknown' | 'clear' {
  if (trip.status !== 'scheduled' && trip.status !== 'active') return 'clear';
  const evidence = trip.scheduleConflict;
  if (evidence?.driver || evidence?.vehicle || sameStart?.has(trip.id)) return 'confirmed';
  if (
    (trip.assignedDriverId && evidence?.driver == null) ||
    (trip.vehicleId && evidence?.vehicle == null)
  )
    return 'unknown';
  return 'clear';
}

export function conflictLabel(trip: Trip) {
  const result = trip.scheduleConflict;
  if (result?.driver && result.vehicle) return 'Driver and vehicle overlap';
  if (result?.driver) return 'Driver overlap';
  if (result?.vehicle) return 'Vehicle overlap';
  return 'Schedule conflict';
}
