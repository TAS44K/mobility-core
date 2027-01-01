# Commuter phone verification - Ghana pilot

The current commuter app uses phone OTP to prove possession during signup.
After registration, riders sign in with phone number and password. Legacy OTP
sign-in remains for accounts without a password during staging transition;
password-enabled accounts cannot use OTP alone. Driver code/PIN and Ops Google
plus passkey authentication are unchanged. Phone identities never adopt an
account merely because its editable profile contains the same number.

## Enable delivery

Use mNotify's API v2 key in the API service's `MNOTIFY_API_KEY` environment
setting. Keep the key out of source control, screenshots and chat. The optional
`MNOTIFY_SENDER` setting defaults to `TrotxiCom`, which mNotify has approved and
registered as an OTP sender ID; the sender must keep that registration and
contain at most 11 characters. Every message this service sends is OTP content,
so a sender ID without it is refused. Fund the SMS account before enabling
the app flow. No new encryption secret, cron job or deployment service is needed.

### Allow outbound traffic from Render

Open the API service in Render and select **Connect > Outbound**. Add every
listed outbound IP range in CIDR notation to the allowlist for that service's
mNotify API key. The Frankfurt example from [#559](https://github.com/TAS44K/mobility-core/pull/559)
used `74.220.51.0/24` and `74.220.59.0/24`. Check the current service list
before making changes. [Render's outbound ranges](https://render.com/docs/outbound-ip-addresses)
can change and may be shared with other services. Keep the API key private.

A restart or redeploy can change the source address. If mNotify returns 403
afterwards, compare its allowlist with the full list in Render before sending
another code. Allowing just the last successful address can break the next
signup. Retain ranges needed by any other service using the same key.

### Check delivery

With no key, requests fail safely with `503 phone_signin_unavailable` and make
no provider call. Adding a key permits charged SMS requests; mock tests do not
establish real provider delivery. mNotify does not offer a Paystack-style TEST
checkout here: use only an explicitly approved test recipient for a live check.

## API sequence

Both endpoints require commuter client/platform/build headers. Other clients
are refused with 403. They do not require an existing bearer token.

1. `POST /v1/auth/phone/request` with `{"phone":"0241234567"}`.
   Local, `233…` and `+233…` forms normalize to the same Ghana phone identity.
   The response is `{data:{challengeId,expiresAt,resendAfterSeconds:60}}`.
2. `POST /v1/auth/phone/verify` with `{challengeId,code}` (six digits).
   Success returns the existing `TokensResponse` envelope. The canonical Dart
   client supplies `PublicApi.requestPhoneSignIn` and `verifyPhoneSignIn`.
3. The first successful verification creates a pending commuter. That session
   may read its account and complete `POST /v1/me/phone-registration`, but it
   cannot use the rest of the app. Completion stores the full name, contact
   email and password, then revokes the pending session. Subsequent sign-in
   uses `POST /v1/auth/phone/password`. OTP alone does not sign in to a
   password-enabled account.
4. `POST /v1/auth/phone/reset` with `{challengeId,code,password}` sets a new
   password using a code from step 1, under the same limits. It signs every
   device out and opens no session. This makes holding the number enough to
   recover the account, so a reassigned SIM is a takeover risk. A verified
   email address is told about the change.

## Security and limits

- Codes expire after five minutes, allow at most five guesses, and are single-use.
  Incorrect guesses commit; concurrent successful verification consumes once.
- Resending invalidates the previous challenge. Sending is limited to one per
  minute, five per hour and ten per rolling day per number; the pilot has a
  fixed 200-message rolling daily cap. Each source IP can request at most 50
  codes per rolling day, atomically across replicas, in addition to shared
  per-minute IP admission. A keyed source hash is stored, never the raw IP.
  This limits one source's spend; it does not stop an attacker using multiple
  sources. Carrier NAT can share a budget, so review this pilot limit with usage.
- Only Ghana mobile ranges (`02…` and `05…`) are accepted. Fixed lines (`03…`)
  are refused before a challenge is created or any SMS budget is consumed.
- The database stores keyed hashes, encrypted phone numbers and no plaintext
  OTP. Success, supersession, five failed guesses and unconfirmed sending scrub
  the encrypted payload and code hash. Lifetime and attempts cannot be rewritten
  by the runtime. Expired rows are physically removed in bounded request-time
  batches after 24 hours, preserving the rate-limit window; without subsequent
  requests those encrypted rows can remain longer. Never claim a periodic purge.
- mNotify's API puts its key in the URL. The adapter hides provider errors and
  HTTP instrumentation excludes that destination. Neither phone nor code is an
  observability label or persisted mobile value.
- A timeout or ambiguous response invalidates the challenge and returns 503.
  It is not automatically retried: mNotify's documented quick-SMS endpoint has
  no idempotency key. The user explicitly requests a fresh code after cooldown.
- Explicit HTTP client/auth/validation refusals or a response reporting one
  rejected recipient and zero sent are known failures (`sms_delivery_rejected`).
  Unknown response codes, missing acceptance evidence and server errors remain
  ambiguous; the adapter does not guess undocumented provider error meanings.
- SMS OTP is not phishing-resistant. Ops must retain its passkey requirement.
  Phone-number recycling/SIM-swap risk remains; verified account linking and
  stronger phone-account recovery require a separate policy before production.

## Driver SMS boundary

Ops defaults to SMS when a driver has a Ghana mobile number; email remains an
alternative. Issue/reset requests use `smsInstructions: true` or
`emailInstructions: true`, never both. Neither is mandatory: Ops may show the
temporary credentials once and give them to the driver privately.

SMS includes the driver code and a newly issued temporary PIN (72-hour expiry),
not a driver's private PIN. First sign-in requires choosing a private PIN.
Migration 031 stores the pending payload encrypted in `driver_sms_outbox`, bound
to the driver, phone and credential version. Reset, private PIN change, phone
change, suspension, archive and erasure cancel obsolete queued payloads.

Sending starts immediately after commit. Provider acceptance is not proof of
handset delivery. An explicit refusal is marked `failed`, shown as provider
rejection in Ops, and scrubbed. Fix the number/provider setup and reset the PIN
to issue fresh credentials; rejected credentials are not automatically resent.
An uncertain send is marked `unknown` and scrubbed: it is
never automatically resent because mNotify has no documented idempotency key.
Ops must reset the PIN to issue fresh instructions after checking the number.
An interrupted sending claim is also scrubbed as unknown after one minute.

Pending messages never attempted can be processed by the existing `emails`
maintenance command (`node dist/worker.js emails`, with the normal backend
environment). Its counts include SMS and uncertain outcomes fail the job signal.
The lightweight GitHub email-retry script remains email-only; it does not retry
SMS. No additional scheduled job or secret has been introduced.
Without a worker run, pending encrypted SMS payloads can remain after their PIN
expires; expiry still prevents sending them. Running the worker scrubs them.

The same optional `MNOTIFY_API_KEY` and `MNOTIFY_SENDER` serve OTP and driver SMS.
As of 2026-12-13 `TrotxiCom` is approved and carries mNotify's OTP badge. The
account holds a second approved sender ID, `Trotxi`, which is not an OTP sender
ID: never set `MNOTIFY_SENDER` to it. Both message bodies read as OTP content,
the commuter code and the driver code with its temporary PIN, so a sender ID
without OTP registration is refused for either, and mNotify puts the sender ID
on hold if it is repeated. That hold would stop driver sign-in SMS as well as
commuter codes. A charged handset-delivery test still requires an explicitly
authorised recipient; this runbook does not imply that such a test has run.

Commuter codes go through mNotify's dedicated OTP endpoint, `POST
/api/send/otp`. The service sends only the six-digit code; mNotify writes the
body from its own OTP template using the approved sender ID, so the former
custom wording (the `[Trotxi STAGING]` prefix and the "expires in 5 minutes"
line) no longer appears, and the message is identical in staging and
production. This is the path mNotify's notice requires from 2026-12-28, when
OTP content sent as plain SMS is blocked. Each OTP is billed to the SMS credit
bundle like any other SMS, not the cash wallet. A 402 here is an empty SMS
balance (`wallet_empty`), not an unconfirmed send, and reports as
`sms_delivery_rejected` while the account otherwise looks funded. To check
without sending, call `GET /api/balance/sms` (credits are `balance`) and
`POST /api/senderid/status` with `{"sender_name":"TrotxiCom"}`.

Driver credential SMS cannot use `send/otp`: it carries a sign-in code, a
temporary PIN and instructions, not a bare code, so it stays on
`/api/sms/quick` as plain SMS billed to the credit bundle. Whether mNotify's
28 December block treats that message as OTP content is not established; confirm
with mNotify support, because a block there would stop driver sign-in SMS.

Provider format: [mNotify API documentation](https://readthedocs.mnotify.com/).
