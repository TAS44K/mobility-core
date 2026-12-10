-- Preserve the amount on a signed, identified charge receipt that disagreed
-- with the local attempt. A discrepancy is never a collection.
CREATE TABLE app.payment_charge_discrepancies (
  event_id uuid PRIMARY KEY REFERENCES app.payment_events(id),
  attempt_id uuid NOT NULL,
  purchase_id uuid NOT NULL,
  user_id uuid NOT NULL,
  environment text NOT NULL,
  provider_transaction_id text NOT NULL CHECK(provider_transaction_id ~ '^[0-9]+$'),
  amount_pesewas integer NOT NULL CHECK(amount_pesewas > 0),
  FOREIGN KEY(attempt_id,purchase_id,user_id,environment)
    REFERENCES app.payment_attempts(id,purchase_id,user_id,environment)
);
CREATE INDEX charge_discrepancies_attempt ON app.payment_charge_discrepancies(attempt_id);
CREATE INDEX charge_discrepancies_reference ON app.payment_charge_discrepancies(environment,provider_transaction_id);
CREATE TRIGGER retain_charge_discrepancies BEFORE UPDATE OR DELETE ON app.payment_charge_discrepancies
  FOR EACH ROW EXECUTE FUNCTION app.append_only();

-- Decisions describe a particular evidence snapshot only. They never modify
-- a purchase, a provider refund, a balance, or a manual review.
CREATE TABLE app.payment_comparison_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('charge','refund')),
  source_id uuid NOT NULL,
  attempt_id uuid NOT NULL REFERENCES app.payment_attempts(id),
  evidence_hash text NOT NULL CHECK(length(evidence_hash)=64),
  decision text NOT NULL CHECK(decision IN ('matched','flagged')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
  actor_id uuid NOT NULL REFERENCES app.users(id),
  key_hash text NOT NULL CHECK(length(key_hash)=64),
  input_hash text NOT NULL CHECK(length(input_hash)=64),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE(kind,source_id,evidence_hash),
  UNIQUE(actor_id,key_hash)
);
CREATE TRIGGER retain_comparison_decisions BEFORE UPDATE OR DELETE ON app.payment_comparison_decisions
  FOR EACH ROW EXECUTE FUNCTION app.append_only();

CREATE VIEW app.payment_comparison_sources WITH (security_invoker=true) AS
WITH charge_receipts AS (
  SELECT attempt_id, environment, provider_transaction_id, amount_pesewas FROM app.payment_collections
  UNION
  SELECT attempt_id, environment, provider_transaction_id, amount_pesewas FROM app.payment_charge_discrepancies
), owners AS (
  SELECT environment,provider_transaction_id,count(DISTINCT attempt_id) AS attempts FROM charge_receipts GROUP BY environment,provider_transaction_id
), charge_evidence AS (
  SELECT r.attempt_id, count(*) AS receipts, min(r.amount_pesewas) AS amount,
         min(r.provider_transaction_id) AS reference,
         bool_or(o.attempts>1) AS shared
  FROM charge_receipts r JOIN owners o USING(environment,provider_transaction_id) GROUP BY r.attempt_id
), refunds AS (
  SELECT coalesce(i.id,r.id) AS id,coalesce(c.attempt_id,r.attempt_id) AS attempt_id,
         i.amount_pesewas AS app_amount,CASE WHEN r.state='processed' THEN r.amount_pesewas END AS provider_amount,
         r.provider_reference,coalesce(r.state,i.state) AS payment_status,
         coalesce(i.created_at,r.created_at) AS created_at
  FROM (app.refund_initiations i JOIN app.payment_collections c ON c.id=i.collection_id AND c.purchase_id=i.purchase_id)
  FULL JOIN app.payment_refunds r ON r.attempt_id=c.attempt_id AND r.purchase_id=c.purchase_id
    AND r.user_id=c.user_id AND r.environment=c.environment AND i.state='accepted'
    AND r.provider_reference='paystack-refund-id:'||i.provider_refund_id
), sources AS (
  SELECT 'charge'::text AS kind,a.id,a.id AS attempt_id,a.amount_pesewas AS app_amount,
         CASE WHEN e.receipts=1 AND NOT e.shared THEN e.amount END AS provider_amount,
         CASE WHEN e.receipts=1 AND NOT e.shared THEN e.reference END AS provider_reference,
         CASE WHEN e.receipts>1 OR e.shared THEN 'conflicting_receipts'
              WHEN c.id IS NOT NULL THEN 'collected'
              WHEN e.receipts=1 THEN 'amount_discrepancy' ELSE a.state END AS payment_status,a.created_at
  FROM app.payment_attempts a LEFT JOIN charge_evidence e ON e.attempt_id=a.id
  LEFT JOIN app.payment_collections c ON c.attempt_id=a.id
  UNION ALL SELECT 'refund',id,attempt_id,app_amount,provider_amount,provider_reference,payment_status,created_at FROM refunds
)
SELECT s.*,a.purchase_id,a.user_id,a.reference AS payment_reference,a.environment,
       encode(sha256(convert_to(jsonb_build_array(s.kind,s.id,s.attempt_id,s.app_amount,s.provider_amount,
         s.provider_reference,s.payment_status,a.reference,a.environment)::text,'UTF8')),'hex') AS evidence_hash
FROM sources s JOIN app.payment_attempts a ON a.id=s.attempt_id;
