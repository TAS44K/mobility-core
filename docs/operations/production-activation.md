# Production activation record

Checked on 23 November 2026. This records preparation and remaining gates, not
production acceptance. Keep the scheduler disabled until the gates below pass.

Current preparation and commands are in [production-launch.md](production-launch.md).
A later check found the repository is private and required-reviewer rules are
absent. GitHub rejected reinstating them under the current billing plan. The
environment setup recorded below is historical preparation, not current approval
enforcement. Keep signing/installer credentials outside GitHub until the gate is
supported, or use the documented controlled manual release process.

The production preparation revision adds durable failure/missed-run monitoring
for all API scheduler groups and an alert-grouping reference. The older worker
coverage gap below describes the original inspection. Runtime deployment,
notification routing and delivery acceptance still remain pending; neither the
new source nor a paused Grafana rule proves notification delivery.

## Completed preparation

- Three GitHub release environments exist with Godfred Awuku as sole approver,
  self-approval blocked, administrator bypass disabled, and `main` as the only
  deployment branch. A teammate initiates releases.
- `mobile-release` has a build-number floor of `0`, based on the owner's
  confirmation that neither store account has been created.
- `mobile-build-*` tags are protected against update and deletion. Automation-only
  creation is not enforced. See [the release record](../mobile-store-release.md).
- Grafana provisioning supports paused preparation, preserves existing pause
  states on updates, and separates production's dashboard from staging's.
- The production dashboard and fifteen rules were provisioned in Grafana. A
  subsequent API read confirmed every production rule is paused and scoped to
  `production/trotxi-api`. Staging rules and notification routing matched their
  pre-application state. [Open the production dashboard](https://stoutanchovy2402.grafana.net/d/trotxi-api-health-production).

Six local provisioning tests pass, including pause preservation, explicit
activation, conflicting flags, denied state reads and Grafana's duplicate-title
rejection. An independent adversarial review found the title collision; it was
reproduced and fixed before the live application. These checks do not establish
production telemetry or notification delivery.

The owner reports excessive monitoring emails and believes notification delivery
was disabled manually. Preserve that choice. Before activation, agree which
failures are urgent, group related warnings, and set appropriate reminder
intervals. Do not restore broad email routing merely because an empty receiver
was found. Any delivery test requires approval and an agreed recipient.

No signing secrets, production credentials, hosting upgrade, provider send or
scheduled execution is part of this preparation.

## Live blockers found

| Area              | Observed state                                                                                                                                    | Required action                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Production API    | `trotxi-api-prod` is suspended on the free plan, with `SCHEDULER_ENABLED=false`.                                                                  | Approve and configure always-on hosting after backend inputs are ready.                                                                 |
| Production inputs | No canonical runtime database URL, maintenance identity, Firebase service account or Resend API key is configured on that service.                | Provision the production database and restricted roles, approve storage/encryption/provider settings, and install credentials securely. |
| Staging scheduler | Staging is also on the free plan; the API scheduler is not configured. The legacy-workflow cutover variable is absent.                            | Arrange an approved always-on test environment before cutover. Do not disable the legacy workflows prematurely.                         |
| Alert delivery    | A staging email contact point exists, but the root and staging notification policies use an empty receiver.                                       | Confirm the recipient and configure a matching policy. Obtain approval for an actual notification test and retain delivery evidence.    |
| Telemetry         | The staging service-silence rule is firing. Loki returned no label data during inspection.                                                        | Restore and verify current metrics. Verify actual log ingestion before creating log-based alerts.                                       |
| Worker coverage   | The existing job-failure metric is emitted for routed maintenance responses, not every direct worker. There is no per-job missing-execution rule. | Add coverage for direct workers and missed schedules before activating production jobs.                                                 |
| Store accounts    | The owner confirms neither Google Play nor Apple Developer enrollment exists.                                                                     | Enroll organization accounts and assign recovery access, then provision signing inputs.                                                 |
| Production builds | Only staging API/Firebase settings are approved in source. No Trotxi Apple signing identity or profiles were found locally.                       | Complete #273, then the signing and installation checks for #278 and #280.                                                              |

Do not infer that staging's database is absent from the canonical variable being
unset; its existing profile maps older variable names. Do not copy those staging
settings into production.

## Monitoring completion gates

The fifteen Grafana rules cover API health, payment backlog, business signals
and durable scheduler failure/missed-run monitoring. Prepare them paused:

```sh
node ops/grafana/apply.mjs --job production/trotxi-api --paused
```

Before `--activate`, record all of the following:

1. Production metrics arrive with `job="production/trotxi-api"`. Confirm the
   memory threshold against the actual hosting plan before enabling that rule.
2. An approved production recipient and a policy matching that service exist.
   Preserve unrelated routes. Confirm receipt of an approved test notification.
3. Every worker has failure and missing-execution coverage. Use bounded job names
   and durable maintenance audit evidence. Do not use timestamped scheduler slot
   strings as metric labels. A process counter alone cannot detect a job that
   never starts or a failure immediately followed by a process exit.
4. Check missing periodic work with sensible delay thresholds and daily work
   against its UTC eligibility window. Avoid false alerts before a daily job's
   first due window. Include failed and interrupted runs, export/query failure,
   and notification-provider backlogs. Logs alone are not a delivery alert.
5. Test one controlled failure and one missed run in an isolated test environment.
   Confirm the alert fires, reaches the recipient and resolves after recovery.
   Do not trigger a charge or delete production records to exercise an alert.

## Service-day acceptance

Use the [controlled cutover](job-scheduler.md#controlled-staging-cutover) once
hosting, providers, the dedicated service identity and monitoring are ready.
Use Paystack test mode and approved test recipients/devices. Record UTC run IDs,
aggregate counts and redacted evidence, not raw addresses, tokens, GPS or provider
payloads. A `no_work` result proves invocation, not delivery or business behavior.

| Work                       | Evidence required                                                                                                                                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Push                       | An approved device receives a queued ride notification and opens the correct trip. Inbox creation alone is insufficient.                                                                 |
| Messages                   | Approved verification/reset email and any enabled SMS arrive; queue age falls. Separate queue delay from provider delivery delay.                                                        |
| Payments and renewals      | A test webhook applies automatically, reconciliation resolves an approved test case, and period close is recorded. Test saved-card renewal only for an explicitly opted-in test account. |
| Trip generation and pauses | Published test schedules produce the intended departures and due personal pauses resume.                                                                                                 |
| Ask riders and defaults    | Both directions receive the next-day requests after 21:00 UTC; unanswered requests resolve under the current midnight rules.                                                             |
| No-shows                   | Eligible unboarded reservations settle once with the expected ride deduction at 23:30 and next-day recovery. Review late services separately.                                            |
| Cleanup                    | GPS, admission, driver-secret, erasure, incident and payment-evidence jobs run against eligible synthetic evidence while preserving holds and ledgers.                                   |
| Route learning             | Eligible test traces yield an update or a recorded terminal blocked outcome. Full blocked batches drain without a false backlog failure.                                                 |
| Recovery                   | An approved restart does not duplicate charges or entitlements; failed/interrupted daily work retries without skipping unrelated jobs.                                                   |

Observe a complete UTC service day, including the nightly window. Keep production
activation and issue closure pending until the evidence is recorded. Do not bulk
replay old jobs or run financial maintenance solely to populate a dashboard.

## Store release completion

1. The owner enrolls the organization in Google Play and Apple Developer. Record
   permanent package IDs, account recovery and named maintainers.
2. Approve production API/site/Firebase settings for each app. Store app-specific
   inputs and signing credentials only in its protected production environment.
3. Generate separate Android upload keys with encrypted off-platform backups and
   approved fingerprints. Provision matching Apple distribution profiles and
   certificates with production push enabled. Follow the credential list in
   [mobile-store-release.md](../mobile-store-release.md#owner-setup-before-enabling-store-builds).
4. A teammate starts the main-branch workflow with a fresh build number; Godfred
   approves. Generate and inspect all four signed artifacts, then verify first
   install, upgrade, push, driver background GPS and privacy on physical devices
   through Play internal testing and TestFlight.

Do not close the signing issues based solely on protected environments or
unsigned validation artifacts.
