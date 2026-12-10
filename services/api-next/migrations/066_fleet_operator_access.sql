ALTER TABLE app.auth_sessions DROP CONSTRAINT auth_sessions_issued_for_check;
ALTER TABLE app.auth_sessions ADD CONSTRAINT auth_sessions_issued_for_check
  CHECK (issued_for IN ('interactive','maintenance','fleet_operator'));

CREATE TABLE app.fleet_operator_memberships (
  user_id uuid PRIMARY KEY REFERENCES app.users(id),
  company_id uuid NOT NULL REFERENCES app.fleet_operators(id),
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz
);
CREATE INDEX active_fleet_operator_members ON app.fleet_operator_memberships(company_id,user_id) WHERE revoked_at IS NULL;
CREATE TABLE app.fleet_operator_access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES app.users(id),
  subject_id uuid NOT NULL REFERENCES app.users(id),
  company_id uuid NOT NULL REFERENCES app.fleet_operators(id),
  decision text NOT NULL CHECK (decision IN ('grant','revoke')),
  command_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER fleet_access_events_append_only BEFORE UPDATE OR DELETE ON app.fleet_operator_access_events
  FOR EACH ROW EXECUTE FUNCTION app.append_only();

ALTER TABLE app.transport_commands DROP CONSTRAINT transport_commands_operation_check;
ALTER TABLE app.transport_commands ADD CONSTRAINT transport_commands_operation_check CHECK
  (operation IN ('createSchedule','createTrip','assignTrip','rescheduleTrip','cancelTrip',
   'startTrip','completeTrip','recordArrival','createRoute','updateRoute','createStop',
   'updateStop','createPattern','createPatternVersion','publishPatternVersion',
   'createVehicle','updateVehicle','reportIncident','decideIncident',
   'createDriverRequest','withdrawDriverRequest','decideDriverRequest',
   'recordPosition','createTraceHold','releaseTraceHold',
   'runRouteLearning','runGpsRetention','startOpsConversation','sendOpsMessage','readOpsMessages',
   'saveRouteDraftCheckpoint','updateOpsFleetCompany','setOpsFleetAccess'));
