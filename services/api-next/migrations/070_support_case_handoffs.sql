CREATE TABLE app.support_case_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES app.support_cases(id),
  requester_id uuid NOT NULL REFERENCES app.users(id),
  recipient_id uuid NOT NULL REFERENCES app.users(id),
  reason text CHECK (length(reason) BETWEEN 1 AND 2000),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decision text CHECK (decision IN ('accept','decline')),
  decision_reason text CHECK (length(decision_reason) BETWEEN 1 AND 2000),
  decided_at timestamptz,
  superseded_at timestamptz,
  CHECK (requester_id <> recipient_id),
  CHECK ((decision IS NULL) = (decided_at IS NULL)),
  CHECK (num_nonnulls(decided_at,superseded_at) <= 1),
  CHECK (decision_reason IS NULL OR decision IS NOT DISTINCT FROM 'decline'),
  UNIQUE (case_id,id)
);
CREATE UNIQUE INDEX support_case_pending_handoff ON app.support_case_handoffs(case_id)
  WHERE decided_at IS NULL AND superseded_at IS NULL;
CREATE INDEX support_case_latest_handoff ON app.support_case_handoffs(case_id,requested_at DESC,id DESC);

ALTER TABLE app.support_case_events DROP CONSTRAINT support_case_events_action_check;
ALTER TABLE app.support_case_events ADD CONSTRAINT support_case_events_action_check CHECK
  (action IN ('created','claimed','escalated','reviewed','closed','handoff_requested','handoff_accepted','handoff_declined'));
ALTER TABLE app.support_case_events ADD COLUMN handoff_id uuid,
  ADD FOREIGN KEY (case_id,handoff_id) REFERENCES app.support_case_handoffs(case_id,id),
  ADD CHECK ((action IN ('handoff_requested','handoff_accepted','handoff_declined')) = (handoff_id IS NOT NULL));

-- Keep immutable staff actions while the existing rider erasure removes the associated notes.
CREATE FUNCTION app.redact_support_handoff_notes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.support_case_handoffs SET reason=NULL,decision_reason=NULL,
    superseded_at=CASE WHEN decided_at IS NULL THEN coalesce(superseded_at,clock_timestamp()) ELSE superseded_at END
    WHERE case_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER support_case_handoff_erasure AFTER UPDATE OF person_id ON app.support_cases
  FOR EACH ROW WHEN (OLD.person_id IS NOT NULL AND NEW.person_id IS NULL)
  EXECUTE FUNCTION app.redact_support_handoff_notes();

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
   'requestOpsSupportHandoff','decideOpsSupportHandoff'));
