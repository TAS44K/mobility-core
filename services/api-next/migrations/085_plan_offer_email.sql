-- Only newly issued offers queue mail. Never backfill past waitlist activity.
ALTER TABLE app.email_outbox DROP CONSTRAINT email_outbox_kind_check;
ALTER TABLE app.email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (
 'ops_invitation','subscription_active','subscription_expiring','erasure_requested',
 'driver_credentials_issued','driver_pin_reset','renewal_upcoming','renewal_failed','renewal_needs_offer',
 'commuter_email_access','commuter_password_changed','scheduled_report','standby_offered'));
