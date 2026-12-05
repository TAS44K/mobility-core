-- Seven elapsed days includes the exact boundary. Both inputs are database times.
CREATE FUNCTION app.support_reopen_requires_review(closed_at timestamptz, evaluated_at timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT evaluated_at-closed_at > interval '168 hours'
$$;

ALTER TABLE app.support_case_reopenings ADD COLUMN details text CHECK(length(details) BETWEEN 1 AND 2000);
CREATE OR REPLACE FUNCTION app.guard_support_reopening() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.reopen_reason IS NULL AND NEW.previous_resolution IS NULL AND NEW.details IS NULL
    AND (to_jsonb(NEW)-'reopen_reason'-'previous_resolution'-'details')=(to_jsonb(OLD)-'reopen_reason'-'previous_resolution'-'details')
    AND EXISTS (SELECT 1 FROM app.support_cases WHERE id=OLD.case_id AND person_id IS NULL)
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Historical support closure cannot be rewritten' USING ERRCODE='42501';
END $$;

CREATE TABLE app.support_reopen_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES app.support_cases(id),
  closure_at timestamptz NOT NULL,
  requester_id uuid NOT NULL REFERENCES app.users(id),
  supervisor_id uuid NOT NULL REFERENCES app.users(id),
  reopen_reason text CHECK(length(reopen_reason) BETWEEN 1 AND 2000),
  details text CHECK(length(details) BETWEEN 1 AND 2000),
  review_reason text CHECK(length(review_reason) BETWEEN 1 AND 2000),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_command uuid NOT NULL UNIQUE,
  decided_at timestamptz,
  decision text CHECK(decision IN ('approve','decline')),
  decision_reason text CHECK(length(decision_reason) BETWEEN 1 AND 2000),
  decision_command uuid UNIQUE,
  superseded_at timestamptz,
  UNIQUE(case_id,id),
  CHECK(requester_id<>supervisor_id),
  CHECK((decision IS NULL)=(decided_at IS NULL) AND (decision IS NULL)=(decision_command IS NULL)),
  CHECK(num_nonnulls(decided_at,superseded_at)<=1),
  CHECK(decision_reason IS NULL OR decision IS NOT DISTINCT FROM 'decline'),
  FOREIGN KEY(request_command,requester_id) REFERENCES app.transport_commands(id,actor_user_id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(decision_command,supervisor_id) REFERENCES app.transport_commands(id,actor_user_id) DEFERRABLE INITIALLY DEFERRED
);
-- The request is an audit record. Only the initial decision, replacement of an
-- inactive recipient, and erasure of a deleted participant's notes may update it.
CREATE FUNCTION app.guard_support_reopen_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.reopen_reason IS NULL AND NEW.details IS NULL AND NEW.review_reason IS NULL AND NEW.decision_reason IS NULL
      AND (to_jsonb(NEW)-'reopen_reason'-'details'-'review_reason'-'decision_reason')=(to_jsonb(OLD)-'reopen_reason'-'details'-'review_reason'-'decision_reason')
      AND EXISTS(SELECT 1 FROM app.support_cases WHERE id=OLD.case_id AND person_id IS NULL)
    THEN RETURN NEW; END IF;

    IF OLD.decided_at IS NULL AND OLD.superseded_at IS NULL
      AND (to_jsonb(NEW)-'decided_at'-'decision'-'decision_reason'-'decision_command'-'superseded_at')
        =(to_jsonb(OLD)-'decided_at'-'decision'-'decision_reason'-'decision_command'-'superseded_at')
      AND (NEW.superseded_at IS NOT NULL OR (NEW.decided_at IS NOT NULL AND (NEW.decision='approve' OR NEW.decision_reason IS NOT NULL)))
    THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Historical support reopening request cannot be rewritten' USING ERRCODE='42501';
END $$;
CREATE TRIGGER retain_support_reopen_review BEFORE UPDATE OR DELETE ON app.support_reopen_reviews
  FOR EACH ROW EXECUTE FUNCTION app.guard_support_reopen_review();

CREATE UNIQUE INDEX support_reopen_pending ON app.support_reopen_reviews(case_id)
  WHERE decided_at IS NULL AND superseded_at IS NULL;
CREATE INDEX support_reopen_latest ON app.support_reopen_reviews(case_id,requested_at DESC,id DESC);
CREATE INDEX support_case_latest_reopening_event ON app.support_case_events(case_id,case_version DESC)
  WHERE action='reopened';
CREATE INDEX support_case_last_lifecycle_event ON app.support_case_events(case_id,case_version DESC)
  WHERE action IN ('closed','reopened');

CREATE OR REPLACE FUNCTION app.redact_support_reopening_notes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.support_case_reopenings SET reopen_reason=NULL,previous_resolution=NULL,details=NULL WHERE case_id=NEW.id;
  UPDATE app.support_reopen_reviews SET reopen_reason=NULL,details=NULL,review_reason=NULL,decision_reason=NULL WHERE case_id=NEW.id;
  RETURN NEW;
END $$;

ALTER TABLE app.support_case_events ADD COLUMN reopen_review_id uuid,
  ADD FOREIGN KEY(case_id,reopen_review_id) REFERENCES app.support_reopen_reviews(case_id,id),
  ADD CHECK ((action IN ('reopen_review_requested','reopen_review_declined') AND reopen_review_id IS NOT NULL)
    OR action='reopened' OR (action NOT IN ('reopen_review_requested','reopen_review_declined') AND reopen_review_id IS NULL));
ALTER TABLE app.support_case_events DROP CONSTRAINT support_case_events_action_check;
ALTER TABLE app.support_case_events ADD CONSTRAINT support_case_events_action_check CHECK
  (action IN ('created','claimed','escalated','reviewed','closed','handoff_requested','handoff_accepted','handoff_declined','call_recorded','reopened','reopen_review_requested','reopen_review_declined'));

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
   'requestOpsSupportHandoff','decideOpsSupportHandoff','recordOpsSupportCall','reopenOpsSupportCase','requestOpsSupportReopenReview','decideOpsSupportReopenReview'));
