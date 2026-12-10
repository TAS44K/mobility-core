# Ops audit coverage (29 September 2026)

`GET /v1/ops/audit-events` is a read over existing evidence, not a second command log. It returns actor ID, action, target, reason when retained, and UTC time. It never returns request bodies, provider payloads, keys, PINs, or receipt response snapshots. Access requires an authenticated Ops session. The UI pages 50 rows at a time and can filter by area, exact actor/action/target, and inclusive UTC dates. A cursor is bound to every filter.

| Ops mutations                                                                                  | Durable evidence shown in Audit                                                           |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Routes, stops, patterns and publication                                                        | `catalog_events`                                                                          |
| Service schedules                                                                              | `schedule_events`                                                                         |
| Trips, assignments, reschedules, cancellations and generated trips                             | `trip_events`                                                                             |
| Vehicles, incidents and driver requests/decisions                                              | `fleet_events`                                                                            |
| Incident-detail redaction                                                                      | `incident_redactions` and `maintenance_run_*`                                             |
| Fleet company details, route partner assignments and company monitoring grants or revocations  | `fleet_company_events`, `route_partner_assignment_events`, `fleet_operator_access_events` |
| Driver records and credential issuance, reset and state changes                                | `driver_events`                                                                           |
| Commute slots/requests, journey allocation and rider restrictions                              | `membership_events`                                                                       |
| New-rider standby offers and rider transitions                                                 | `standby_events`                                                                          |
| No-show decisions that change a reservation                                                    | `boarding_events`                                                                         |
| Fare publication and plan pricing                                                              | `pricing_events`                                                                          |
| Minimum app versions and administrator role changes                                            | `config_events`                                                                           |
| Operator passkey reset                                                                         | `admin_passkey_events`                                                                    |
| Operator invitations, activation, access changes, commuter deletion and first-superadmin setup | `ops_team_events`                                                                         |
| Support case creation, ownership, escalation, supervisor acknowledgement and closure           | `support_case_events` (staff, case, action and timestamp)                                 |
| Manual payment-review decisions                                                                | `payment_review_commands` (decision and reason only)                                      |
| TEST refund initiation                                                                         | `refund_initiations` (intent and reason, not provider settlement)                         |
| GPS evidence-hold creation and release                                                         | `gps_events`                                                                              |
| Manual and scheduled maintenance, including no-work and failures                               | `maintenance_run_starts` and `maintenance_run_outcomes`                                   |

The read does not imply that every event is an administrator action: driver and rider operations also appear in some of these tables. “Actor” means the user whose ID the durable source recorded. The current user row supplies a display name for convenience; it is not a historical role assertion.

Staff permission requests and decisions appear in the security audit for the requester and assigned reviewer. The request is recorded in `ops_access_reviews` and its signed decision in `ops_access_decisions`. Both individual and bulk report delivery retries retain the initiating staff member and operation in `transport_commands`. The report run keeps each recipient’s delivery attempts.

Internal conversation creation, sending and read acknowledgements have immutable `transport_commands` receipts. The communications audit shows the operator, operation, receipt ID and timestamp. Message text and participants are accessible through the conversation membership check.

`services/api-next/tests/ops-audit-coverage.test.ts` pins every published Ops mutation to one of these sources and pins the full scheduled-job list to the worker run recorder. Adding a privileged operation or scheduled job without reviewing its evidence makes CI fail. The sampled read tests cover role grants, payment decisions, trip assignments, configuration changes and manual maintenance. Audit reads require an authenticated Ops session; commuter and driver routes expose none of these rows. The two maintenance tables are append-only and have no automatic deletion job. They contain only IDs, a bounded operation name, origin, status, counts and timestamps, so they remain available for the lifetime of this staging database unless a separate retention policy is approved. Database backups may retain older copies under the hosting provider's policy.

## Explicit limits

- **Historical migration boundary:** maintenance attempts before migration 032 have no run records. The new rows record only future attempts. An unmatched start indicates that execution was interrupted before an outcome could be written.
- **Outcome linkage:** an audit row for a command does not imply the provider accepted a refund, delivered an email, or that every batch item succeeded. Those are separate provider/delivery and maintenance outcomes.
- **Historical attribution:** the current display name can change or be erased. Actor ID is durable; a historical label would need a bounded, privacy-reviewed snapshot policy.

Maintenance starts and outcomes retain only actor, operation, origin, timestamps, status and bounded counts. They do not imply a provider accepted a payment or delivered a message; those facts remain in their respective evidence tables.
