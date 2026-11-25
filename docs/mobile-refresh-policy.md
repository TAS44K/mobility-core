# Mobile refresh and timer policy

Reviewed against both apps on 25 November 2026. Timers that maintain local age,
security expiry or active-trip GPS have a different purpose from API polling.
There is no new scheduler, provider send or production activation here.

## Commuter

| Timer / trigger    | Policy                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home ride status   | No polling for pending, scheduled, declined or completed journeys. Poll only while boarded or while an allocated trip is active, every 30 to 36 seconds. Pause while hidden, on another tab, covered or already loading.                                                                                                                                                                          |
| Home refresh       | Preserve the last ride and its details during a same-journey read. A failed read shows a notice. Fresh empty/declined/unseated responses replace the old card. Access refusals clear it. No automatic provider retries.                                                                                                                                                                           |
| Home navigation    | Viewing and closing a boarding pass does not reload Home. Brief focus changes and tab visits do not refetch the entire overview. Passive revalidation has a one-minute freshness window. Wallet return refreshes the balance; a changed coverage, commute or access result also revalidates journeys. Explicit pull-to-refresh and returns from pages that can change reservations still refresh. |
| Service day        | One timer at UTC midnight changes the calendar dependency. It does not poll. Cached hero data is scoped to the client/session, direction and service day, and details must match the reservation, planned/allocated trip and current allocation status. Supplemental plan/upcoming/detail caches also clear on access refusals.                                                                   |
| Live tracking      | Keep the existing 15-second interval with jitter for live trips, 30-second stale/awaiting-fix interval and bounded error backoff. Not-started/ended trips do not poll. Pause hidden or covered views. Respect Retry-After with non-negative jitter.                                                                                                                                               |
| Position age       | One-second local display update, only while a visible tracking view has a position. No network request.                                                                                                                                                                                                                                                                                           |
| Boarding proof     | Refresh shortly before the signed proof expires. The one-second countdown cannot keep an expired QR/code visible; stop it on expiry or a failed renewal. Clear proofs in the background. This is security expiry, not journey-status polling.                                                                                                                                                     |
| Phone code screens | One-second local countdown only while the code step still has a live expiry/resend deadline. Stop after those deadlines or leaving the code step. No network request.                                                                                                                                                                                                                             |

Active-trip eligibility uses the authoritative reservation trip status even when
the initial optional detail read fails. Transient detail failures recover at the
same 30 to 36 second cadence. Do not overlap an unresolved detail read or retry a
terminal detail refusal.

Without polling a scheduled journey, changes from Ops are picked up by an explicit
refresh, a later eligible navigation/resume refresh, or the existing notification
flow when the rider opens and responds. This does not introduce a real-time push
subscription for the Home card. The server remains authoritative for confirmation,
pass issuance, boarding, funding and availability.

## Driver

| Timer / trigger            | Policy                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell roster/manifest      | Automatic refresh only during active work and while the shell is visible, every 30 to 36 seconds. No idle or Profile-tab polling. Initial load, explicit refresh, accepted lifecycle actions and assignment notifications remain available.                                                                                                                                                  |
| Trip stop ETAs             | Active, visible trip pages only, every 15 to 18 seconds instead of the previous five-second wakeup. No reads from covered or ticker-disabled views.                                                                                                                                                                                                                                          |
| Route map                  | Fetch on entry, trip identity change or explicit **Reload map**. Do not repeatedly request immutable route geometry or a valid stop-line fallback. The active visible map can still age its local marker every five seconds without an API read.                                                                                                                                             |
| Location coordinator       | Restore on sign-in and recheck on foreground resume. A failed initial read keeps its foreground recovery timer until the roster is known. After a successful idle read, poll only while a trip is active, retaining the background check that detects removal/end. Idle drivers do not need a second roster poll. Accepted start/end responses continue to update the publisher immediately. |
| Native GPS and queue       | Keep the existing active-trip capture/flush cadence, health expiry and bounded end-trip drain wait. These protect capture time, offline delivery and location status. Do not stop them merely because a page or app is hidden.                                                                                                                                                               |
| Configuration recovery     | Keep the foreground-only 30-second retry, with positive jitter. It calls the server only after a configuration failure. Healthy settings do not refetch.                                                                                                                                                                                                                                     |
| Push registration recovery | Keep the foreground-only 30-second recovery, with positive jitter. It retries only while a signed-in owner lacks enabled registration. Healthy registration does not repeatedly POST; denied permissions do not register a device.                                                                                                                                                           |
| Auth splash                | Keep the existing one-off presentation delay. It is not a recurring network timer.                                                                                                                                                                                                                                                                                                           |

The shared foreground refresh helper prevents overlapping work. Its page
eligibility predicate supplements app lifecycle checks; being foreground alone
does not mean a particular page is visible. Positive jitter never shortens the
configured interval. Configuration and device-registration recovery remain
separate from active-run UI refreshes.

## Verification

Widget tests count requests across ten idle minutes, delayed and failed reads,
repeated refresh gestures, brief focus/tab changes, QR navigation, access refusal,
and direction/day changes. Driver tests cover idle versus active coordinator
reads, covered shell pages, local GPS without server read-back, explicit map retry,
refresh eligibility, jitter bounds and non-overlap. Existing expiry, queue,
boarding and location-lifecycle tests remain required.

This source/test review is not physical-device battery, background GPS or push
acceptance. Those release checks remain necessary on signed production builds.
