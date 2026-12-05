-- Signed-in staff may have a verified Google address without a password credential.
-- An old directory address alone does not establish who controls that mailbox.
ALTER TABLE app.users ADD COLUMN report_email_verified_at timestamptz;
CREATE FUNCTION app.invalidate_report_address() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF lower(NEW.email) IS DISTINCT FROM lower(OLD.email) OR NEW.deleted_at IS NOT NULL THEN
    NEW.report_email_verified_at := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invalidate_report_address BEFORE UPDATE OF email,deleted_at ON app.users
FOR EACH ROW EXECUTE FUNCTION app.invalidate_report_address();

ALTER TABLE app.email_outbox DROP CONSTRAINT email_outbox_kind_check;
ALTER TABLE app.email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (
 'ops_invitation','subscription_active','subscription_expiring','erasure_requested',
 'driver_credentials_issued','driver_pin_reset','renewal_upcoming','renewal_failed','renewal_needs_offer',
 'commuter_email_access','commuter_password_changed','scheduled_report'));
ALTER TABLE app.email_outbox DROP CONSTRAINT email_outbox_failure_code_check;
ALTER TABLE app.email_outbox ADD CONSTRAINT email_outbox_failure_code_check CHECK (failure_code IN (
 'expired','account_closed','stale_reminder','provider_rejected','provider_unavailable',
 'retry_window_elapsed','invalid_payload','stale_credential','report_access_changed'));
CREATE INDEX email_report_recipient_history ON app.email_outbox(source_id,user_id,created_at DESC,id DESC)
  WHERE kind='scheduled_report';
CREATE FUNCTION app.require_report_mail_recipient() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.ops_report_run_recipients rr JOIN app.ops_report_run_files f
    ON f.run_id=rr.run_id WHERE rr.run_id=NEW.source_id AND rr.user_id=NEW.user_id) THEN
    RAISE EXCEPTION 'report_mail_recipient_unavailable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER require_report_mail_recipient BEFORE INSERT ON app.email_outbox
FOR EACH ROW WHEN (NEW.kind='scheduled_report') EXECUTE FUNCTION app.require_report_mail_recipient();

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
   'requestOpsSupportHandoff','decideOpsSupportHandoff','recordOpsSupportCall','reopenOpsSupportCase','requestOpsSupportReopenReview','decideOpsSupportReopenReview','createOpsReportSchedule','retryOpsReportRecipient','retryOpsReportDeliveries'));

