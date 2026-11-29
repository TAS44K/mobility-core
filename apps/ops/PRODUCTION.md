# Production Ops on Cloudflare Pages

Production Ops uses `https://ops.trotxi.com` and the Pages project
`trotxi-ops-prod`. Legal pages remain on `legal.trotxi.com`. The existing Render
staging dashboard and its API keep their current settings.

On 28 November 2026, the project and custom domain were created and HTTPS was
verified. Only the closed launch page was published. The existing Render API
`trotxi-api-prod` is still suspended at
`https://trotxi-api-production.onrender.com`, with no production database or
Google client configured. This is hosting preparation, not production acceptance.

## Prepare the domain before backend activation

The closed launch page has no sign-in, scripts, API requests or customer data:

```sh
python3 tool/ops_pages.py --pending --output release-artifacts/trotxi-ops-pending
```

Create a Direct Upload Pages project named `trotxi-ops-prod` and upload that
folder or a ZIP containing its contents as a production deployment. Add
`ops.trotxi.com` through the project's **Custom domains** tab. Check for an
existing `ops` record before accepting Cloudflare's proposed DNS change. Do not
replace any website, legal, mailbox or staging record.

Direct Upload does not require connecting the private repository to Cloudflare.
It also cannot later be converted to a Git-integrated Pages project. Future
reviewed releases use Direct Upload or Wrangler, not automatic branch deploys.

## Activate the dashboard

1. Configure the isolated production API, database, storage and providers using
   [the launch guide](../../docs/operations/production-launch.md). Do not point
   production Ops at staging. Leave schedules disabled during preparation.
2. Create a production Google **web** OAuth client and authorize exactly
   `https://ops.trotxi.com` as its JavaScript origin. Set the backend's
   `GOOGLE_CLIENT_ID` to that ID and `OPS_ORIGIN=https://ops.trotxi.com`. Preserve
   invite-only access and required passkeys. The Render staging hostname has a
   different passkey RP ID, so its passkeys do not transfer to this domain.
3. Copy `ops/production/ops.pages.template.json` to a private working directory.
   Fill `apiOrigin` and `googleClientId` with the approved public identifiers.
   The complete production launch generator also emits this `ops.pages.json`.
   No server key, password, database URL or service-account JSON belongs here.
4. From a clean, reviewed `main` checkout with full CI passed, install locked
   dependencies and build:

   ```sh
   pnpm install --frozen-lockfile
   python3 tool/ops_pages.py --config /absolute/private/ops.pages.json --output release-artifacts/trotxi-ops-production
   ```

5. Upload **only** that output to the existing project as a production
   deployment. If using an already approved, securely loaded Pages credential,
   first confirm the project's `production_branch` is `main` before running:

   ```sh
   wrangler pages deploy release-artifacts/trotxi-ops-production --project-name trotxi-ops-prod --branch main
   ```

   A different branch creates a preview, not a production update. Continue using
   the dashboard's **Production** upload option if that branch setting has not
   been confirmed. The existing DNS-only credential does not grant Pages access;
   it is sufficient for neither CLI deployment nor branch configuration.

The build rejects missing identifiers, the staging Google client, unsafe API
origins, source maps and unexpected executable server files. It copies only the
Vite distribution, adds the reviewed CSP and disables indexing. Documents use
`no-store, no-transform`; only hashed build assets use immutable caching.
Cloudflare's SPA fallback serves deep links while existing public legal HTML
files still resolve. Missing build assets return 404.

Production Ops is released separately from the Render API. On the first launch,
publish the active Ops assets after its production inputs are approved, then run
the backend preflight, migrations and API deployment for the same commit. Ops
sign-in will be unavailable until that API is ready. The preflight checks the
static Ops configuration and source revision, not API readiness, so this order
also works for an empty production database. After deployment, confirm API
`/readyz`, run the combined smoke check and complete sign-in acceptance before
handing the dashboard to operators.

The backend release workflow does not create or deploy a Render Ops service.
Do not place production Pages credentials in GitHub environments without
enforceable release approvals.

## Acceptance

- Confirm HTTPS and the project's custom-domain status are active.
- Check `/`, `/trips`, `/riders` and a direct page reload. Confirm
  `/deployment.json` reports `production` and `active` after activation.
- Inspect the network requests: only the approved production API is contacted.
- Confirm CSP, frame denial, no indexing and document cache headers. Confirm
  hashed assets load, maps render and missing `/assets/` files return 404.
- Complete Google sign-in with the approved first operator's private invitation,
  enroll a passkey and finish the existing owner bootstrap. Confirm an
  uninvited account cannot enter Ops. Never publish an invitation URL.
- Run `tool/production_smoke.py` with the full approved manifest after the API
  and dashboard are both active. A closed launch page is not a successful
  production activation. Record functional acceptance separately from DNS setup.

For a bad static release, select the last reviewed deployment in Pages and
roll it back. Rolling back assets does not roll back database changes. The
pending page is an available closed state; it does not revoke existing API
sessions or replace an incident response.

References: [custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/),
[Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/),
[SPA routing](https://developers.cloudflare.com/pages/configuration/serving-pages/),
[response headers](https://developers.cloudflare.com/pages/platform/headers/).
