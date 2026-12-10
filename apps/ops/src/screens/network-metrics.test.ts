import { describe, expect, it } from 'vitest';
import type { components } from '../generated/api';
import { departureAdherence } from './home-departures';
import { simultaneousAssignments } from './dispatch-conflicts';
type Trip = components['schemas']['OpsTrip'];
type Overview = components['schemas']['OpsOverview'];
const scheduledAt = '2026-11-29T06:00:00Z';
const row = (id: string, fields: Partial<Trip> = {}) =>
  ({ id, scheduledAt, status: 'active', ...fields }) as Trip;

describe('measured operations metrics', () => {
  it('measures recorded starts in the service window and exposes missing coverage', () => {
    const overview = {
      trips: ['a', 'b', 'c'].map((tripId) => ({ tripId, status: 'active', badge: 'on_time' })),
    } as Overview;
    expect(
      departureAdherence(overview, [
        row('a', { startedAt: '2026-11-29T06:00:09Z' }),
        row('b', { startedAt: '2026-11-29T06:02:00Z' }),
        row('c', { startedAt: null }),
        row('other', { startedAt: scheduledAt }),
      ]),
    ).toEqual({ measured: 2, onTime: 1, total: 3 });
    expect(departureAdherence(overview, null)).toBeNull();
  });
  it('counts each affected run once and ignores cancelled runs or unassigned resources', () => {
    const trips = [
      row('a', { vehicleId: 'v', assignedDriverId: 'd' }),
      row('b', { vehicleId: 'v', assignedDriverId: 'd' }),
      row('c', { vehicleId: 'v', status: 'cancelled' }),
      row('d', { vehicleId: 'v', scheduledAt: '2026-11-29T08:30:00Z' }),
      row('e'),
    ];
    expect([...simultaneousAssignments(trips)].sort()).toEqual(['a', 'b']);
  });
});
