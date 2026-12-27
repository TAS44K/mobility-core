# Check a staging offer and payment

Run **Payments staging verification** manually from the reviewed `main` revision.
The workflow checks existing records. It cannot create an offer, send a push,
authorize a payment or replay a callback. The former direct subscription scripts
and fixture IDs belonged to the retired API.

## Check the release first

1. Deploy the reviewed API and HQ through the normal staging workflow. Use a
   commuter build from the same revision. Keep the GitHub `staging` environment
   restricted to `main` with the team's required reviewers.
2. Choose `preflight` and leave the purchase ID blank. The check requires
   `STAGING_URL`, `STAGING_RUNTIME_DATABASE_URL` and the existing staging CA
   setting when needed. It checks the API revision and readiness, the restricted
   database role and all migration hashes. It runs with verified TLS and
   read-only database sessions. No installer, Render or payment key is needed.
3. A successful preflight only confirms readiness. Check that Paystack is
   in TEST mode and that the test webhook points to the staging API's
   `/webhooks/paystack`. Use only a synthetic rider with a verified test phone.
   Stop if the environment or payment mode is uncertain.

## Exercise the rider journey

1. For push testing, use a signed staging app on a controlled test handset.
   Enable ride alerts before the offer. Check the staging Firebase setup and
   confirm a push worker is running. The standard GitHub service maintenance
   schedule does not send push. Keep the inbox unread until the alert arrives.
2. Submit a return commute request with current stop-pair fares. In HQ, use
   **Prepare offer** and check the dates, package price, ride counts and both
   credit rates. Select **Send offer**. Confirm one inbox entry. Record whether
   the handset displayed the alert and whether tapping it opened the inbox.
3. Accept the offer as the test rider. Save the synthetic purchase UUID, then
   complete one TEST checkout. Allow the webhook to settle before requesting
   manual verification. A payment settled by polling first may be valid, but it
   cannot prove that the webhook caused the collection.
4. Select `verify-payment` or `verify-payment-and-push` and enter only the
   synthetic purchase UUID. GitHub dispatch inputs may be visible. Never enter
   personal data, a provider reference, a checkout link or credentials.

## Interpret the result

The check requires a single TEST attempt from the controlled offer, a matching
GHS collection linked to a processed webhook, completed application, matching
terms and inbox entry, one open coverage period and the agreed ride allocation.
It uses the later of the paid time and the agreed Accra start date. An offer
created before the commit timestamp is ineligible. Always create a fresh offer
after preflight. The timestamp alone cannot establish which build issued it.

The push option also requires at least one delivery and provider acceptance for
all recorded deliveries of that notice. It cannot confirm receipt on each
phone. Check Android and iOS separately. If a check fails, investigate the
existing purchase before repeating the read-only check. Do not charge again.

See [rider services](runbooks/rider-services-staging.md) and
[offer alerts](api/notifications.md#offer-alerts). For the isolated unpaid
provider probe, see [paystack-test-mode.ts](../services/api-next/scripts/paystack-test-mode.ts).
That probe cannot verify a paid offer.
