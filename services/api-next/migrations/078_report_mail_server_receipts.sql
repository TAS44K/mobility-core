-- Existing send bodies retain their original idempotency payload on retry.
ALTER TABLE app.email_outbox ADD COLUMN report_receipt_enabled boolean NOT NULL DEFAULT false
  CHECK(NOT report_receipt_enabled OR kind='scheduled_report');
ALTER TABLE app.email_outbox DROP CONSTRAINT email_outbox_failure_code_check;
ALTER TABLE app.email_outbox ADD CONSTRAINT email_outbox_failure_code_check CHECK (failure_code IN (
 'expired','account_closed','stale_reminder','provider_rejected','provider_unavailable',
 'retry_window_elapsed','invalid_payload','stale_credential','report_access_changed','prior_report_confirmation'));
CREATE TABLE app.report_mail_receipts(
  attempt_id uuid PRIMARY KEY REFERENCES app.email_outbox(id) ON DELETE RESTRICT,
  provider_email_id uuid NOT NULL UNIQUE,
  event_id text NOT NULL UNIQUE CHECK(length(event_id) BETWEEN 1 AND 128),
  mail_server_accepted_at timestamptz NOT NULL
);
CREATE TRIGGER preserve_report_mail_receipt BEFORE UPDATE OR DELETE ON app.report_mail_receipts
  FOR EACH ROW EXECUTE FUNCTION app.append_only();

CREATE INDEX email_outbox_provider_lookup ON app.email_outbox(provider_id) WHERE provider_id IS NOT NULL;
CREATE FUNCTION app.validate_report_mail_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.email_outbox e JOIN app.ops_report_run_recipients r
    ON r.run_id=e.source_id AND r.user_id=e.user_id
    WHERE e.id=NEW.attempt_id AND e.kind='scheduled_report' AND e.report_receipt_enabled
      AND e.first_attempt_at IS NOT NULL AND (e.provider_id IS NULL OR e.provider_id=NEW.provider_email_id::text)) THEN
    RAISE EXCEPTION 'report_receipt_identity_unavailable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_report_mail_receipt BEFORE INSERT ON app.report_mail_receipts
  FOR EACH ROW EXECUTE FUNCTION app.validate_report_mail_receipt();
