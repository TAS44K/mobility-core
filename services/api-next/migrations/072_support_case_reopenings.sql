-- Keep the actual closure fields before the open queue clears them.
CREATE TABLE app.support_case_reopenings (
  command_id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES app.support_cases(id),
  reopened_by uuid NOT NULL REFERENCES app.users(id),
  previous_closed_at timestamptz NOT NULL,
  previous_resolution text CHECK (length(previous_resolution) BETWEEN 1 AND 2000),
  previous_owner_id uuid REFERENCES app.users(id),
  closed_case_version integer,
  reopen_reason text CHECK (length(reopen_reason) BETWEEN 1 AND 2000),
  UNIQUE (case_id,closed_case_version),
  FOREIGN KEY (case_id,closed_case_version) REFERENCES app.support_case_events(case_id,case_version),
  FOREIGN KEY (command_id,reopened_by) REFERENCES app.transport_commands(id,actor_user_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE FUNCTION app.guard_support_reopening() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.reopen_reason IS NULL AND NEW.previous_resolution IS NULL
    AND (to_jsonb(NEW)-'reopen_reason'-'previous_resolution')=(to_jsonb(OLD)-'reopen_reason'-'previous_resolution')
    AND EXISTS (SELECT 1 FROM app.support_cases WHERE id=OLD.case_id AND person_id IS NULL)
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Historical support closure cannot be rewritten' USING ERRCODE='42501';
END $$;
CREATE TRIGGER retain_support_reopening BEFORE UPDATE OR DELETE ON app.support_case_reopenings
  FOR EACH ROW EXECUTE FUNCTION app.guard_support_reopening();

CREATE FUNCTION app.redact_support_reopening_notes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.support_case_reopenings SET reopen_reason=NULL,previous_resolution=NULL WHERE case_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER support_case_reopening_erasure AFTER UPDATE OF person_id ON app.support_cases
  FOR EACH ROW WHEN (OLD.person_id IS NOT NULL AND NEW.person_id IS NULL)
  EXECUTE FUNCTION app.redact_support_reopening_notes();

ALTER TABLE app.support_case_events DROP CONSTRAINT support_case_events_action_check;
ALTER TABLE app.support_case_events ADD CONSTRAINT support_case_events_action_check CHECK
  (action IN ('created','claimed','escalated','reviewed','closed','handoff_requested','handoff_accepted','handoff_declined','call_recorded','reopened'));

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
   'requestOpsSupportHandoff','decideOpsSupportHandoff','recordOpsSupportCall','reopenOpsSupportCase'));
