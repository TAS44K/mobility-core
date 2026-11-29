-- A link is an invitation to ask, never an authorization to see a journey.
-- No coordinates, boarding proofs, names, phone numbers or bearer tokens are
-- copied into these consent records or the notification inbox.
CREATE TABLE app.trip_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  reservation_id uuid NOT NULL REFERENCES app.reservations(id) ON DELETE RESTRICT,
  token_digest text UNIQUE CHECK (token_digest ~ '^[a-f0-9]{64}$'),
  token_ciphertext bytea,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revocation_reason text CHECK (revocation_reason IN ('owner','journey_ended','account_erased','expired')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  CHECK (expires_at>created_at AND expires_at<=created_at+interval '7 days'),
  CHECK ((revoked_at IS NULL AND revocation_reason IS NULL AND token_digest IS NOT NULL AND token_ciphertext IS NOT NULL)
      OR (revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND token_digest IS NULL AND token_ciphertext IS NULL))
);
CREATE UNIQUE INDEX trip_shares_active_reservation ON app.trip_shares(reservation_id) WHERE revoked_at IS NULL;
CREATE INDEX trip_shares_owner ON app.trip_shares(owner_user_id,created_at DESC,id DESC);
CREATE INDEX trip_shares_expiry ON app.trip_shares(expires_at,id) WHERE revoked_at IS NULL;

CREATE TABLE app.trip_share_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_id uuid NOT NULL REFERENCES app.trip_shares(id) ON DELETE RESTRICT,
  recipient_user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','declined','revoked','withdrawn')),
  approved_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  UNIQUE(share_id,recipient_user_id),
  CHECK ((state='pending' AND decided_at IS NULL AND approved_at IS NULL) OR (state<>'pending' AND decided_at IS NOT NULL)),
  CHECK (state<>'approved' OR approved_at IS NOT NULL)
);
CREATE INDEX trip_share_access_pending ON app.trip_share_access(created_at,id) WHERE state='pending';
CREATE INDEX trip_share_access_decisions ON app.trip_share_access(decided_at,id) WHERE state IN ('approved','declined','revoked');
CREATE INDEX trip_share_access_recipient ON app.trip_share_access(recipient_user_id,created_at DESC,id DESC);

ALTER TABLE app.push_deliveries ADD COLUMN rider_notification_id uuid REFERENCES app.rider_notifications(id) ON DELETE RESTRICT;
ALTER TABLE app.push_deliveries DROP CONSTRAINT push_delivery_source;
ALTER TABLE app.push_deliveries ADD CONSTRAINT push_delivery_source CHECK
  ((reservation_id IS NOT NULL)::integer+(trip_event_id IS NOT NULL)::integer+(rider_notification_id IS NOT NULL)::integer=1);
CREATE UNIQUE INDEX one_inbox_notification_delivery ON app.push_deliveries(rider_notification_id,device_id,user_id) WHERE rider_notification_id IS NOT NULL;

CREATE FUNCTION app.guard_trip_share() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NOT EXISTS(SELECT 1 FROM app.reservations r JOIN app.users u ON u.id=r.user_id
      WHERE r.id=NEW.reservation_id AND r.user_id=NEW.owner_user_id AND u.role='commuter' AND u.deleted_at IS NULL
        AND r.journey_confirmed AND r.status IN ('pending','reserved','boarded'))
    THEN RAISE EXCEPTION 'trip_share_owner_required' USING ERRCODE='23514'; END IF;
  ELSIF (NEW.id,NEW.owner_user_id,NEW.reservation_id,NEW.created_at,NEW.expires_at)
      IS DISTINCT FROM (OLD.id,OLD.owner_user_id,OLD.reservation_id,OLD.created_at,OLD.expires_at)
      OR (OLD.revoked_at IS NOT NULL AND to_jsonb(NEW)-ARRAY['updated_at','version'] IS DISTINCT FROM to_jsonb(OLD)-ARRAY['updated_at','version'])
      OR (NEW.revoked_at IS NULL AND (NEW.token_digest,NEW.token_ciphertext) IS DISTINCT FROM (OLD.token_digest,OLD.token_ciphertext))
  THEN RAISE EXCEPTION 'trip_share_identity_immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_trip_share BEFORE INSERT OR UPDATE ON app.trip_shares FOR EACH ROW EXECUTE FUNCTION app.guard_trip_share();
CREATE TRIGGER trip_share_version BEFORE UPDATE ON app.trip_shares FOR EACH ROW EXECUTE FUNCTION app.touch_version();

CREATE FUNCTION app.guard_trip_share_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.state<>'pending' OR NOT EXISTS(SELECT 1 FROM app.trip_shares s JOIN app.users u ON u.id=NEW.recipient_user_id
      WHERE s.id=NEW.share_id AND s.owner_user_id<>NEW.recipient_user_id AND s.revoked_at IS NULL
        AND s.expires_at>clock_timestamp() AND u.role='commuter' AND u.deleted_at IS NULL)
    THEN RAISE EXCEPTION 'trip_share_request_invalid' USING ERRCODE='23514'; END IF;
  ELSIF (NEW.id,NEW.share_id,NEW.recipient_user_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.share_id,OLD.recipient_user_id,OLD.created_at)
      OR (OLD.state IN ('declined','revoked','withdrawn') AND NEW.state<>OLD.state)
      OR (OLD.state='approved' AND NEW.state NOT IN ('approved','revoked','withdrawn'))
      OR (OLD.approved_at IS NOT NULL AND NEW.approved_at IS DISTINCT FROM OLD.approved_at)
  THEN RAISE EXCEPTION 'trip_share_consent_immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_trip_share_access BEFORE INSERT OR UPDATE ON app.trip_share_access FOR EACH ROW EXECUTE FUNCTION app.guard_trip_share_access();
CREATE TRIGGER trip_share_access_version BEFORE UPDATE ON app.trip_share_access FOR EACH ROW EXECUTE FUNCTION app.touch_version();

ALTER TABLE app.rider_notifications DROP CONSTRAINT rider_notifications_kind_check;
ALTER TABLE app.rider_notifications ADD CONSTRAINT rider_notifications_kind_check CHECK (kind IN
 ('seat_ask','seat_held','seat_unseated','ride_used','credit_converted','trip_changed','trip_cancelled','standby_offered',
  'trip_sharing_request','trip_sharing_approved','trip_sharing_declined','trip_sharing_revoked'));
ALTER TABLE app.rider_notifications DROP CONSTRAINT rider_notifications_target_type_check;
ALTER TABLE app.rider_notifications ADD CONSTRAINT rider_notifications_target_type_check CHECK (target_type IN ('reservation','credit','standby','shared_trip'));

-- Notifications are materialized while holding ONLY their recipient user lock.
-- A synchronous cross-user FK insertion here would invert erasure's user-first
-- lock order against sharing's consent locks. Durable access rows are the source.
CREATE VIEW app.trip_share_notice_candidates WITH (security_invoker=true) AS
 SELECT s.owner_user_id AS user_id,'trip_sharing_request'::text AS kind,a.id AS source_id,
   'reservation'::text AS target_type,s.reservation_id AS target_id,a.created_at
 FROM app.trip_share_access a JOIN app.trip_shares s ON s.id=a.share_id
 JOIN app.users owner ON owner.id=s.owner_user_id AND owner.deleted_at IS NULL
 WHERE a.state='pending' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
 UNION ALL
 SELECT a.recipient_user_id,
   CASE a.state WHEN 'approved' THEN 'trip_sharing_approved' WHEN 'declined' THEN 'trip_sharing_declined' ELSE 'trip_sharing_revoked' END,
   a.id,'shared_trip'::text,a.id,a.decided_at
 FROM app.trip_share_access a JOIN app.trip_shares s ON s.id=a.share_id
 JOIN app.users owner ON owner.id=s.owner_user_id AND owner.deleted_at IS NULL
 WHERE (a.state='approved' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())
    OR a.state='declined' OR (a.state='revoked' AND (s.revocation_reason IS NULL OR s.revocation_reason='owner'));

CREATE FUNCTION app.withdraw_trip_share_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    UPDATE app.trip_share_access SET state='revoked',decided_at=clock_timestamp()
      WHERE share_id=NEW.id AND state IN ('pending','approved');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER withdraw_trip_share_access AFTER UPDATE OF revoked_at ON app.trip_shares FOR EACH ROW EXECUTE FUNCTION app.withdraw_trip_share_access();

CREATE FUNCTION app.end_reservation_sharing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.journey_confirmed OR NEW.status IN ('declined','unseated','no_show','operator_cancelled') THEN
    UPDATE app.trip_shares SET revoked_at=clock_timestamp(),revocation_reason='journey_ended',token_digest=NULL,token_ciphertext=NULL
      WHERE reservation_id=NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER end_reservation_sharing AFTER UPDATE OF status,journey_confirmed ON app.reservations FOR EACH ROW EXECUTE FUNCTION app.end_reservation_sharing();

CREATE FUNCTION app.end_trip_sharing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.trip_shares s SET revoked_at=clock_timestamp(),revocation_reason='journey_ended',token_digest=NULL,token_ciphertext=NULL
    FROM app.reservations r WHERE r.id=s.reservation_id AND r.trip_id=NEW.id AND s.revoked_at IS NULL AND
      (NEW.status IN ('completed','cancelled') OR (r.status='boarded' AND EXISTS(
        SELECT 1 FROM app.route_pattern_stops reached JOIN app.route_pattern_stops destination ON destination.id=r.dropoff_occurrence_id
        WHERE reached.id=NEW.current_stop_occurrence_id AND reached.pattern_version_id=destination.pattern_version_id AND reached.ordinal>=destination.ordinal)));
  RETURN NEW;
END $$;
CREATE TRIGGER end_trip_sharing AFTER UPDATE OF status,current_stop_occurrence_id ON app.trips FOR EACH ROW EXECUTE FUNCTION app.end_trip_sharing();

CREATE FUNCTION app.erase_trip_sharing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    UPDATE app.trip_shares SET revoked_at=clock_timestamp(),revocation_reason='account_erased',token_digest=NULL,token_ciphertext=NULL
      WHERE owner_user_id=NEW.id AND revoked_at IS NULL;
    UPDATE app.trip_share_access SET state='withdrawn',decided_at=clock_timestamp()
      WHERE recipient_user_id=NEW.id AND state IN ('pending','approved');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER erase_trip_sharing AFTER UPDATE OF deleted_at ON app.users FOR EACH ROW EXECUTE FUNCTION app.erase_trip_sharing();
