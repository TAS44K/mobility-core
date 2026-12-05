# Trotxi Ops private review for 3 December 2026

Mawuena’s private integration preview contains the revised KPI artwork, map credits, Home controls and fleet company editor. The source for this review was `4509731e98964933009ed3ffaa24f4a1c26951bd`. The product edits are held for visual review. This checkpoint records evidence only. [Private preview](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/)

| Figma light / dark                                      | Interaction checked in the regular app                                                                                        | Result                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `599:608` / `593:480`                                   | Open Home, search by route, driver, plate and vehicle label, change filters, day and shift, refresh, hide and restore the map | 15 checks at eight widths in both appearances using isolated SQLite records. A refresh changed seat occupancy from 0% to 40%. An unavailable overview showed dashes. The smallest control measured 44 × 44 CSS px.                                                                                                        |
| `599:608` / `593:480`                                   | Open map credits by touch and keyboard on the interactive map, fallback map and satellite imagery                             | 30 size and appearance combinations and 120 locally intercepted provider-link activations. The four companion layouts started with a 44 × 44 px disclosure. At 1440 px the desktop base credits opened expanded.                                                                                                          |
| `2225:5748` / `2225:5164`                               | Fleet → By operator → search → selected company                                                                               | Search distinguished two same-name companies by their stored IDs and regions. Each opened the correct vehicle list.                                                                                                                                                                                                       |
| `3656:34` / `3656:2` → `3512:156674` / `3512:156376`    | Route contact → recorded partner → return to the route                                                                        | A route’s operating partner, each vehicle’s owner and the driver’s employer are independently recorded. The existing route contact regression passed in both appearances.                                                                                                                                                 |
| `2226:5865` / `2226:5286` → `2227:32659` / `2227:32039` | Edit the fleet company, save, reload and check the second company                                                             | `OPS-PARTNER-02` verified search, paged owned vehicles, version conflicts, audit and safe retries in isolated PostgreSQL 16.4 with PostGIS 3.4.3. `OPS-PARTNER-03` saved and reloaded through the regular UI in six browser runs at 390, 834 and 1440 px. The original route partner and owned vehicle records persisted. |

The four Home cards in Mawuena’s screenshot now reserve 62.4 × 36.1 px for each illustration at a 390 px phone width, down from 93.6 × 54.6 px. The van itself measures 49.5 px wide, down from 91.6 px. On an 834 px tablet each illustration fits an 80 × 46 px field. We measured 56 KPI positions across 14 workspaces and six illustrated Settings categories at 11 widths in both appearances. All 1,364 observations passed the text and artwork fit checks. Maximum page horizontal overflow measured 0 px. [Tiles in both appearances](tiles.webp) · [Tiles after an isolated-data refresh](populated.webp)

[Compact and expanded map](credits.webp) · [Home date and shift controls](controls.webp) · [Company editor with isolated records](company.webp)

The normal Ops package passed 188 UI tests, 27 contract checks and all 37 operations and assembly tests. The disconnected private preview contains no live operational session. Saves and recovery were exercised through the normal app against isolated records. The hosted package for visual review is version 8, SHA-256 `582f041f6f8934782566848f769bf63e9cf8825e96ba8d9a1ffd88f52ffa6e6d`. The private source retains the replayable test evidence, screenshots and product patch.

## Design decisions and open workflows

The Figma companion page contained zero workflow frames on 3 December. The phone and tablet layouts follow its responsive guidance and archived dimensions. The light and dark desktop company frames show the same editor fields. Their Save and All operators controls had no click reaction. We implemented a version-checked save with a receipt and a return to the company directory. A known company’s vehicle count includes only nonarchived vehicles explicitly owned by that company. A missing company, unavailable read, absent contact and confirmed zero have separate outcomes. [Figma companion page](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=4-19) · [Responsive guidance](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=2700-53100)

The remaining chains include Assign Partner (`2006:784` / `2006:267`), own-asset access for external operators, specific rider offer withdrawal (`2537:50515` / `2537:49811`), support escalation with history (`2761:66738` / `2761:66706`), finance adjustment and recovery, scheduled report delivery and privileged-access decisions. Responsive fit alone does not establish a complete desktop scenario. Continue from the [665-pair ledger](../../desktop-states.json).

## Review job runtime

The private branch job started at 03:51 UTC, continued through the light route interactions and reached the dark phone save-version dialog. GitHub cancelled it at 04:03 while the route tests were still advancing. On the previous revision, the same review job was also cancelled. The branch-only job now allows 25 minutes for the existing database, build and browser checks. [Interrupted run](https://github.com/TAS44K/mobility-core/actions/runs/47030767139)

The updated private candidate includes a thinner joined search field, smaller individual seat symbols and recovery of interrupted fleet edits. The follow-up records the scenario IDs, source frames, measurements and isolated test outcomes. [Search, seats and fleet recovery](search-and-fleet.md)

The longer branch verification completed successfully, including the isolated Postgres work and Chromium route checks. [Completed workflow](https://github.com/TAS44K/mobility-core/actions/runs/47032662272)

The assignment, external company monitoring and opening-screen checks have regular-app measurements and an interactive private example. [Fleet assignments, external access and startup](fleet-access-and-opening.md)

The rider offer review covers keep, withdraw, reoffer and stale acceptance. The same checkpoint records the updated loading line. [Rider offer withdrawal and loading copy](rider-offer-and-loading.md)

The Support check follows a case from intake through supervisor acknowledgement and a retained timeline. [Supervisor escalation and retained case history](support-escalation.md)

The Dispatch example covers selecting a relief crew, rejecting changed availability, replaying a lost receipt and reopening the assigned trip. [Dispatch relief reassignment](dispatch-relief.md)

The Finance checkpoint records the active-plan count correction, payment ownership on reload, monthly membership endings and the dedicated Cancelled Plans dialogs in the design and presentation. [Finance plan records, measurements and private preview](finance-plan-records.md)

The 201-review reconciliation fixture covers paged records, the selected purchase, idempotent decisions after a lost receipt and phone table fit. [Reconciliation queue and ledger navigation](finance-reconciliation.md)

The provider comparison covers exact and discrepant charges, refund identity, missing evidence, match and flag decisions, linked records and three ledger filters. [Provider comparison and ledger filters](provider-comparison.md)

The Dispatch conflict review measured a missed 25-minute overlap and verified both repaired Reassign connections in the editable Figma source. [Dispatch interval and manual reassignment](dispatch-interval.md)

The private Dispatch candidate resolves overlapping driver and vehicle assignments through a checked crew change and a retained trip receipt. [Dispatch interval results and device evidence](dispatch-interval-results.md)

Support queue recovery covers loading, confirmed empty, unmatched search, unavailable data, retry and retained case creation. [Support queue interactions, measurements and scope](support-queue-recovery.md)

Two-account case-owner handoff and the complete 665-pair evidence index are available. [Handoff interactions and measurements](support-owner-handoff.md) · [Desktop pair coverage](../../pair-inventory/desktop-pair-coverage.md) · [Private workflow previews](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/review/index.html)

The case-call review covers participant eligibility, staff-reported outcomes, history on reload and redial. The evidence records the refresh fix and the outstanding provider and closed-case screens. [Case participant and call history](support-case-calls.md) · [Regular interaction measurements](support-case-calls.json)

The closing version 22 regressions cover two-account handoffs, four queue data states and offline phone scrolling. [Post-publication measurements](post-publication-regressions.json)

The reopening review covers both closed-case entry points, eight PostgreSQL scenarios, scoped signed desktop checks and local companion interactions. The updated product has completed 12 of 12 signed sessions on the final build. The owner-private example passed all six hosted sessions. [Open private review](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-reopen/index.html) [Reopening evidence and open checks](support-case-reopening.md) · [Scenario records](support-case-reopening.json)

The separate scheduled-report and Audit candidates have four isolated database scenarios. [Source controls and measured service outcomes](report-schedule-and-access.md)

The signed Reports workflow covers creating an Accra schedule, recovering the same save and reopening the selected record. [Version 27 private Reports preview](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/report-schedules/index.html) · [Regular, hosted and standalone evidence](report-schedule-workflow.md) · [Per-scenario measurements and source actions](report-schedule-workflow.json)
