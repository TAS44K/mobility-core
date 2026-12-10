-- Each review covers one explicit operation and identifies its responsible reviewer.
CREATE TABLE app.ops_access_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES app.users(id), reviewer_id uuid NOT NULL REFERENCES app.users(id),
  kind text NOT NULL CHECK (kind IN ('request','renewal')),
  scope text NOT NULL CHECK (scope='export_payment_summaries'),
  request_reason text NOT NULL CHECK (length(btrim(request_reason)) BETWEEN 1 AND 2000),
  requested_expires_at timestamptz, prior_grant_id uuid, prior_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','declined')),
  CHECK(requester_id<>reviewer_id), CHECK ((kind='renewal')=(prior_grant_id IS NOT NULL))
);
CREATE UNIQUE INDEX pending_access_for_scope ON app.ops_access_reviews(requester_id,scope) WHERE state='pending';
CREATE INDEX access_reviews_requested ON app.ops_access_reviews(requester_id,created_at,id);
CREATE INDEX access_reviews_assigned ON app.ops_access_reviews(reviewer_id,created_at,id);

CREATE TABLE app.ops_access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app.users(id),
  scope text NOT NULL CHECK(scope='export_payment_summaries'),
  latest_review_id uuid NOT NULL UNIQUE REFERENCES app.ops_access_reviews(id),
  expires_at timestamptz, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX access_grants_by_user ON app.ops_access_grants(user_id,scope) WHERE revoked_at IS NULL;
ALTER TABLE app.ops_access_reviews ADD FOREIGN KEY(prior_grant_id) REFERENCES app.ops_access_grants(id);

CREATE TABLE app.ops_access_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), review_id uuid NOT NULL UNIQUE REFERENCES app.ops_access_reviews(id),
  reviewer_id uuid NOT NULL REFERENCES app.users(id), decision text NOT NULL CHECK(decision IN ('approve','decline')),
  reason text NOT NULL, note text CHECK(length(btrim(note)) BETWEEN 1 AND 2000),
  grant_id uuid REFERENCES app.ops_access_grants(id), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((decision='approve')=(grant_id IS NOT NULL)),
  CHECK (CASE decision WHEN 'approve' THEN reason IN ('job_responsibility','temporary_cover','scheduled_renewal')
    ELSE reason IN ('unnecessary_access','insufficient_justification','duplicate_request') END)
);
CREATE TRIGGER preserve_access_decision BEFORE UPDATE OR DELETE ON app.ops_access_decisions
  FOR EACH ROW EXECUTE FUNCTION app.append_only();
-- Preserve the signed request and allow exactly one matching decision to close it.
CREATE FUNCTION app.guard_access_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.state<>'pending' OR
     (to_jsonb(NEW)-'state') IS DISTINCT FROM (to_jsonb(OLD)-'state') OR
     NOT EXISTS(SELECT 1 FROM app.ops_access_decisions d WHERE d.review_id=OLD.id AND d.reviewer_id=OLD.reviewer_id
       AND ((NEW.state='approved' AND d.decision='approve') OR (NEW.state='declined' AND d.decision='decline'))) THEN
    RAISE EXCEPTION 'access_request_immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER preserve_access_request BEFORE UPDATE OR DELETE ON app.ops_access_reviews
  FOR EACH ROW EXECUTE FUNCTION app.guard_access_request();
CREATE FUNCTION app.invalidate_scoped_staff_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.role='admin' AND (NEW.role<>'admin' OR NEW.deleted_at IS NOT NULL OR NEW.ops_invite_pending) THEN
    UPDATE app.ops_access_grants SET revoked_at=clock_timestamp() WHERE user_id=NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invalidate_scoped_staff_access AFTER UPDATE OF role,deleted_at,ops_invite_pending ON app.users
  FOR EACH ROW EXECUTE FUNCTION app.invalidate_scoped_staff_access();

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
   'requestOpsSupportHandoff','decideOpsSupportHandoff','recordOpsSupportCall','reopenOpsSupportCase','requestOpsSupportReopenReview','decideOpsSupportReopenReview','createOpsReportSchedule','retryOpsReportRecipient','retryOpsReportDeliveries','createOpsAccessReview','decideOpsAccessReview'));
