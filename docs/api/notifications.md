# Rider notification inbox

The commuter app's bell opens an account-owned inbox. These records are durable
facts about a ride, not a claim that Firebase displayed a push on a handset.
The API records only a kind, first-party target, timestamp and read state; it
does not copy passenger names, phone numbers, route labels, provider responses
or device tokens into notification records.

`GET /v1/me/notifications?limit=30&unreadOnly=false` returns newest first:

```json
{
  "data": [
    {
      "id": "26a51489-63b5-4c24-9d6f-e3f16d72d807",
      "kind": "seat_ask",
      "target": {
        "type": "reservation",
        "id": "08ed1605-1cd0-4571-af5b-c33b1c3c719e"
      },
      "createdAt": "2026-09-30T17:00:00.000Z",
      "readAt": null
    }
  ],
  "page": { "nextCursor": null }
}
```

This is a schema-valid _illustrative_ response, not a captured staging record.
Follow `nextCursor` unchanged and keep the same `unreadOnly` filter. The page
size is 1–100 (default 30). A cursor belongs to the current account and filter.
`POST /v1/me/notifications/{id}/read` returns the same notification with a
non-null `readAt`. It is idempotent; a different rider's ID returns 404.
`POST /v1/me/notifications/read` marks all unread rows and returns
`{ "data": { "readCount": 1 } }`. Neither mark-read call needs a request body.

The supported kinds are `seat_ask`, `seat_held`, `seat_unseated`, `ride_used`,
`credit_converted`, `trip_changed`, `trip_cancelled` and `standby_offered`. They come from committed
reservation prompts, status changes, credit conversions, trip events and offers. A
unique `(rider, kind, source)` key prevents a replay from creating a duplicate.
Opening a reservation target fetches the current trip detail; a credit target
opens the wallet. A standby target opens the subscription request and offer.
The inbox never treats an old event as current trip state.

`GET /v1/me/notification-preferences` returns `data.dailyAskTime` (24-hour
Ghana local clock, 06:00 through 21:00), `data.optionalUpdatesEnabled`, `updatedAt`
and `version`, plus an `ETag` header. `PATCH` takes both settings and that
ETag in `If-Match`; missing is 428 and stale is 412. There is no global mute:
seat asks, seat results, boarding/credit receipts and trip changes remain
service notifications. `optionalUpdatesEnabled` defaults off; no optional
campaigns currently exist.

Staging schedules tomorrow's asks at 21:00 UTC and defaults at midnight through
the service-maintenance workflow. The preferred `dailyAskTime` is recorded but
does not change that shared schedule or guarantee delivery at that hour, so the
commuter app states the 21:00 hour and no longer offers a choice.
Push delivery requires a separate worker invocation; the ask job only records
the prompts. Missing Firebase credentials do not block API
startup, the inbox, or tests. The push worker requires them.

## Bus alerts

Each `push` worker pass queues one `bus_near` push per reserved ride and
device when the running bus is about ten minutes from that rider's pickup. It
uses the arrival estimate the live view shows, once the driver has reported the
first arrival. The first stop has no estimate, so 1.5 km in a straight line
counts as close. A bus that is early waits at the first stop, so nobody is told
more than ten minutes before departure. A position older than two minutes
queues nothing. Boarding, a missed stop or lost coverage cancels an
unsent alert, and a retry stops ten minutes after the alert was queued.

The alert is push only. It has no inbox row, and its data is
`{type: 'bus_near', notificationId}` with no stop, route, position or time.
Tapping it opens Home. App builds that predate it ignore the type and open the
app. Without the `push` schedule running every minute, no alert is sent.

## After phone signup

Home invites the new rider to turn on ride alerts. Only tapping **Turn on
alerts** requests device permission. **Maybe later** dismisses the invitation.
A failed request leaves it available to retry. Riders can also enable alerts
in Profile under Notifications. Regular sign-in, password reset and biometric
unlock do not repeat the invitation.

Before a rider has a plan or ride, Home shows the unverified email address.
**Not now** hides this reminder for that rider on this device. Profile >
Security & sign-in > Recovery email still allows verification and corrections.
Returning from the email app refreshes verification status.

A phone rider who signed in within the last 15 minutes can use **Edit email**
to correct an unverified address. This invalidates old links immediately and
leaves the phone password unchanged. With an older sign-in, the app asks the
rider to sign in again first. The new address cannot receive offers
or password resets until verified. The original limits of one link a minute
and five per hour still apply. During a cooldown the correction is saved,
and the rider must request a link after the indicated wait.

## Offer alerts

When HQ issues an offer, the transaction records a single `standby_offered`
inbox entry for the rider, even if staff retry a lost response. The offer ID
identifies the source and the application ID identifies the target. A rider
who has enabled device alerts can also receive an `inbox_update` prompt.
An offer answers a rider's own request, so the news and promotions setting
does not govern these alerts.

The worker checks that the application and its one priced offer are still
open, belong to this rider and have not expired. It considers unread entries
from the last 24 hours and active devices registered by the time of the
notice. It rechecks eligibility before each attempt. Reading the entry,
withdrawing the request, accepting the offer, revoking the device or moving
the device to another account stops pending delivery. The inbox entry remains
available on its own.

With email configured, a new offer also queues one encrypted message for
the commuter's account email, even with no registered device. This includes
offers matched to new route requests. A pending signup address is never used.
The email names the deadline in Ghana time and directs the rider to the
Notifications bell on Home. Fare, journey details and payment stay in the app.

The API attempts delivery immediately after commit. A provider failure leaves
the offer intact. The existing email worker handles temporary failures with
the same idempotency key. It checks the same unread, current offer conditions
as push and rechecks the recipient address on each attempt. A replay cannot
queue another copy. Delivery attempts stop at expiry or after 24 hours,
whichever comes first. Apply `085_plan_offer_email.sql` before deploying
the API.

When a rider verifies a pending signup email, Trotxi queues at most one
missed offer email for that account. It selects the latest unread, open
offer with no previous email and keeps the original 24-hour and expiry
limits. Verification never repeats an existing delivery or creates another
inbox entry or push. The same worker handles retries.

The push title is “Your Trotxi plan offer is ready”. Its data contains
only `type` and a stable `notificationId` for the delivery. The app opens
the authenticated inbox. The rider selects the offer there to see current
terms. No fare, route, phone number, application ID or payment link is sent
to the lock screen. Provider lifetimes are capped at five minutes and
shortened to the remaining offer window.

The API scheduler checks for pending push work each minute when enabled.
Without that scheduler, a separate push worker must be running. Check the
worker and Firebase configuration on the intended environment before
testing a handset. The HQ delivery log distinguishes standby offers from
seat prompts. Provider acceptance alone cannot confirm handset display.

See the [offer delivery tests](../../services/api-next/tests/standby-offer-compatibility.pg.test.ts)
and [provider tests](../../services/api-next/tests/push.test.ts).

## Departure change alerts

A database trigger records `trip_changed` or `trip_cancelled` in the inbox of
every rider on a trip when staff edit it. That includes driver and vehicle
swaps. Only a changed departure time or a cancellation also alerts the phone,
because only those change what the rider has to do. The news and promotions
setting does not govern these alerts.

The worker considers unread entries from the last 24 hours and active devices
registered by the time of the notice. If staff edit the departure again before
an alert is sent, only the latest change goes out. Saving the same time again
does not count as a change. Eligibility is rechecked
before each attempt: declining the journey, reading the entry, or a later
change stops pending delivery. A rescheduled trip that has already left is not
announced.

The alert says the trip changed and asks the rider to check it. It does not say
how, and carries no route, time or trip ID. Its data uses the existing
`inbox_update` type, because released apps ignore types they do not know. The
provider holds it until the departure, for at most 24 hours, so a phone that
was offline for a while still receives it.

See `PUSH-09` to `PUSH-13` in the
[delivery tests](../../services/api-next/tests/push.pg.test.ts).

## Bounded push delivery

`PushNotifications.drain(limit)` considers at most 100 queued deliveries per
run. Up to four accounts send concurrently (fewer if the database pool is
smaller), with each account's devices/events
processed serially. This is bounded concurrency, not a single multicast request:
each recipient retains its own notification and reservation identity.

The worker locks the account, delivery and device and rechecks eligibility before
sending. Accounts locked by another worker or account operation are deferred
without consuming a provider attempt. Device transfer, erasure, decided rides
and revoked driver sessions still prevent ineligible sends. FCM token refresh
is shared across concurrent sends rather than repeated for each recipient.

Each delivery keeps its own accepted, cancelled, failed or retry state. Only
explicitly unregistered tokens are revoked; transient failures use the existing
bounded retry policy. On a database error the run stops claiming new work and
waits for started transactions before failing. A provider acceptance followed
by a database/process failure can still lead to a repeated send on retry; this
is not an exactly-once delivery guarantee. Stable notification IDs are retained.

Measure pending age, run duration and provider errors before increasing worker
concurrency or adding infrastructure. The historical estimates in issue #160
refer to the retired backend and are not current capacity measurements.
See [schedules](../DEPLOY.md#scheduling),
[worker](../../services/api-next/src/notifications/push.ts) and
[delivery tests](../../services/api-next/tests/push.pg.test.ts).

## Event to inbox, and settings concurrency

```mermaid
flowchart LR
  event["Committed service event"] --> inbox["Account-owned inbox row"]
  inbox --> read["Client reads current target"]
  event --> delivery["Eligible push delivery"]
  delivery --> provider["FCM acceptance"]
  provider --> device["Handset delivery if available"]
```

The inbox and push are separate outcomes. Reading an inbox row must fetch the
current reservation/offer rather than trust stale notification text. A provider
acceptance or unread count does not prove a handset displayed a notification.
Not every inbox event implies a push is configured or supported.

Settings use optimistic concurrency: GET preferences and keep its ETag, then
PATCH both values with If-Match. On 412, refresh and let the user reconcile.
Keep pending/error state visible; do not display “saved” before success.
A minute-level value such as 18:30 must remain selectable.

Calls: [read/update settings](worked-examples.md#5-update-preferences-safely).
Code: [inbox and preferences](../../services/api-next/src/notifications/inbox.ts),
[preferences UI](../../apps/trotxi_commuter/lib/Features/Home/widgets/Tabs/profile_notification.dart).
Tests: [notifications](../../services/api-next/tests/notifications.pg.test.ts).
