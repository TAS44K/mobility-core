# Boarding verification

Source audit: 2026-10-03.

The assigned driver boards a reservation using a QR proof, boarding code or
photo-manifest selection. All methods converge on one transactional settlement.

## API

- Rider: `POST /v1/me/reservations/{id}/pass`.
- Driver manifest: `GET /v1/driver/trips/{id}/manifest`.
- Boarding: `POST /v1/driver/trips/{id}/boardings`.
- No-show: `POST /v1/driver/trips/{id}/reservations/{reservationId}/no-show`.
- Ops manifest: `GET /v1/ops/trips/{id}/manifest`.

A confirmed, funded journey is eligible for a boarding pass immediately, including
while bus allocation is pending. Unanswered prompts are not eligible. Waiting
journeys appear only in the Ops manifest, not the driver manifest. Viewing a pass
does not allocate a seat or charge a ride. Actual boarding still requires Ops to
allocate the reservation to the driver's bus run first.

Passes are reservation-bound and short-lived. The server validates proofs,
ownership, current assignment, trip and funded-reservation state. Code attempts
have a durable budget. A photo URL is resolved from private account storage,
never trusted from a QR payload.

New QR proofs use a compact, versioned HS256 JWS containing the rider and
reservation identities, a random one-use nonce and the issuance time. They expire
after 60 seconds, with the existing five-second clock tolerance. The payload is
smaller than 180 characters so the app can render a less dense QR with a white
quiet zone. Both QR and fallback code follow the reservation when Ops allocates
another bus. The server resolves the current allocation at scan time and rejects
the wrong run. Previously issued trip-bound JWTs and codes remain accepted under
their original scope checks during rollout. The response's `tripId` identifies
the currently planned or allocated run; it is not the new proof's binding.

A boarding/no-show charge is unique to the reservation. The reservation,
charge, ledger effects, receipt and required events commit together or roll
back. A retry does not deduct another ride. Optional telemetry after commit
may fail without undoing settlement; required accounting does not fail open.

A boarding code is an alternative to the camera, not offline authorization.
The driver still needs an API confirmation. No local offline boarding queue is
implemented. Declined, cancelled or otherwise ineligible seats cannot be boarded
simply because an old QR or screenshot exists.

Sources: `services/api-next/src/boarding/{service,proofs}.ts`,
`tests/boarding.pg.test.ts`, driver Scan/Manifest screens.

After a scan the driver's phone plays a bundled sound at media volume and
vibrates: once briefly for a new boarding, twice for any other result.

## Commuter without a connection

Home saves the code for each confirmed ride in the next 24 hours, with one quiet
request per ride. Opening the boarding pass or revealing the Home code saves it
too. On a connection failure the commuter can reveal the saved four-character
code for that journey.
The code belongs to the reservation. When Ops assigns a bus, changes the bus or
moves the departure, the app keeps the code and updates the journey beside it.
A confirmed rider whose bus is cancelled keeps the code while they wait for
another bus. The app deletes the code when the ride is declined, cancelled,
boarded, completed, paused or missing from a complete reservation list.
Home and Trips offer a shortcut when their reads fail offline. On an offline
restart, only the saved journeys and reconnect action are available, behind
the rider's usual device unlock setting. The driver still needs a connection.

The app keeps up to eight codes with journey summaries and the last successful
update time in secure storage, scoped to the rider, sign-in and environment.
It never persists a QR. Signing out clears the record. While disconnected it
cannot learn about remote changes. It stops showing a code two hours after the scheduled departure, or
at the end of the Ghana service day if the departure time is unavailable.
Expired records are removed on the device timer or at the next restore.

## Online settlement

```mermaid
sequenceDiagram
  participant Commuter
  participant API
  participant Driver
  participant Database
  Commuter->>API: Issue reservation pass
  API-->>Commuter: Short-lived proof and code
  Driver->>API: Submit QR, code or photo selection
  API->>Database: Check assignment and funded reservation
  API->>Database: Commit charge, ride effects and receipt
  API-->>Driver: Authoritative boarding outcome
```

Only the driver assigned to the active trip may perform its boarding work.
The commuter displays the proof; they do not self-board by posting a scan.
Photo selection is a manifest workflow, not facial-recognition KYC.

On a lost response, retry the same action with its idempotency key. The unique
reservation charge prevents a second debit. Do not show success just because
a camera decoded the QR. Wrong trip, stale proof, ineligible reservation or
lost assignment must remain refusals even if an old image/code looks valid.

A later correction must use the supported server behavior; do not directly
edit ride balances. A no-show and boarding must never become two charges.

Code: [settlement](../../services/api-next/src/boarding/service.ts),
[proofs](../../services/api-next/src/boarding/proofs.ts).
Tests: [database cases](../../services/api-next/tests/boarding.pg.test.ts).
Calls: [pass and code boarding](../api/worked-examples.md#4-reserve-and-operate-the-trip).
