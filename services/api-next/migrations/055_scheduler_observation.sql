-- Fixed group names lead the index, never the timestamped slot or rider data.
-- Metrics read a bounded recent window and cache first activation per process.
CREATE INDEX maintenance_scheduler_group_recent
  ON app.maintenance_run_starts ((split_part(operation, ':', 2)), started_at DESC, id DESC)
  WHERE origin = 'worker' AND operation LIKE 'scheduler:%';
