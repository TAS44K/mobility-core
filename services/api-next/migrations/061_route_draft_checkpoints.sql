-- Editable work belongs to the operator and one travel direction.
CREATE TABLE app.route_draft_checkpoints (
  pattern_id uuid NOT NULL REFERENCES app.route_patterns(id) ON DELETE CASCADE,
  operator_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  draft jsonb CHECK (draft IS NULL OR jsonb_typeof(draft) = 'object'),
  saved_at timestamptz DEFAULT clock_timestamp(),
  CHECK ((draft IS NULL) = (saved_at IS NULL)),
  PRIMARY KEY (pattern_id, operator_id)
);

ALTER TABLE app.transport_commands DROP CONSTRAINT transport_commands_operation_check;
ALTER TABLE app.transport_commands ADD CONSTRAINT transport_commands_operation_check CHECK
  (operation IN ('createSchedule','createTrip','assignTrip','rescheduleTrip','cancelTrip',
   'startTrip','completeTrip','recordArrival','createRoute','updateRoute','createStop',
   'updateStop','createPattern','createPatternVersion','publishPatternVersion',
   'createVehicle','updateVehicle','reportIncident','decideIncident',
   'createDriverRequest','withdrawDriverRequest','decideDriverRequest',
   'recordPosition','createTraceHold','releaseTraceHold',
   'runRouteLearning','runGpsRetention','startOpsConversation','sendOpsMessage','readOpsMessages','saveRouteDraftCheckpoint'));
