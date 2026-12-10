-- Each service sets its own planned running time. Older schedules have no implied target.
ALTER TABLE app.service_schedules ADD COLUMN planned_duration_minutes integer
  CHECK (planned_duration_minutes BETWEEN 1 AND 1440);
ALTER TABLE app.trips ADD COLUMN planned_terminal_arrival_at timestamptz
  CHECK (isfinite(planned_terminal_arrival_at));

CREATE FUNCTION app.capture_terminal_arrival_target() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.planned_terminal_arrival_at := NULL;
  ELSIF OLD.status = 'scheduled' AND NEW.status = 'active' THEN
    SELECT NEW.scheduled_at + make_interval(mins => s.planned_duration_minutes)
    INTO NEW.planned_terminal_arrival_at FROM app.service_schedules s WHERE s.id=NEW.schedule_id FOR SHARE;
  ELSE
    NEW.planned_terminal_arrival_at := OLD.planned_terminal_arrival_at;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capture_terminal_arrival_target BEFORE INSERT OR UPDATE ON app.trips
FOR EACH ROW EXECUTE FUNCTION app.capture_terminal_arrival_target();

CREATE INDEX trip_latest_stop_report ON app.trip_events(trip_id,created_at DESC,id DESC)
WHERE operation IN ('arrive','correct_arrival');
