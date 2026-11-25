# Journey confirmation and bus allocation

Source audit: 2026-11-22.

A reservation belongs to a rider, service date, direction, trip and paid period.
Direction is explicitly `outbound` or `return`; it is not inferred from
morning/evening or the hour. Pickup/drop-off are version-owned stop occurrences.

## Operations

- `POST /v1/me/reservation-decisions`: confirm or decline.
- `POST /v1/ops/reservations/{id}/allocation`: allocate a confirmed journey to a bus run.
- `GET /v1/me/reservations` and `/{id}`: own reservation state.
- `POST /v1/ops/maintenance/ask-dispatch`: create eligible prompts.
- `POST /v1/ops/maintenance/reservation-defaults`: settle unanswered requests.
- `POST /v1/ops/maintenance/no-shows`: settle eligible unboarded seats.

Confirmation checks paid coverage for the departure, commute selection,
restrictions/pauses and offered weekdays/allowance. A missing or full bus does
not reject an eligible rider's explicit confirmation. If a physical seat is
available, it is allocated immediately. Otherwise the reservation remains
`pending` with `journeyConfirmed: true` until Ops allocates it.

Both allocated and waiting confirmations hold one ride from the funded period.
Repeated confirmation does not hold another ride. Confirmation alone does not
charge a ride. Declining releases the hold. Defaults still act only on unanswered
requests and can reserve a seat or mark overflow unseated; they skip journeys
already explicitly confirmed. Operator cancellation does not charge.

Unallocated confirmations expire after their Accra service day. The next rider
membership read or booking attempt marks them unseated and releases their holds before
checking either total rides or the offer's directional allowance. Expiry does
not charge a ride and does not release allocated seats. Scheduled reservation
defaults use the same expiry path. Queued confirmation
pushes recheck the journey decision and stop once the rider has confirmed.

The commuter app shows **Journey confirmed** and a boarding pass while waiting,
with a clear notice that bus details will follow. Tracking and bus details appear
after allocation. Driver manifests contain allocated
riders only. Ops manifests also show confirmed journeys awaiting allocation for
the same schedule and service date.

### Allocating buses in Ops

1. Open **Trips** for the service date and direction and review confirmed demand.
2. Assign a driver and vehicle to the selected bus run.
3. If another bus is needed, create a trip with the same schedule and service
   date and use bus run 2, 3 and onward. Generation continues to create run 1.
4. Open that bus's manifest and use **Allocate to this bus** for each waiting rider.
5. Allocation rechecks paid eligibility and physical seat availability. Concurrent
   allocations cannot overfill a bus. The rider's existing pass can now be used
   on that bus, subject to the normal boarding checks.

Cancelling one bus run cancels its allocated seats but preserves confirmed
journeys still awaiting allocation. Ops can allocate those waiting journeys to
another run. No planned-capacity fields or segment-capacity calculation is used.

A prepaid renewal can fund tomorrow's departure before its coverage starts.
The ride is attributed to the renewal, not the currently active period.
Generation/ask-dispatch must run in the right order; a preferred notification
hour alone does not schedule these jobs.

Staging's service workflow generates the next seven days of trips at 01:30 UTC,
creates tomorrow's prompts at 21:00, runs defaults at midnight and settles
no-shows at 23:30. Both directions are included. Push delivery remains a
separate worker invocation, not an implied effect of the ask schedule.
See [scheduling](../DEPLOY.md#scheduling).

Boarding/no-show consumption is atomic and idempotent. There is no offline
boarding promise or automatic released-seat offer cascade.
See [boarding](boarding.md), [notifications](../api/notifications.md) and
[manual operations](../runbooks/rider-services-staging.md).

Sources: `services/api-next/src/membership/service.ts`,
`services/api-next/src/boarding/service.ts`, migrations 013, 042 and 054.

## Confirmation flow

```mermaid
flowchart TD
  trigger["Rider confirms"] --> departure["Resolve departure"]
  departure --> period["Find paid period covering departure"]
  period --> eligible{"Journey and rider eligible"}
  eligible -->|"No"| refused["Return refusal"]
  eligible -->|"Yes"| capacity{"Capacity available"}
  capacity -->|"Yes"| reserved["Reserved seat"]
  capacity -->|"No"| waiting["Journey confirmed, awaiting allocation"]
  waiting --> ops["Ops provisions a bus and allocates a seat"]
  ops --> reserved
  reserved --> boarded["Board or settle no-show"]
```

Ask-dispatch creates prompts; it is not payment or boarding. A missing scheduler
is different from missing coverage. Defaults act on unanswered requests, while
a commuter's explicit confirm/decline records their decision.

For day-ahead renewal booking, select the period by the trip's departure time,
not today's wallet view. An explicit decline does not require a paid booking.
Do not select a random period when multiple departures make the result ambiguous.

| Result                     | UI/recovery                                                                 |
| -------------------------- | --------------------------------------------------------------------------- |
| `coverage_required`        | Check the selected departure is inside paid coverage                        |
| `departure_unavailable`    | Re-read catalog/trips; do not substitute a different journey silently       |
| Bus missing or full        | Show journey confirmed while Ops arranges allocation                        |
| Restriction refusal        | Show the reason; payment does not override it                               |
| Confirmation response lost | Repeat the same command/key, then read the reservation                      |
| Operator cancelled bus run | Show cancellation for allocated seats; retain waiting confirmations for Ops |

Code: [membership service](../../services/api-next/src/membership/service.ts).
Tests: [membership](../../services/api-next/tests/membership.pg.test.ts) and
[renewal booking](../../services/api-next/tests/pricing.pg.test.ts).
Calls: [confirm and pass](../api/worked-examples.md#4-reserve-and-operate-the-trip).

## Ride ratings

After boarding a trip that has completed, the rider can submit one private
rating from one to five stars. The commuter app shows the rating on completed
trip details and on Home for the selected completed ride. Selecting stars does
not submit them; the rider taps **Submit rating**. Saved ratings are read-only.

`POST /v1/me/reservations/{id}/rating` accepts `{ "stars": 1..5 }` and an
idempotency key. Only the reservation owner can submit. Pending, reserved,
missed and cancelled rides cannot be rated; boarding alone is not completion.
The response is `{ data: { stars, ratedAt } }`. Reservation details include the
saved rating, and reservation lists include optional `tripStatus` so an active
boarded ride is not labelled completed. Clients talking to an older server
must not infer completion from boarding.

There are no review comments, public driver scores or pricing changes in this
feature. A rating never changes a reservation, ride charge or credit balance.
The score and rating timestamp are cleared during account erasure. Existing
membership command/audit identifiers follow their existing retention policy.
No score-derived fingerprint is retained: rating replay compares the erasable
score itself. Deployment requires migration 049 before the app
can submit ratings.

## Plan durations

New requests support `weekly`, `biweekly` (every two weeks) and `monthly`.
Annual is retained only to read historical purchases and requests. New annual
requests, offers and checkout are refused. Existing paid coverage is preserved.
Auto-renewal of a historical annual plan stops for a new offer instead of
charging again.

Ops still reviews the exact coverage dates, journey ride allowances, price and
unused-ride credit. Default coverage suggestions are seven days, fourteen days
or one calendar month, with month-end clamping. The agreed offer dates remain
authoritative. There are no new self-service pricing pages or invented weekly
prices. Migration 050 extends stored plan values without rewriting paid history.
