# Trotxi commuter app

Flutter commuter app over `trotxi_client` and the canonical generated
`api_client`. Build requirements are in [the apps guide](../README.md).

## Implemented flow

Before registration, **Browse routes** shows public routes, ordered stops and
departure times for the selected date. **How it works** explains the steps
without a network request. Prices, plan requests, offers and live tracking
stay behind sign-in.

**Routes** on Home and **All routes** in search show the published catalogue,
including routes with no trips today. Open a route to see its stops, map and
weekly timetable in each direction. Published stops remain visible before a
timetable is available. Signed-in riders can plan a commute on routes with
both directions, request a new route, or view departures by date. The picker
checks the latest timetable before the rider chooses departures and stops.

Signed-in riders can open **My requests** from Routes, Wallet or search.
The page shows waitlist status, offers and pending requests for new routes.
Riders can withdraw either type of request separately or plan a published
route while another route is under review.

Phone and password signup collects full name and contact email, verifies the
phone by SMS, then signs in with the password. Contact email verification is
separate and enables recovery. Riders choose a route, outbound/return journeys
and weekdays, request an Ops offer, review dates, price, ride allowances and
credit values, pay through Paystack, then observe verified fulfilment.

Home, Trips, Wallet and Profile expose reservations/passes, a public route and
stop preview, scoped live bus tracking,
current/upcoming membership, payment recovery/history, ride/credit history,
pauses, commute-change requests, avatar/account controls and support.
Wallet also exposes opt-in card auto-renewal, turn-off and saved-card removal.
The Updates shortcut opens the durable inbox; preferences use the server ETag. When the
rider enables phone alerts, the app registers its Firebase device token and
opens the server inbox from a push tap. Push content is not authorization.

There is no fixed 44-ride subscription, direct public purchase bypass, cash
top-up wallet or single-seat standby cascade. Card auto-renewal requires a
reusable card and explicit consent; mobile money is not charged automatically.
The signup OTP verifies the phone. It is not Ghana Card identity verification.

See [API integration](../../docs/api/README.md),
[offers](../../docs/features/payments-and-wallet.md) and
[notifications](../../docs/api/notifications.md).

Push, map tiles, store builds and production configuration require separate
device and deployment acceptance; source support is not proof a handset
received a notification or rendered a basemap.
For iOS push, the Runner target includes the Push Notifications entitlement and
background modes. The Apple app identifier and signing profile must allow push,
and the APNs authentication key must be uploaded to the matching Firebase app.
Verify registration and delivery on a physical device; Xcode selects the APNs
environment from the signing profile.

## Interface

The commuter theme bundles Inter locally and shares the Figma neutral surfaces,
green actions, form fields, cards, dialogs and sheets across light and dark modes.
Home, Trips, Wallet and Profile sit in the floating navigation capsule, with a
separate search button. Home shows compact trip, plan and upcoming-reservation
summaries from the API. Returning from another tab or trip/inbox screen refreshes
those summaries. Pickup information is shown only when the API supplies a stop;
driver calling and trip sharing are not offered without backend support.
Signup keeps details, password and SMS verification on separate steps,
with live password requirements and a fixed action above the keyboard.

Waitlist requests show a journey summary before submission and require
confirmation before withdrawal. Payment history uses compact transaction cards;
the receipt holds coverage, journey allowances and the full price breakdown.
Support references are behind an expandable section rather than shown as IDs.
Wallet keeps ride allowance separate from available and held money credit.

Profile groups everyday settings and account access. Password and recovery email
have separate screens. A verified phone opens on its current status, with an
explicit action to change it. Support uses configured contact channels, falling
back to the approved `info@trotxi.com` mailbox when no support email is supplied.

Boarding passes use the real server proof and remain high contrast in both
themes. Expired or backgrounded proofs are hidden. Reservation dates, times and
stops come from the API, never from the design preview's sample journeys.

Run `flutter test test/approved_design_test.dart test/remaining_design_test.dart test/figma_home_test.dart`
for narrow-screen, enlarged-text, contrast and screen-state checks. Optional
review renders can be generated with
`flutter test test/approved_design_test.dart test/remaining_design_test.dart --update-goldens --dart-define=DESIGN_OUTPUT=/absolute/output/path`.
These renders are not cross-platform pixel baselines and are not part of normal CI.
