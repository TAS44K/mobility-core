-- A confirmed journey is demand for transport, independent of a particular bus.
-- 'pending' + journey_confirmed means Ops still needs to allocate a bus seat.
-- 'reserved' retains its existing meaning: a seat allocated on one bus run.
ALTER TABLE app.reservations ADD COLUMN journey_confirmed boolean NOT NULL DEFAULT false;
UPDATE app.reservations SET journey_confirmed=true WHERE status='reserved';
CREATE INDEX confirmed_journeys_waiting ON app.reservations(schedule_id,service_date,created_at,id)
 WHERE status='pending' AND journey_confirmed;
CREATE INDEX reservations_confirmed_demand ON app.reservations(trip_id)
 WHERE status IN ('reserved','boarded','no_show') OR (status='pending' AND journey_confirmed);
CREATE INDEX pending_journey_holds ON app.reservations(period_id,direction) WHERE status='pending' AND journey_confirmed;
ALTER TABLE app.trips DROP CONSTRAINT one_bus_per_departure_at_launch;
ALTER TABLE app.trips ADD CONSTRAINT bounded_bus_run CHECK(run_number BETWEEN 1 AND 100);
COMMENT ON COLUMN app.trips.run_number IS 'Bus run within a departure and service date. Generation creates run 1; Ops explicitly provisions additional runs.';
COMMENT ON COLUMN app.reservations.journey_confirmed IS 'Rider has confirmed travel. Pending confirmed journeys await bus allocation and cannot issue a boarding pass.';

CREATE OR REPLACE FUNCTION app.guard_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t app.trips; capacity integer; used integer;
BEGIN
 IF TG_OP='UPDATE' AND (OLD.user_id,OLD.service_date,OLD.direction) IS DISTINCT FROM (NEW.user_id,NEW.service_date,NEW.direction) THEN
 RAISE EXCEPTION 'reservation_identity_immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD.settled_at IS NOT NULL AND NEW.settled_at IS DISTINCT FROM OLD.settled_at THEN
 RAISE EXCEPTION 'settlement_immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD.status IN ('boarded','no_show','operator_cancelled') AND
 (to_jsonb(NEW)-ARRAY['settled_at','updated_at','version']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['settled_at','updated_at','version'])
 AND NOT (OLD.status='no_show' AND NEW.status='boarded' AND OLD.settled_at IS NOT NULL AND
 (to_jsonb(NEW)-ARRAY['status','updated_at','version'])=(to_jsonb(OLD)-ARRAY['status','updated_at','version'])) THEN
 RAISE EXCEPTION 'reservation_terminal' USING ERRCODE='23514'; END IF;
 IF (NEW.status='reserved' OR (NEW.status='pending' AND NEW.journey_confirmed)) AND
 (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.trip_id IS DISTINCT FROM NEW.trip_id
 OR OLD.journey_confirmed IS DISTINCT FROM NEW.journey_confirmed) THEN
 SELECT * INTO t FROM app.trips WHERE id=NEW.trip_id FOR UPDATE;
 IF t.status<>'scheduled' OR t.service_date<>NEW.service_date OR NOT EXISTS(
 SELECT 1 FROM app.billing_periods b JOIN app.commute_assignments a ON a.period_id=b.id
 JOIN app.memberships m ON m.id=b.membership_id JOIN app.users u ON u.id=b.user_id
 WHERE b.id=NEW.period_id AND b.state='open' AND m.lifecycle='open' AND u.deleted_at IS NULL AND b.starts_at<=t.scheduled_at AND t.scheduled_at<b.effective_ends_at
 AND a.id=NEW.assignment_id AND a.effective_from<=NEW.service_date AND (a.effective_to IS NULL OR NEW.service_date<a.effective_to))
 OR EXISTS(SELECT 1 FROM app.membership_pauses WHERE period_id=NEW.period_id AND ended_at IS NULL)
 OR EXISTS(SELECT 1 FROM app.payment_access_blocks WHERE period_id=NEW.period_id AND released_at IS NULL)
 OR EXISTS(SELECT 1 FROM app.account_restrictions WHERE user_id=NEW.user_id AND released_at IS NULL) THEN
 RAISE EXCEPTION 'reservation_ineligible' USING ERRCODE='23514'; END IF;
 IF NEW.status='reserved' THEN
 SELECT v.capacity INTO capacity FROM app.vehicles v WHERE id=t.vehicle_id;
 SELECT count(*) INTO used FROM app.reservations WHERE trip_id=t.id AND status IN ('reserved','boarded','no_show') AND id<>NEW.id;
 IF capacity IS NULL OR used>=capacity THEN RAISE EXCEPTION 'reservation_capacity' USING ERRCODE='23514'; END IF;
 END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION app.offer_ride_balances(pid uuid)
RETURNS TABLE(direction text,granted integer,charged integer,held integer,credit_rate integer)
LANGUAGE sql STABLE AS $$
 SELECT l->>'direction',(l->>'ridesGranted')::integer,
   (SELECT count(*)::integer FROM app.reservation_charges c JOIN app.reservations r ON r.id=c.reservation_id
    WHERE c.period_id=b.id AND r.direction=l->>'direction'),
   (SELECT count(*)::integer FROM app.reservations r WHERE r.period_id=b.id AND r.direction=l->>'direction' AND (r.status='reserved' OR (r.status='pending' AND r.journey_confirmed))),
   (l->'creditPerUnusedRide'->>'amountMinor')::integer
 FROM app.billing_periods b JOIN app.purchases p ON p.id=b.purchase_id
 CROSS JOIN LATERAL jsonb_array_elements(p.offer_terms->'legs') l WHERE b.id=pid
$$;
CREATE OR REPLACE FUNCTION app.guard_offered_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE terms jsonb; leg jsonb; used integer;
BEGIN
 IF NEW.period_id IS NULL OR NEW.status NOT IN ('pending','reserved','boarded','no_show') THEN RETURN NEW; END IF;
 SELECT p.offer_terms INTO terms FROM app.billing_periods b JOIN app.purchases p ON p.id=b.purchase_id WHERE b.id=NEW.period_id;
 IF terms IS NULL THEN RETURN NEW; END IF;
 -- Purchase terms are immutable. Legacy reservations need no offer lock.
 -- Offered reservations retain the shared user-before-period lock order.
 PERFORM id FROM app.users WHERE id=NEW.user_id FOR UPDATE;
 PERFORM id FROM app.billing_periods WHERE id=NEW.period_id FOR UPDATE;
 SELECT l INTO leg FROM jsonb_array_elements(terms->'legs') l WHERE l->>'direction'=NEW.direction;
 IF leg IS NULL OR (leg->>'scheduleId')::uuid<>NEW.schedule_id
   OR (leg->>'patternVersionId')::uuid<>NEW.pattern_version_id
   OR (leg->>'pickupOccurrenceId')::uuid<>NEW.pickup_occurrence_id
   OR (leg->>'dropoffOccurrenceId')::uuid<>NEW.dropoff_occurrence_id
   OR NOT (leg->'travelDays') @> to_jsonb(ARRAY[extract(isodow FROM NEW.service_date)::integer]) THEN
   RAISE EXCEPTION 'journey_not_covered' USING ERRCODE='23514';
 END IF;
 IF NEW.status<>'pending' OR NEW.journey_confirmed THEN
   SELECT count(*) INTO used FROM app.reservations WHERE period_id=NEW.period_id AND direction=NEW.direction
     AND id<>NEW.id AND (status IN ('reserved','boarded','no_show') OR (status='pending' AND journey_confirmed));
   IF used >= (leg->>'ridesGranted')::integer THEN RAISE EXCEPTION 'journey_rides_exhausted' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

ALTER TABLE app.membership_commands DROP CONSTRAINT membership_commands_operation_check;
ALTER TABLE app.membership_commands ADD CONSTRAINT membership_commands_operation_check CHECK (
  operation IN ('createCommuteRequest','withdrawCommuteRequest','decideCommuteRequest',
    'createCommuteSlot','retireCommuteSlot','decideReservation','createAccountRestriction',
    'releaseAccountRestriction','createPersonalPause','resumePersonalPause','rateReservation','allocateReservation')
);
