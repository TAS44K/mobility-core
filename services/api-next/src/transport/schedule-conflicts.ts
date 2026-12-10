// Evaluate all assigned counterparts for a departure in the same database snapshot as the
// board row. A search filter, a pagination cursor and midnight do not bound a crew assignment.
export const dispatchConflictJoin = `
  JOIN app.service_schedules own_schedule ON own_schedule.id=t.schedule_id
  CROSS JOIN LATERAL (
    SELECT
      CASE WHEN bool_or(interval_conflict) FILTER (WHERE same_driver) THEN true
           WHEN count(*) FILTER (WHERE same_driver AND interval_conflict IS NULL)>0 THEN NULL
           ELSE false END AS driver,
      CASE WHEN bool_or(interval_conflict) FILTER (WHERE same_vehicle) THEN true
           WHEN count(*) FILTER (WHERE same_vehicle AND interval_conflict IS NULL)>0 THEN NULL
           ELSE false END AS vehicle
    FROM (
      SELECT other.assigned_driver_id=t.assigned_driver_id AS same_driver,
             other.vehicle_id=t.vehicle_id AS same_vehicle,
             CASE WHEN t.scheduled_at=other.scheduled_at THEN true
                  WHEN t.scheduled_at<other.scheduled_at THEN
                    CASE WHEN t.status='active' THEN t.planned_terminal_arrival_at
                         ELSE t.scheduled_at+make_interval(mins=>own_schedule.planned_duration_minutes) END > other.scheduled_at
                  ELSE
                    CASE WHEN other.status='active' THEN other.planned_terminal_arrival_at
                         ELSE other.scheduled_at+make_interval(mins=>other_schedule.planned_duration_minutes) END > t.scheduled_at
             END AS interval_conflict
      FROM app.trips other
      JOIN app.service_schedules other_schedule ON other_schedule.id=other.schedule_id
      WHERE t.status IN ('scheduled','active') AND other.status IN ('scheduled','active')
        AND other.id<>t.id
        AND (other.assigned_driver_id=t.assigned_driver_id OR other.vehicle_id=t.vehicle_id)
        -- Recorded running times are constrained to at most 1440 minutes.
        AND other.scheduled_at>t.scheduled_at-interval '24 hours'
        AND other.scheduled_at<t.scheduled_at+interval '24 hours'
    ) AS comparisons
  ) AS conflict
`;
