CREATE TABLE app.route_partner_assignment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES app.routes(id),
  trip_id uuid NOT NULL REFERENCES app.trips(id),
  previous_operator_id uuid REFERENCES app.fleet_operators(id),
  operator_id uuid NOT NULL REFERENCES app.fleet_operators(id),
  vehicle_id uuid NOT NULL REFERENCES app.vehicles(id),
  actor_user_id uuid NOT NULL REFERENCES app.users(id),
  command_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX route_partner_assignment_history ON app.route_partner_assignment_events(route_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS vehicle_partner_trip_window ON app.trips(vehicle_id, scheduled_at) WHERE status IN ('scheduled','active');
CREATE TRIGGER route_partner_assignment_history_append_only BEFORE UPDATE OR DELETE ON app.route_partner_assignment_events
  FOR EACH ROW EXECUTE FUNCTION app.append_only();
