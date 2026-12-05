ALTER TABLE app.fleet_operators
  ADD COLUMN operating_pool text CHECK (char_length(btrim(operating_pool)) BETWEEN 1 AND 200),
  ADD COLUMN depot text CHECK (char_length(btrim(depot)) BETWEEN 1 AND 200),
  ADD COLUMN record_responsibility text CHECK (char_length(btrim(record_responsibility)) BETWEEN 1 AND 500),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN indexed_at timestamptz NOT NULL DEFAULT clock_timestamp();

CREATE INDEX fleet_company_directory_idx ON app.fleet_operators (indexed_at DESC, id DESC);

-- The audit records who edited which fields, without copying contact details to a permanent log.
CREATE TABLE app.fleet_company_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES app.fleet_operators(id),
  actor_user_id uuid NOT NULL REFERENCES app.users(id),
  command_id uuid NOT NULL UNIQUE,
  changed_fields text[] NOT NULL CHECK (cardinality(changed_fields) > 0),
  version integer NOT NULL CHECK (version > 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, version)
);
CREATE TRIGGER fleet_company_events_append_only BEFORE UPDATE OR DELETE ON app.fleet_company_events
  FOR EACH ROW EXECUTE FUNCTION app.append_only();

ALTER TABLE app.transport_commands DROP CONSTRAINT transport_commands_operation_check;
ALTER TABLE app.transport_commands ADD CONSTRAINT transport_commands_operation_check CHECK
  (operation IN ('createSchedule','createTrip','assignTrip','rescheduleTrip','cancelTrip',
   'startTrip','completeTrip','recordArrival','createRoute','updateRoute','createStop',
   'updateStop','createPattern','createPatternVersion','publishPatternVersion',
   'createVehicle','updateVehicle','reportIncident','decideIncident',
   'createDriverRequest','withdrawDriverRequest','decideDriverRequest',
   'recordPosition','createTraceHold','releaseTraceHold',
   'runRouteLearning','runGpsRetention','startOpsConversation','sendOpsMessage','readOpsMessages','saveRouteDraftCheckpoint','updateOpsFleetCompany'));
