-- Only a case and staff-reported facts are retained. The dial string stays on the contact source.
CREATE TABLE app.support_case_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES app.support_cases(id),
  participant_kind text NOT NULL CHECK (participant_kind IN ('rider','driver')),
  recorded_by uuid NOT NULL REFERENCES app.users(id),
  command_id uuid NOT NULL UNIQUE,
  outcome text NOT NULL CHECK (outcome IN ('ended','no_answer','failed','cancelled')),
  occurred_at timestamptz,
  duration_seconds integer CHECK (duration_seconds >= 0),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (duration_seconds IS NULL OR outcome='ended'),
  CHECK (occurred_at IS NULL OR occurred_at<=recorded_at),
  FOREIGN KEY (command_id,recorded_by) REFERENCES app.transport_commands(id,actor_user_id)
    DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX support_case_call_history ON app.support_case_calls(case_id,recorded_at DESC,id DESC);
CREATE TRIGGER retain_support_call BEFORE UPDATE OR DELETE ON app.support_case_calls
  FOR EACH ROW EXECUTE FUNCTION app.append_only();
ALTER TABLE app.support_case_events DROP CONSTRAINT support_case_events_action_check;
ALTER TABLE app.support_case_events ADD CONSTRAINT support_case_events_action_check CHECK
  (action IN ('created','claimed','escalated','reviewed','closed','handoff_requested','handoff_accepted','handoff_declined','call_recorded'));

ALTER TABLE app.transport_commands DROP CONSTRAINT transport_commands_operation_check;
ALTER TABLE app.transport_commands ADD CONSTRAINT transport_commands_operation_check CHECK
  (operation IN ('createSchedule','createTrip','assignTrip','rescheduleTrip','cancelTrip',
   'startTrip','completeTrip','recordArrival','createRoute','updateRoute','createStop',
   'updateStop','createPattern','createPatternVersion','publishPatternVersion',
   'createVehicle','updateVehicle','reportIncident','decideIncident',
   'createDriverRequest','withdrawDriverRequest','decideDriverRequest',
   'recordPosition','createTraceHold','releaseTraceHold','runRouteLearning','runGpsRetention',
   'startOpsConversation','sendOpsMessage','readOpsMessages','saveRouteDraftCheckpoint',
   'updateOpsFleetCompany','setOpsFleetAccess','createOpsSupportCase','claimOpsSupportCase',
   'escalateOpsSupportCase','reviewOpsSupportEscalation','closeOpsSupportCase',
   'requestOpsSupportHandoff','decideOpsSupportHandoff','recordOpsSupportCall'));
