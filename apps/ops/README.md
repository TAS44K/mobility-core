# Trotxi Ops console

The desktop operations workspace for dispatch, support, payments and platform
control. It is a React + Vite static site and talks only to the reviewed `/v1`
contract generated into `src/generated/api.ts`.

## Access

An operator signs in with an approved Google account and then completes a
WebAuthn passkey check. Access tokens remain in memory; the rotating refresh
token is scoped to the browser tab. Every `/v1/ops/*` request is still
authorized by current database role and passkey elevation on the API.

Access is invite only. A superadmin uses **Monitor & control → Team & access** to enter a
name and Google email. The recipient follows the email link, signs in with that
Google account and completes passkey setup before entering Ops. Invitations
expire after 48 hours; the directory supports resend, cancellation and whole-account
deletion. Cancelling setup after an invitation is claimed also deletes the account.
Deletion is confirmed explicitly and does not downgrade the person to commuter.
Ordinary administrators cannot grant access, delete operators or reset passkeys.

The first superadmin is an existing approved administrator promoted through
the one-time [installer command](../../docs/DEPLOY.md#first-superadmin-setup).
The website cannot bootstrap itself. Lost passkeys require another superadmin;
there are no emailed passwords or recovery codes.

## Service periods and waitlist offers

Under **Routes & schedules**, choose a route and open **Departures**. A route
publisher can use **Add next period** on the latest finite schedule for each
direction. This keeps the departure identity, time, current route version and
operating days. The final service date is inclusive. An open-ended departure
already has future coverage. Review both directions and available capacity.

An existing request stays linked to the exact schedules the rider selected.
Adding a period never moves the request, trips or existing offers. If the rider
needs the next period, have them choose it on a new request. Avoid shortening
a monthly offer just to clear a date warning.

In **Waitlist & offers**, the coverage end is exclusive. For example, when
both schedules run through 3 January, enter 4 January to include the third.
Each direction needs a ride on a requested weekday. Changing dates updates a
fare-based price. For a manual price, enter a new amount or explicitly confirm
the previous amount. Credits cannot exceed the fare per ride or the total
package price across all rides.

If a send times out, retry within the same dialog to request the original
receipt with the same terms. For a rejected offer, give support the error
reference without sharing rider details.

## Local development

Use Node 24 and run from the repository root:

```sh
pnpm --filter @trotxi/ops dev
```

Public build values. `VITE_API_BASE_URL` is required: `dev` and `build` refuse
to start without it, and it must use HTTPS except for a local API. Staging uses
the value below; a production build sets its own.

```text
VITE_API_BASE_URL=https://trotxi-api-staging.onrender.com
VITE_GOOGLE_CLIENT_ID=<Google Web client ID>
VITE_OPS_BUILD=1
```

No secret belongs in a `VITE_*` variable; Vite embeds them into the browser
bundle. Map styles and PMTiles locations come from the API's public `/bootstrap`
bootstrap response.

The local Vite preview is useful for layout and component development, but it
cannot complete the staging sign-in flow by merely using staging's Google client
ID. Google requires the browser's exact origin (scheme, host and port) on that
client's Authorized JavaScript origins list. The API also verifies WebAuthn
against its configured Ops origin and relying-party ID. For a full authenticated
walkthrough, deploy the Ops static site at its approved staging HTTPS origin,
authorize that exact origin in Google Cloud, and configure the API's existing
Ops/CORS origin setting to the same site. Do not bypass the passkey gate or add
arbitrary local preview ports to the staging OAuth client just for visual QA.

## Verification

```sh
pnpm --filter @trotxi/ops typecheck
pnpm --filter @trotxi/ops test:coverage
pnpm --filter @trotxi/ops build
```

The main shell and screens are route-split. MapLibre/PMTiles is isolated in its
own browser chunk and loads only when a map is shown. Live positions refresh
from the single Ops overview snapshot every ten seconds. Payments and Support
load only the selected queue.

## Deployment

`render.yaml` defines `trotxi-ops-staging` as a static site with an SPA rewrite.
The Blueprint sets the API's `OPS_ORIGIN` to this site's exact HTTPS origin;
the backend uses that value for both browser CORS and the passkey RP/origin.
No extra WebAuthn secret is needed.

After CI passes on `main`, `.github/workflows/deploy.yml` deploys the API and
then this static site from the same commit. Render's own auto-deploy stays off
so an unreviewed push cannot bypass the CI gate.
