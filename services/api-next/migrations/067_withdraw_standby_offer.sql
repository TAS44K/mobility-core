-- A rider keeps their application and recorded position when staff withdraw an individual offer.
ALTER TABLE app.standby_offers DROP CONSTRAINT standby_offers_application_id_key;
CREATE UNIQUE INDEX standby_one_current_offer ON app.standby_offers(application_id)
  WHERE state <> 'cancelled';
CREATE UNIQUE INDEX standby_offer_command ON app.standby_offers(application_id, offer_key_hash);
CREATE INDEX standby_latest_offer ON app.standby_offers(application_id, created_at DESC, id DESC);
ALTER TABLE app.standby_offers ADD CONSTRAINT standby_offer_application_pair UNIQUE(application_id, id);

ALTER TABLE app.standby_events DROP CONSTRAINT standby_events_action_check,
  ADD COLUMN offer_id uuid,
  ADD FOREIGN KEY(application_id, offer_id) REFERENCES app.standby_offers(application_id, id),
  ADD CHECK (action IN ('join','withdraw','offer','accept','withdraw_offer')),
  ADD CHECK (action <> 'withdraw_offer' OR offer_id IS NOT NULL);
CREATE UNIQUE INDEX standby_single_withdrawal ON app.standby_events(offer_id) WHERE action='withdraw_offer';
