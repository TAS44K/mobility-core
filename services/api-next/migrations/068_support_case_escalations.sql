CREATE TABLE app.support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  person_id uuid REFERENCES app.users(id),
  related_case_id uuid REFERENCES app.support_cases(id),
  route_id uuid REFERENCES app.routes(id),
  subject text,
  category text NOT NULL CHECK (category IN ('account_booking','journey','payment','access','other')),
  priority text NOT NULL CHECK (priority IN ('normal','high','urgent')),
  description text,
  owner_id uuid REFERENCES app.users(id),
  closed_at timestamptz,
  closure_note text CHECK (length(closure_note) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK ((person_id IS NULL AND subject IS NULL AND description IS NULL) OR
    (person_id IS NOT NULL AND subject IS NOT NULL AND length(subject) BETWEEN 1 AND 160
     AND description IS NOT NULL AND length(description) BETWEEN 1 AND 2000))
);
CREATE INDEX support_cases_queue ON app.support_cases(created_at DESC,id DESC);
CREATE INDEX support_cases_person ON app.support_cases(person_id);
CREATE INDEX support_open_cases_by_person ON app.support_cases(person_id,created_at DESC,id DESC) WHERE closed_at IS NULL;

CREATE TABLE app.support_case_escalations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES app.support_cases(id),
  supervisor_id uuid NOT NULL REFERENCES app.users(id),
  priority text NOT NULL CHECK (priority IN ('normal','high','urgent')),
  reason text CHECK (length(reason) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_at timestamptz,
  superseded_at timestamptz,
  CHECK (num_nonnulls(reviewed_at,superseded_at) <= 1),
  UNIQUE (case_id,id)
);
CREATE UNIQUE INDEX support_case_pending_escalation ON app.support_case_escalations(case_id)
  WHERE reviewed_at IS NULL AND superseded_at IS NULL;
CREATE INDEX support_case_supervisor_inbox ON app.support_case_escalations(supervisor_id,case_id)
  WHERE reviewed_at IS NULL AND superseded_at IS NULL;

CREATE TABLE app.support_case_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES app.support_cases(id),
  actor_user_id uuid NOT NULL REFERENCES app.users(id),
  command_id uuid NOT NULL UNIQUE,
  action text NOT NULL CHECK (action IN ('created','claimed','escalated','reviewed','closed')),
  escalation_id uuid,
  case_version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (case_id,case_version),
  FOREIGN KEY (case_id,escalation_id) REFERENCES app.support_case_escalations(case_id,id),
  FOREIGN KEY (command_id,actor_user_id) REFERENCES app.transport_commands(id,actor_user_id)
    DEFERRABLE INITIALLY DEFERRED,
  CHECK ((action IN ('escalated','reviewed')) = (escalation_id IS NOT NULL))
);
CREATE TRIGGER support_case_events_append_only BEFORE UPDATE OR DELETE ON app.support_case_events
  FOR EACH ROW EXECUTE FUNCTION app.append_only();

-- Erasure removes case text and the rider link. Immutable event rows contain staff IDs and actions only.
CREATE FUNCTION app.redact_rider_support_cases() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.support_case_escalations SET reason=NULL,
    superseded_at=CASE WHEN reviewed_at IS NULL THEN coalesce(superseded_at,clock_timestamp()) ELSE superseded_at END
    WHERE case_id IN (SELECT id FROM app.support_cases WHERE person_id=NEW.id);
  UPDATE app.support_cases SET person_id=NULL,route_id=NULL,subject=NULL,description=NULL,closure_note=NULL,version=version+1
    WHERE person_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER support_case_rider_erasure AFTER UPDATE OF deleted_at ON app.users
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION app.redact_rider_support_cases();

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
   'escalateOpsSupportCase','reviewOpsSupportEscalation','closeOpsSupportCase'));
