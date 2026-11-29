-- Capture capacity once at departure. A later vehicle edit cannot rewrite completed services.
ALTER TABLE app.trips ADD COLUMN departure_seat_capacity integer CHECK(departure_seat_capacity BETWEEN 1 AND 500);
CREATE FUNCTION app.record_departure_seats() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='scheduled' AND NEW.status='active' AND NEW.vehicle_id IS NOT NULL THEN
    SELECT capacity INTO NEW.departure_seat_capacity FROM app.vehicles WHERE id=NEW.vehicle_id FOR SHARE;
  ELSE
    NEW.departure_seat_capacity=OLD.departure_seat_capacity;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER save_departure_capacity BEFORE UPDATE ON app.trips
FOR EACH ROW EXECUTE FUNCTION app.record_departure_seats();
