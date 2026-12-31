# Production launch preparation

This kit prepares both apps, API, Ops and release checks before paid services
exist. It does not create accounts, purchase compute, change DNS or credentials,
send messages, charge cards, submit to stores or activate schedules.

## Accounts and environment separation

Keep existing staging settings unchanged. Use company-owned access and dedicated
production resources/credentials. Most vendors can keep the same organization
login while isolating the production project, service or key.

| Service                 | Production setup                                                                                                                     | Separation rule                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Paystack                | Approved production business setup, test keys for preparation, live keys for approved launch, production `/webhooks/paystack` URL    | Never put live keys on staging; do not rotate staging credentials during setup                                                 |
| Firebase / Google Cloud | A new production project with four app registrations, dedicated FCM service account and a production Google web OAuth client for Ops | No staging project/sender/client IDs; restrict production access and test the signed app identities                            |
| Render                  | Production API service, always-on API plan when approved                                                                             | Reuse the existing `trotxi-api-prod` if retained; do not accidentally create a duplicate or inherit staging environment groups |
| Cloudflare Pages        | Production Ops at `ops.trotxi.com`, project `trotxi-ops-prod`                                                                        | Separate from staging and the existing legal project; deploy reviewed static assets only                                       |
| PostgreSQL              | A separate production database, owner/API/worker logins, backups and restore target                                                  | No shared staging database, passwords, data copy or migration-owner login on the API                                           |
| Cloudflare R2           | Separate production avatar and erasure-journal buckets, each with its own bucket-scoped access key                                   | Keep both buckets private and preserve existing website/mail DNS                                                               |
| Resend                  | A dedicated production sending-only key for the approved notification domain                                                         | Reuse the verified company domain where appropriate; no full-access key on the API                                             |
| mNotify                 | Dedicated production messaging credentials, approved sender and delivery budget                                                      | Separate staging credentials and verify actual phone delivery with approval                                                    |
| Grafana                 | Dedicated production ingestion credentials and `production/trotxi-api` labels                                                        | Keep admin provisioning tokens outside the API; email routing stays disabled pending approval                                  |
| Apple Developer         | Organization enrollment, App Store Connect records, distribution certificate/profiles and production APNs configuration              | Company-owned custody; separate from staging Firebase/APNs inputs                                                              |
| Google Play             | Organization developer enrollment, two listings, Play App Signing and separate per-app upload keys                                   | Record the installed Play signing fingerprints as well as upload-key fingerprints                                              |

[Paystack separates test/live operation by API key](https://paystack.com/docs/api/).
Its [key-rotation documentation](https://paystack.com/docs/developer-tools/api-keys/)
warns that generating new keys replaces test and live secret keys together, so
coordinate any rotation rather than silently breaking the existing environment.
[Firebase recommends separate projects per environment](https://firebase.google.com/docs/projects/dev-workflows/general-best-practices).
[Resend supports sending-only, domain-scoped keys](https://resend.com/docs/api-reference/api-keys/create-api-key),
and [R2 supports bucket-scoped object credentials](https://developers.cloudflare.com/r2/api/tokens/).

Use existing company Cloudflare/Resend accounts when their access controls meet
these requirements. Separate production resources and credentials provide the
application isolation; a second personal login alone does not. Keep a private
inventory of credential purpose, environment, owner, scope and rotation date,
with recovery copies in the approved vault. Never put secret values in that
inventory's repository copy, a PR or chat.

For shared provider accounts, review staging key scopes too: staging credentials
must not have account-wide access to future production resources. Shared account
quotas can still affect both environments, so review usage limits separately from
key isolation. If those boundaries cannot be enforced, use separate provider
workspaces/accounts before connecting production.

The current R2 adapters use the standard account endpoint. Choose standard
buckets; jurisdiction-locked buckets require a matching endpoint change and
review before use. This is separate from an ordinary bucket location hint.

## Current release approval limitation

On 23 November 2026 the repository was private. GitHub returned HTTP 422 when
required release reviewers were configured: the current billing plan does not
support that protection. The release environments still exist, but their
existence is not approval enforcement. Do not store production signing or
database-owner credentials there while this limitation remains.

Every automated signing/deployment job now checks the actual approval and branch
policies before requesting credentials or reserving a number. The check requires
Godfred as sole reviewer, self-approval and administrator bypass blocked, and
`main` as the only deployment branch. Unsupported or unreadable policy blocks
the job. No plan upgrade or repository visibility change is part of this work.
See [GitHub's availability rules](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/review-deployments).

Use the controlled manual path below while independent approval cannot be
enforced by GitHub. A teammate prepares the reviewed commit and evidence;
Godfred approves and performs the privileged steps on an isolated release
machine/account. This is a human process, not an equivalent automated gate.

## One public configuration

Copy `ops/production/manifest.template.json` to an untracked `manifest.json` in
that directory, or to a private working directory outside the repository. Fill
every null with the real account details after provisioning. No server secret,
private key, password, token or service-account JSON belongs in this manifest.

| Input                                              | Where it comes from                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| API/Ops HTTPS origins and Render API ID            | The approved production services and any custom-domain setup                                                              |
| Public legal origin                                | `https://legal.trotxi.com`, subject to the live smoke check                                                               |
| Session realm                                      | A dedicated `production-*` realm, separate from staging                                                                   |
| Database hostname/name and three role names        | The new production database, using its externally verified TLS hostname                                                   |
| Google web client ID                               | The approved production Google project; register the exact Ops origin for Google sign-in                                  |
| Firebase project/sender and four app registrations | A separate production Firebase project containing Android/iOS for both permanent package IDs                              |
| Public Firebase app IDs/API keys                   | Copy from the actual provider configuration and review independently; these are client identifiers, not Admin credentials |

From the repository root:

```sh
python3 tool/production_launch.py validate --manifest /absolute/private/manifest.json
python3 tool/production_launch.py generate --manifest /absolute/private/manifest.json --output /absolute/private/new-launch-bundle
```

The generator refuses staging destinations/identities, incomplete input, reused
app IDs, unsafe database roles and a sleeping API plan. It creates both app
definition files, matching Android Firebase inputs, a production policy snippet,
Render API configuration, Cloudflare `ops.pages.json`, Ops public build settings and an empty runtime
template. Existing output directories are never overwritten. Review provider
settings and the public Firebase key restrictions before accepting the output.

Generation alone does not unlock production builds. Once the real public values
are reviewed, run the explicit source update:

```sh
python3 tool/production_launch.py install-mobile-policy --manifest /absolute/private/manifest.json
dart format apps/trotxi_client/lib/mobile_build_config.dart
```

This writes only the marked production policy section and refuses to replace an
existing policy. Review and merge that public configuration change through the
full suite. Production remains locked until then. Do not replace staging policy
or manually fake provider files to satisfy a guard.

`render.production.json` is a separate configuration reference. JSON is valid
YAML syntax, but its extension is intentional: a root staging Blueprint sync must
not pick up paid production resources. Apply settings only after approval and
provider-side validation. If `trotxi-api-prod` already exists, configure/import
that service rather than creating a duplicate. The kit does not provision a
database, logins, storage buckets or custom domains.

## Private server setup

Use a secret manager with encrypted recovery backups. Keep migration-owner and
worker connection URLs outside the web-service runtime file. Never copy staging
keys or rotate an existing deployment's encryption keys as a setup repair.

For a **new, unused production environment only**, the owner can generate its
nine distinct encryption/signing keys and two service UUIDs into a new file:

```sh
python3 tool/production_keygen.py --output /absolute/private/new-production-keys.json
```

The file is created with mode `0600`, outside the repository, without printing
its contents or overwriting anything. Back it up before use. This command has
not been run to create real production keys during preparation.

Fill the generated runtime template privately and keep its permissions `0600`.
Use Paystack test mode, `SCHEDULER_ENABLED=false` and `ALLOW_LIVE_PAYMENTS=no`.
Configure Resend, approved SMS delivery, Firebase Admin/FCM, private avatar storage,
a separate private erasure-journal bucket with separate credentials, and OTLP.
Email currently sends from `Trotxi <hello@notifications.trotxi.com>`; verify that
exact sending domain/address in Resend. There is no requirement to use the
previously proposed `notify.trotxi.com` domain. Confirm provider plans and limits
before connecting real users.

Provision independent owner, API and worker database logins. Runtime logins
must have no owner-role membership, schema creation, replication, database/role
creation or row-security bypass. URL credentials stay private; all three URLs
must use their pinned manifest hostname, database and `sslmode=verify-full`. No insecure
TLS override is supported. Configure production API settings directly on its Render
service, without linked environment groups, so the preflight can inspect the
complete configuration. Keep automatic deploys off.

#### Optional private API connection

By default every role uses `database.host`. Keep that public name for the owner
and worker. If the API and database are in the same Render region, a candidate
manifest may also set `database.runtimeHost` to the exact short database ID
shown by Render. Its public name must be that ID followed by
`.<region>-postgres.render.com`. This is an explicit choice for the API login.
The tooling will reject a different host, including the public one when the
private name is pinned.

Before changing the service, run this check in an isolated process in the same
Render network with locked dependencies. Use the current manifest and existing
runtime connection first. Then use the candidate manifest and its matching
`RUNTIME_DATABASE_URL` supplied privately to that process only. Never put a
connection URL in a command argument.

```sh
cd services/api-next
node --import tsx ../../tool/production_backend.mjs --manifest /absolute/private/manifest.json --check-runtime-host
```

The check opens one verified connection and reads its TLS state, database and
login. It reports connect and read time together. A successful offline manifest
check cannot establish that the server certificate covers the private name.
If DNS, TLS or identity checks fail, keep the original configuration. Never
disable certificate checks or substitute an unrelated server name. Only roll
out the manifest and matching runtime URL together after review. Revert both
together if needed. Run any installer using the private API connection from
within that network too.

#### Offline server check

Install locked dependencies, then run the offline server check:

```sh
cd services/api-next
node --import tsx ../../tool/production_backend.mjs --manifest /absolute/private/manifest.json --runtime-file /absolute/private/runtime.json
```

This reuses the server's actual configuration validator, checks provider/project
and database identities, and insists jobs/live money are disabled. It does not
connect to providers or the database, so it cannot prove credentials work.

After the owner explicitly authorizes installation, load
`MIGRATION_DATABASE_URL` and `PRODUCTION_WORKER_DATABASE_URL` securely into the
installer process. Do not paste their values in chat or command arguments.
Append `--install-database --confirm-database EXACT_DATABASE_NAME` to the check.
The installer verifies logins and restrictions, applies the existing contiguous
checksum-verified migrations, refreshes restricted grants, and creates only the
non-human maintenance identity. It never seeds drivers, routes, stops or trips.
Repeated installation preserves existing data. A partial failure requires review,
not a reset, password rotation or a blind retry against another database.

The fresh schema must also be bound to its private erasure journal before the API
can start. After explicit owner approval, run the same backend command with
`--initialize-erasure-journal --confirm-database EXACT_DATABASE_NAME` instead of
`--install-database`. This writes the encrypted register to the dedicated R2
bucket and records its namespace in the database. It is never implicit in the
offline check or migration installer. A missing previously initialized journal
must be recovered, not replaced with a new empty register.

Then run the command with `--check-database`. It uses the restricted API login to
verify the migration inventory, runtime privileges and matching journal writer,
database and device key. This is a database/R2 read check, not a provider send.

## First Operations administrator

Use a separate Google account for Operations. Prepare a private `0600` JSON file
outside the repository containing only `email` and `name`, with the exact
lowercase Google address. Keep the owner connection in the installer process.

1. Run the backend tool with `--create-first-operator`, `--operator-file`,
   `--invitation-file /absolute/private/new-invitation.json` and
   `--confirm-database EXACT_DATABASE_NAME`, alongside its normal manifest/runtime
   inputs. This refuses an existing bootstrap, operator, invitation or conflicting
   account. The invitation is saved privately, never emailed or printed.
2. The owner opens the private invitation URL and completes the existing Google
   sign-in, passkey registration and invitation acceptance flow. The tool does
   not preverify an account or mint a browser session.
3. Run the backend tool with `--complete-first-operator`, the same private
   operator inputs and database confirmation. The existing superadmin bootstrap
   requires the verified Google identity, accepted setup, passkey and recent
   elevated session. It refuses repeat bootstrap. Further users use normal Ops
   invitations; the installer is not a general role-management shortcut.

If the first invitation expires or its private file is lost, use
`--reissue-first-operator` in place of `--create-first-operator`, with the same
owner file and a new private invitation output path. This rotates only the one
initial unaccepted invitation. It supports resuming its pending account without
replacing Google identity or registered passkeys. Existing setup sessions and
pending challenges are revoked/consumed so extending the invitation cannot
revive an old sign-in. It refuses a different email, an accepted
setup, another administrator or an existing bootstrap. No invitation/history row
is deleted and the old token stops working.

## Deployment and checks

Prepare production Ops through [the Cloudflare Pages guide](../../apps/ops/PRODUCTION.md).
The launch manifest no longer needs a Render Ops service ID. Publish the reviewed
Ops build to Pages separately before running the combined production smoke check.
Never deploy an active dashboard with staging credentials.

First apply the approved hosting settings without starting schedules. The
read-only Render check refuses sleeping/suspended services, wrong repositories
or branches, automatic deploys, settings drift and installer credentials on the API:

```sh
python3 tool/production_render_check.py --manifest /absolute/private/manifest.json --runtime-file /absolute/private/runtime.json
```

Set `RELEASE_SHA` to the reviewed full source commit and publish the matching
Ops assets before this preflight, including on the first launch. Its static
configuration checks do not require the API or database to be running yet.
It requires an existing securely loaded `RENDER_API_KEY` and reads service
configuration without changing it. No raw provider values are logged. It refuses
linked environment groups and a truncated inventory rather than claiming those
uninspected inputs are safe.

Where GitHub can enforce approvals, `Production backend release` runs only when
manually started on main. Its default mode validates configuration only. Actual
deployment additionally requires `PRODUCTION_DEPLOY_ENABLED=true`, an independent
environment approval and the explicit deploy input. It requires the selected
commit's full CI, Security and Mobile artifacts workflows to have passed, checks
actual Render API settings before migration, deploys that exact API commit, then runs
read-only checks. It does not configure Render variables or resume a service.

Backend-only main commits do not automatically trigger `Mobile artifacts`.
For such a release, start its full four-build workflow on `main`:

```sh
gh workflow run mobile-artifacts.yml --ref main
```

Wait for completion, then start the release or manual reservation again. The
release gate accepts that explicit full mobile run only for the exact selected
main commit and repository. CI and Security must still be successful main push
runs. Failed, cancelled or pending newer runs continue to block release; PR
checks do not substitute for these full main checks.

For the first deployment only, explicitly select `initialize_journal` after
approving that private R2 write. Every deployment requires the read-only database
and journal check before starting Render. Later routine deployments can explicitly
select `active_production`, equivalent to CLI `--mode active`, to validate already
activated scheduler/live-payment settings. This preserves the server's separate
live-money consent checks and never enables a schedule or charges a card itself.
The default `prepare` mode continues to require test payments and disabled jobs.

Its protected `production` inputs are variable `PRODUCTION_MANIFEST_JSON` and
secrets `PRODUCTION_RUNTIME_JSON`, `PRODUCTION_MIGRATION_DATABASE_URL`,
`PRODUCTION_WORKER_DATABASE_URL`, `RENDER_API_KEY`. **Do not populate these on the
current unsupported private-repository approval setup.**

For the controlled manual path, the owner uses the same checks and installer
from a clean checkout of the reviewed main commit, verifies full CI, and deploys
that exact API commit through Render's dashboard, and the Ops assets through
Cloudflare Pages. There is no need to grant a
workflow signing credentials or pretend a local process is a GitHub workflow.
Set `RELEASE_SHA` to the approved full commit and run the final read-only check:

```sh
python3 tool/production_smoke.py --manifest /absolute/private/manifest.json
```

It checks health/readiness, exact API revision, hidden API docs, public Terms,
Privacy/deletion pages and exact production Ops CSP. Redirects, truncated bodies
and generic homepage fallbacks do not count as success.

## Store packaging without an approval-capable GitHub plan

After organization enrollment, production policy merge and signing setup, a
teammate prepares release evidence; Godfred approves the commit/version, verifies
both stores' highest used build number, and runs from a clean current-main checkout:

```sh
python3 tool/production_manual_reserve.py --number NEW_NUMBER --version MARKETING_VERSION --verified-store-floor HIGHEST_PREVIOUS_NUMBER
```

The tool verifies the authenticated owner, checkout, current main and all three
complete workflows, then uses the existing atomic tag reservation. It does not
sign, upload or query either store. Failed builds burn the reserved number.
Do not use fake `GITHUB_*` variables to call the workflow-only reservation mode.

Package with the explicit local owner mode and approved app-specific private
inputs described in [mobile-store-release.md](../mobile-store-release.md).
Use a fresh, isolated release account/machine, not the everyday development
keychain; provisioning-profile collisions refuse the build. Run each app/platform
in a separate clean workspace because the packaging output directory must not
already exist. Use the same reserved number/version across all four artifacts.
From each clean checkout of the reserved current-main commit, with the private
inputs loaded securely into that process, run one combination:

```sh
python3 tool/mobile_package.py android --app commuter --mode store --manual-owner --number RESERVED_NUMBER --version MARKETING_VERSION
python3 tool/mobile_package.py ios --app commuter --mode store --manual-owner --number RESERVED_NUMBER --version MARKETING_VERSION
python3 tool/mobile_package.py android --app driver --mode store --manual-owner --number RESERVED_NUMBER --version MARKETING_VERSION
python3 tool/mobile_package.py ios --app driver --mode store --manual-owner --number RESERVED_NUMBER --version MARKETING_VERSION
```

Do not copy generated production files into the checkout first. Supply their
reviewed contents through `MOBILE_CONFIG_JSON` and `ANDROID_FIREBASE_JSON`; the
packager creates private temporary files and removes them on success or failure.
The merged production policy must already match those inputs. The owner path
refuses CI, checks Godfred's authenticated identity, clean current main, all three
complete workflows and the existing build tag's exact commit before loading any
packaging input or importing a signing key. A missing or mismatched reservation
does not cause an automatic reservation or repair. A newer main commit requires
a new reviewed reservation. Keep the original reserved version consistent across
the four builds; stop and reserve a new number after a failed build.

The build retains the same native environment/provider, signing-certificate,
artifact privacy and production-entitlement checks as the protected workflow.
Its validation report records the authorized source commit and owner-run path.
This is a controlled human release process, not an independently enforced GitHub
approval. The automated workflow continues to require its existing protected
environments; `--manual-owner` cannot be used there. GitHub API tokens used for
the owner check are removed from the compiler/build subprocess environment.

Keep credentials in the approved vault and temporary process only. Inspect and
archive reports, signatures and symbols before internal-track/TestFlight upload.
Neither helper submits to a store or uploads Firebase symbols.

## Acceptance that cannot be completed before accounts exist

Keep [production-activation.md](production-activation.md) as the runtime record.
Before launch, complete a real backup restore into an isolated database, replay
the erasure journal before reopening service, verify first-owner access and
physical-device push/GPS/offline/boarding/payments, match store disclosures and
published policy versions, and observe a complete UTC service day. Production
credentials and signing inputs must be proven against the actual accounts.

Monitoring emails remain off and production rules paused. Durable scheduler
monitoring now covers failures and missed runs across all sixteen jobs, with a
fixed-group index and no per-rider query. The routing reference groups alerts by
service/severity with four-hour urgent and daily warning repeats. Confirm these
settings and get approval for an alert delivery test before activation. Do not bulk-run historical
charges or destructive cleanup just to populate a checklist. The scheduler cutover
and rollback remain in [job-scheduler.md](job-scheduler.md).

No account enrollment, signature inspection, delivery proof, restore drill or
store review is replaced by these offline tests. The preparation removes setup
work; it does not remove the final acceptance checks.
