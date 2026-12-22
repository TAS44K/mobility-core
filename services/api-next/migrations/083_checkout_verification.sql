-- A verified receipt is visible before fulfilment commits. It never grants rides.
CREATE TABLE app.checkout_verifications (
 attempt_id uuid PRIMARY KEY REFERENCES app.payment_attempts(id) ON DELETE CASCADE,
 requested_at timestamptz NOT NULL CHECK(isfinite(requested_at)),
 verified_paid_at timestamptz CHECK(isfinite(verified_paid_at)),
 verified_event_id uuid REFERENCES app.payment_events(id) ON DELETE RESTRICT,
 CHECK ((verified_paid_at IS NULL) = (verified_event_id IS NULL))
);
