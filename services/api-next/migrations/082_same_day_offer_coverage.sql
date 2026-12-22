-- A paid offer becomes usable at the later of the agreed start and payment.
-- The saved offer deadline still bounds settlement. Automatic renewals retain
-- their existing requirement for payment by the start of coverage.
CREATE OR REPLACE FUNCTION app.guard_billing_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 p app.purchases;
 coverage_start timestamptz;
 payment_deadline timestamptz;
BEGIN
 SELECT * INTO p FROM app.purchases WHERE id=NEW.purchase_id;
 IF p.state<>'fulfilled' THEN RAISE EXCEPTION 'period_requires_fulfilled_purchase' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
   IF p.offer_terms IS NULL THEN
     IF NOT EXISTS(SELECT 1 FROM app.payment_attempts WHERE purchase_id=p.id AND state='successful' AND paid_at=NEW.starts_at)
       THEN RAISE EXCEPTION 'period_requires_successful_attempt' USING ERRCODE='23514'; END IF;
   ELSE
     coverage_start := (p.offer_terms->>'coverageStart')::date::timestamp AT TIME ZONE 'Africa/Accra';
     IF p.offer_id IS NOT NULL THEN
       SELECT expires_at INTO payment_deadline FROM app.standby_offers WHERE id=p.offer_id;
     END IF;
     IF NEW.original_ends_at IS DISTINCT FROM ((p.offer_terms->>'coverageEnd')::date::timestamp AT TIME ZONE 'Africa/Accra')
       OR NOT EXISTS(
         SELECT 1 FROM app.payment_attempts a
         WHERE a.purchase_id=p.id AND a.state='successful'
           AND ((p.offer_id IS NULL AND a.paid_at<=coverage_start AND NEW.starts_at=coverage_start)
             OR (p.offer_id IS NOT NULL AND a.paid_at<payment_deadline
                 AND NEW.starts_at=GREATEST(coverage_start,a.paid_at)))
       )
       THEN RAISE EXCEPTION 'offered_period_mismatch' USING ERRCODE='23514'; END IF;
   END IF;
 END IF;
 IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['state','effective_ends_at']) IS DISTINCT FROM
   (to_jsonb(OLD)-ARRAY['state','effective_ends_at']) OR
   (OLD.state IN ('closed','reversed') AND NEW.state='open') OR NEW.effective_ends_at<OLD.effective_ends_at)
   THEN RAISE EXCEPTION 'immutable_period_identity_or_history' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
