# Routes, schedules and fleet

Source audit: 2026-11-22.

## Model

A route is a corridor. A reusable physical stop is distinct from an ordered
stop occurrence on a directional pattern version. The same stop can occur
twice on a loop. Patterns have explicit outbound/return direction.

Published versions freeze stop snapshots and configured geometry. Corrections
create another revision, not an edit to operated history. Service schedules
carry weekdays, local departure, effective dates and explicit morning/evening
window. Window and direction are independent.

## Adding a service period

Adding dates to an existing departure requires an active **Publish route changes**
grant, including when retrying a save. Draft editing alone does not permit it.
In Ops, open **Routes & schedules → Departures** and select **Add next period**.
The last service date is inclusive. If the current period ends on 3 January,
the next can start on 4 January. An open-ended period already covers all later
dates. Check each direction separately. A rider needs a new request to select
a new period. Existing requests, offers and trips keep their original schedules.

The API serializes changes to the same departure and checks the dates inside
the transaction. A conflict returns HTTP 409 with `schedule_period_overlap`.
Refresh Departures to see the saved period before choosing new dates.
Changing the departure time or route version still uses the same departure
identity. Separate departures can operate on the same dates.

## Trip identity

Trips retain stable departure, service date and run identity across rescheduling
and cancellation. Generation creates run 1; Ops may create runs 2 through 100
for additional buses on the same departure and service date. A delay past
midnight does not rewrite the service date. Driver/vehicle assignment is an
explicit Ops command. Riders can confirm eligible journeys before assignment;
Ops allocates waiting journeys to actual bus seats.

## Commuter journey search

The Home search button opens **Find your commute**. Riders enter pickup and
destination stop names, choose a travel date and compare matching departures.
Suggestions use published stop names; exact and prefix matches rank ahead of
single-character spelling mistakes. Pickup must precede drop-off on the same
directional pattern version. Schedule weekdays, effective dates and the
version's effective interval constrain the results.

Results show the route, selected stops, route departure time and operating
days, with a route-and-stops map preview. The departure time is for the route,
not an estimated arrival at an intermediate pickup. Results describe scheduled
service, not live buses or available seats.

**Plan this commute** carries the selected journey into Waitlist & offers.
The picker re-fetches schedules before completing the other leg. Riders still
verify their phone, choose travel days and review both legs before submitting.
Existing requests and offers remain visible; search never submits a request
or reserves a seat automatically. The commute picker also exposes this search.

Only public catalogue data is loaded for journey search, in one
`GET /v1/route-catalog` request. The last complete copy is kept in the phone's
cache directory (`PublicCache`), so search opens with saved routes and replaces
them when the current ones arrive. The commute picker's route list does the same. A copy older than seven days, from another API
or from another format is ignored. If the refresh fails, the page keeps the saved
routes and says when they were last updated. The commute picker always reloads
from the server before a journey can be used, so a saved departure is never
submitted. Never put rider, trip, pass or payment data in `PublicCache`: its files
survive sign-out. A route whose departures name a missing direction or version is
marked incomplete and can be retried. **Search the app** remains a secondary entry for trips, payments and
settings; private data is loaded only when that separate search opens.

Search does not geocode arbitrary addresses, infer nearby stops, calculate
transfers or invent local place aliases. Stops and schedules remain Ops-owned.

Sources: `apps/trotxi_commuter/lib/Features/Search/`,
`apps/trotxi_client/lib/commute_selection.dart`.
Tests: `apps/trotxi_commuter/test/journey_search_test.dart`.

## Ops setup

1. Routes & stops → Routes → New route.
2. Stops → New stop: name and valid coordinates.
3. Patterns & versions: create each direction, add ordered stop occurrences,
   trace configured geometry, create and publish the revision.
4. Schedules: choose published version, service window, departure, weekdays
   and effective dates.
5. Fares: publish exact ordered pickup/drop-off prices for offers.
6. Trips: create/generate eligible runs, assign driver and vehicle, then allocate
   waiting confirmed journeys from the manifest.

The map editor is manual drawing, not automatic road routing or map matching.
Publishing/archiving refuses changes that would invalidate existing trips.
Ops must resolve affected work instead of bypassing guards.

Public catalog operations use `/v1/routes`, route schedules, pattern/version
and geometry resources. Ops mutation routes use `/v1/ops`. Driver lifecycle
uses `/v1/driver/trips/{id}` start, arrivals and complete commands.

`GET /v1/route-catalog` returns the same public data in one read: each current
route with its open departures and exactly the patterns and versions they name.
It is paged by route and costs the same number of database queries however many
routes a page holds. Use it to list or search journeys. The per-route reads
remain for older apps and single lookups, and both share one visibility rule.

Sources: `services/api-next/src/transport/`, migrations 001 through 006,
`apps/ops/src/screens/{Network,Trips,Fleet}.tsx`.
See [Ops workflows](ops-console.md) and [live positions](live-positions.md).

## Setup dependencies

```mermaid
flowchart TD
  corridor["Route and physical stops"] --> pattern["Directional pattern"]
  pattern --> draft["Version with stops and geometry"]
  draft --> published["Publish immutable version"]
  published --> schedule["Recurring schedule"]
  published --> fares["Exact stop-pair fares"]
  schedule --> trips["Create or generate trips"]
  trips --> fleet["Assign driver and vehicle"]
  schedule --> offer["Ops subscription offer"]
  fares --> offer
  fleet --> seats["Capacity for bus-seat allocation"]
```

Ops owns this setup. The commuter only selects published service; the driver
does not define the route, price or capacity from the app.

| Object          | Important distinction                                                       |
| --------------- | --------------------------------------------------------------------------- |
| Physical stop   | A reusable place with coordinates                                           |
| Stop occurrence | An ordered visit inside one version; use this ID for fares and commute legs |
| Pattern         | Explicit outbound or return direction                                       |
| Version         | Immutable published stop/geometry snapshot                                  |
| Schedule        | Recurring departure, weekdays and date window                               |
| Trip            | One service date/run; assignment and lifecycle are separate                 |
| Fare            | Effective exact pickup/drop-off pair, not automatically summed segments     |

Worked setup: [API calls](../api/worked-examples.md#1-ops-prepares-service).
Create both directions and publish fares for both before testing an offer.
Publishing a version does not generate trips. A route visible in catalog does
not imply an assigned vehicle or available seat.

For a stale edit, fetch the current edit token and reconcile. For a schedule,
geometry or publication conflict, fix the setup; do not retry blindly or
overwrite historical versions. For missing departures, check generation,
service date, weekday, effective dates and assignment independently.

Developer entry points: [catalog](../../services/api-next/src/transport/catalog.ts),
[trip commands](../../services/api-next/src/transport/service.ts),
[Ops Network](../../apps/ops/src/screens/Network.tsx) and
[Trips](../../apps/ops/src/screens/Trips.tsx).
Tests: [catalog/trips](../../services/api-next/tests/transport.pg.test.ts),
[commands](../../services/api-next/tests/transport-commands.pg.test.ts).
