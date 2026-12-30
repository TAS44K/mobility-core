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

## Place stops and review a road

In **Directions & stops**, open a draft and choose **Place new stop**. Search by landmark,
street, neighbourhood or mapped address code, tap the map, or enter latitude and longitude.
Drag the pin or use its arrow keys to refine the pickup side. Hold Shift for a larger step.
Use the centre button to check coordinates entered by hand. A street result with an
unverified number is approximate.

**Use existing stop** reuses a nearby active stop. **Create and add** saves a shared stop
immediately and adds it to the local draft. Discarding the draft leaves that shared stop in
the library. Route publishing remains a separate action. Existing stops can also be placed
or edited in **Stops** with the appropriate permissions.

An empty, unreviewed leg can show a dashed road estimate. Inspect the path and check
turns, access and bus clearance. The local map can lack connections, restrictions and
recent changes. Treat the line as a planning aid. Choose **Use suggested road** to copy
its intermediate points into the draft, or **Draw manually** to trace the road. Confirm
each leg separately before saving a version. **Clear leg** removes that leg's waypoints
after confirmation and keeps the other legs intact.

Vite builds two same-origin assets from the driver app's Greater Accra PMTiles archive.
The search index loads on first search and the road graph on the first eligible leg.
The browser searches locally and a worker calculates the proposed road. If a lookup
fails, staff can still place stops by coordinates and draw the path manually.
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under
ODbL, using [OpenMapTiles](https://openmaptiles.org/). The search and road indexes
are derived from that data. Keep the map attribution and rebuild both indexes with
the basemap when updating the archive.

For a local browser check, run these commands from `apps/ops` with `OPS_TEST_CHROME`
set to a Chromium executable. The test intercepts API requests and uses test records.

```sh
VITE_API_BASE_URL=http://127.0.0.1:4186 pnpm run build
node review/tests/stop-placement.mjs
```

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
