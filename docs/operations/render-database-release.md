# Production database releases on Render

The manual **Production backend release** action remains the only automated entry
point. Validation is the default. Merging this code creates no services, changes
no database access rules and starts no releases. If the dedicated workflow is
missing or cannot prove success, deployment stops.

## Provisioning after approval

1. Verify the [production approval policy](production-launch.md#current-release-approval-limitation).
   A teammate dispatches the release on main. Godfred approves it. Self-approval
   and admin bypass must be disabled for this environment.
2. Create a dedicated [Render Workflow](https://render.com/docs/workflows)
   in the API workspace and manifest region. Use the Node runtime, Node 24,
   pnpm 11.5.2, repo `https://github.com/TAS44K/mobility-core`, branch `main`,
   repository root, auto-deploy **off** and no schedule. Restrict configuration,
   code deployment and secret access to trusted release operators. A user who
   can change this service's code can access its database credentials.
3. Set these exact build and run commands, respectively.

   ```sh
   pnpm install --frozen-lockfile --ignore-scripts --prod=false --filter mobility-core --filter @trotxi/api-next
   cd services/api-next && node --import tsx ../../tool/render-release/workflow.mjs
   ```

4. Configure the inputs below privately. Keep the workflow separate from the
   web service. Use direct values and avoid shared environment groups.
5. Rehearse the integration in isolation before enabling the protected deploy
   variable. Verify task registration, exact version selection, approval
   visibility, connectivity, journal readiness and refusal on a failed check.
   Confirm [Render usage pricing](https://render.com/docs/workflows-limits).
   The task uses Flex with no scheduled or always-on worker.

## Input ownership

| Location                                                | Inputs                                                                                                                                                                                                                                        |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub production variables                             | `PRODUCTION_MANIFEST_JSON`, `RENDER_DATABASE_WORKFLOW_ID` (the workflow ID), `PRODUCTION_DEPLOY_ENABLED` (must be `true` for a deployment)                                                                                                    |
| GitHub production secrets                               | `PRODUCTION_RUNTIME_JSON` for offline validation and API comparison, `RENDER_API_KEY` for target checks, workflow versions, tasks and API deploys                                                                                             |
| Render workflow only                                    | `PRODUCTION_DATABASE_JSON` containing exactly the approved manifest's `database` object, `MIGRATION_DATABASE_URL` for the owner and `PRODUCTION_WORKER_DATABASE_URL` for the restricted worker                                                |
| Render workflow, identical to the validated API runtime | `RUNTIME_DATABASE_URL`, `MAINTENANCE_USER_ID`, `DEVICE_KEY`, `ERASURE_JOURNAL_ACCOUNT_ID`, `ERASURE_JOURNAL_ACCESS_KEY_ID`, `ERASURE_JOURNAL_SECRET_ACCESS_KEY`, `ERASURE_JOURNAL_BUCKET`, `ERASURE_JOURNAL_NAMESPACE`, `ERASURE_JOURNAL_KEY` |

The task reads [run and artifact metadata](https://docs.github.com/en/rest/actions/artifacts#list-workflow-run-artifacts).
**`RELEASE_ACTIONS_READ_TOKEN` is required** on the Render workflow even for a
public repository. Grant Actions read access to this repository only. A missing
token, missing permission or exhausted quota blocks the release.

All three database URLs must match the approved **public** hostname, database,
role and `sslmode=verify-full`. The installer verifies the server certificate
and all three identities before applying migrations. Keep IP rules unchanged.
Before any separate restriction, confirm egress from both the API and the
workflow to the public hostname. Account for manual bootstrap, recovery,
backup and operator access separately.

## Release sequence

1. Follow [production launch](production-launch.md) for the exact commit's CI,
   Security and Mobile artifacts checks, runtime mode, API settings and Ops
   verification. Keep `initialize_journal` off on an existing database.
2. GitHub [builds the selected commit](https://api-docs.render.com/reference/createworkflowversion)
   and starts [one version-specific task](https://api-docs.render.com/reference/createtask).
   Only the SHA, GitHub run ID, mode and journal choice appear in its arguments.
   After checking the returned task identity, GitHub uploads a one-day artifact
   containing only the SHA. Its name binds the task run, request and approved
   database settings. An independent dashboard run cannot reuse the artifact.
3. The task requires that exact artifact and the original GitHub release still
   running on main. It checks logins, installs migrations and grants, initializes
   the journal only on explicit first-deploy approval, then checks the runtime
   role, migration inventory and journal. It returns the matching receipt.
4. GitHub requires that exact run to succeed in one attempt before deploying
   the selected API commit. The existing smoke checks and cleanup still run
   in their original order.

## If a release stops

GitHub reports the failed phase when Render supplies it. The only labels are
`approval`, `install`, `journal` and `verify`. Provider errors stay out of logs.
While waiting for a version or task, up to three consecutive transient status
read failures are tolerated within the original deadline. A successful read
resets the count. The dispatcher never repeats a POST.

Do not rerun a database task from the dashboard. A failed, interrupted or timed
out GitHub release can leave work running on Render. Check the task, migration
inventory and journal before authorizing a new dispatch. Never reinitialize
an existing journal or assume a partial migration rolled back. A failed smoke
check after deployment still requires the normal incident procedure.
