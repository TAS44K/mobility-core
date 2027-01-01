# Grafana: Trotxi API health

The API sends metrics, traces and logs to Grafana Cloud over OTLP
(`services/api-next/src/observability/telemetry.ts`). This folder turns the
metrics into one dashboard and a set of alert rules, both applied by a script.

- [`dashboards/trotxi-api-health.json`](dashboards/trotxi-api-health.json): the dashboard.
- [`alerts/trotxi-api.json`](alerts/trotxi-api.json): the alert rules.
- [`apply.mjs`](apply.mjs): puts both into a Grafana stack. Safe to rerun.

## Apply

1. In Grafana Cloud: **Administration → Users and access → Service accounts →
   Add service account**, role **Admin**, then **Add service account token**.
   Admin is needed because alert rule provisioning is an admin action.
2. Keep the token in your shell, never in the repo or a chat:

   ```sh
   export GRAFANA_URL=https://<stack>.grafana.net
   export GRAFANA_TOKEN=<token>
   node ops/grafana/apply.mjs --job staging/trotxi-api
   ```

3. It prints the dashboard link and paused-rule count. New rules start paused.
   Ordinary updates preserve each existing rule's pause state. Use `--paused`
   to prepare a whole environment without notifications. Only `--activate`
   explicitly enables every rule; use it after checking telemetry, routing and
   notification delivery. The two flags cannot be combined.

   ```sh
   node ops/grafana/apply.mjs --job production/trotxi-api --paused
   ```

`--job` is the service to watch. Every series carries
`job="<environment>/<service>"`: the environment comes from the
`service.namespace` resource attribute the API sets, so staging and production
never share a graph or an alert. Run the script once per environment; each gets
its own alert group (`trotxi-api-staging`, `trotxi-api-production`). Production
also gets a separate dashboard, preserving the existing staging dashboard link.

Provisioning rules does not configure a notification destination. Inspect
**Alerting → Notification policies** and **Contact points**. A contact point can
exist while all matching policies route to an empty receiver. Confirm the
approved recipient, add a policy matching `service=production/trotxi-api`, and
test delivery with approval before activating rules. Preserve unrelated routes.
An active or firing alert is not evidence that anyone receives it.

## What the dashboard answers

| Row                           | Question                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------- |
| Service level                 | Is it up, fast and correct right now? Which commit is running?                |
| Latency                       | How long do requests take, and which routes are slow or busy?                 |
| Reliability                   | What fails, where, and which scheduled jobs failed?                           |
| Responsiveness and saturation | Is the single JavaScript thread keeping up? Is the database pool exhausted?   |
| Memory                        | Resident memory against the 256 MB plan, heap, and garbage collection time.   |
| Dependencies                  | Latency and failures of calls to Paystack, Google, email, push and storage.   |
| Operations                    | Paystack inbox age, unresolved purchases, live runs, stale GPS, riders today. |
| Public route and map caches   | Hits, misses, shared loads, work avoided, removals and load failures.         |

The public cache panels use 15-minute windows per service and selected instance.
A hit reuses a finished load. A coalesced read joins work in progress. The hit
rate divides hits by hits, misses and coalesced reads together. A gap means
there was no measured traffic. Loads avoided counts both forms of reuse. The
API still checks route revisions or map visibility in PostgreSQL.

Check evictions together with memory and endpoint latency. An eviction means
a cache reached its entry or byte budget. Expirations and invalidations are
normal. An oversized value is returned without being retained. Failed loads
include requests for unpublished or unknown geometries. Compare them with HTTP
status codes before treating them as database errors. These panels add no
alert rules or notification routes.

Deploys appear as annotations when a new `service_version` (the Render commit)
starts reporting.

## Alerts

| Alert                                           | Severity | Fires when                                                                                                                |
| ----------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------- |
| API is not reporting                            | page     | no metrics for about 5 minutes                                                                                            |
| Server errors above 2%                          | page     | 5xx share over 2% for 10 minutes, with real traffic                                                                       |
| Paystack payments are not being applied         | page     | oldest unapplied Paystack event older than 15 minutes                                                                     |
| Payment and trip state is not being reported    | page     | the API reports but its state query has returned nothing for 5 minutes, which blinds the payment, purchase and GPS alerts |
| Memory near the plan limit                      | notify   | resident memory over 200 MB for 10 minutes                                                                                |
| Requests are slow (p95 over 1s)                 | notify   | for 15 minutes, with real traffic                                                                                         |
| Event loop is blocked                           | notify   | p99 delay over 200 ms for 10 minutes                                                                                      |
| Requests are waiting for a database connection  | notify   | any request queued for a connection for 5 minutes                                                                         |
| A scheduled job failed                          | notify   | any failed maintenance run in the last 30 minutes                                                                         |
| A purchase has been unresolved for over an hour | notify   | for 10 minutes                                                                                                            |
| A bus on a live run has stopped reporting       | notify   | any run in progress without recent GPS for 10 minutes                                                                     |
| A third-party service is failing                | notify   | outbound 5xx or connection errors for 10 minutes                                                                          |

These thresholds are pilot starting points. Recalibrate after a few weeks of
real traffic; the rules stay editable in the Grafana UI, and the next apply puts
back what is committed here, so commit any threshold you keep.

The original job-failure counter sees routed maintenance responses. Three
additional scheduler rules read durable group audits, covering all sixteen jobs,
including direct push, email/SMS and privacy workers. Periodic deadlines include
grace; daily deadlines require the correct UTC slot. Interrupted groups older than
15 minutes are failures until later successful work supersedes them. First
activation comes from a database startup receipt, so restarts do not reset
missing-work checks even if the scheduler never reaches its first tick.
An initially new environment is not blamed for daily work predating activation.
Unknown or failed audit queries publish no healthy zeros. Scheduler metrics are
queried once per telemetry export, with an index and fixed group labels. No rider
request triggers this read. Independent standalone worker invocations do not
create scheduler groups and still require their own operator/audit review.

The new critical scheduling rule waits five minutes; the noncritical rule waits
ten minutes. Both are suppressed when API scheduling is disabled. The missing
scheduler-state rule is suppressed when business-state reporting also fails,
leaving the existing database-state alert to cover that outage.

[`production-routing.template.json`](production-routing.template.json) recommends
grouping by service and severity, a four-hour repeat for urgent incidents and a
daily repeat for warnings. Merge these child routes into the existing policy only
after agreeing the contact point and approving a delivery test. It is not an
apply-ready replacement for the policy tree. Staging routing and production pause
states must remain unchanged during preparation. See the remaining gates in
[`production-activation.md`](../../docs/operations/production-activation.md).

Validate provisioning behavior without credentials or external services:

```sh
node --test ops/grafana/apply.test.mjs
```

## Things to know

- **Metrics arrive once a minute.** The SDK exports every 60 seconds, which
  keeps the free tier's data-points-per-minute allowance. Every graph therefore
  has a 2 minute minimum interval, so each rate window holds two samples;
  anything shorter draws nothing.
- **Grafana Cloud keeps only `job` and `instance` as labels** from the resource.
  Version, host and environment live on `target_info`. Queries filter on `job`
  and `instance` only.
- **Silence is detected with `absent_over_time` on memory**, which is reported
  every export whether or not there is traffic, so a quiet night is not an
  outage. For an independent check from outside, add a Grafana Cloud Synthetic
  Monitoring HTTP check on `https://trotxi-api-staging.onrender.com/healthz`
  (free tier).
- **Mobile crash and performance data** stays in Firebase Crashlytics and
  Performance, per `docs/design/observability.md`.
- **Checking changes locally**: run `grafana/otel-lgtm` in Docker, point
  `OTEL_EXPORTER_OTLP_ENDPOINT` at it, and run `apply.mjs` against
  `http://localhost:3000` with a local service account token.
