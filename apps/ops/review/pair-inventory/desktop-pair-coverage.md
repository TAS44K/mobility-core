# Desktop pair evidence coverage

Of the 665 unique light/dark pairs, 96 have frame-specific interaction evidence. 38 have a measured named journey through the regular app and disposable PostgreSQL at desktop, tablet and phone sizes in both appearances. A tested action can coexist with outstanding controls on the same screen. The overall completion percentage is unavailable. [All pairs and their evidence](desktop-pair-evidence.csv) · [Design inventory](../desktop-states.json)

| Evidence level      | Pairs | Meaning                                                                                                                                                                    |
| ------------------- | ----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source only         |   535 | The inventory identifies both frames. Frame-specific application evidence is unavailable.                                                                                  |
| Reported gap        |    21 | A cited review records a specific unverified operation.                                                                                                                    |
| Layout only         |    13 | Chromium measured workspace regions. The underlying actions require separate evidence.                                                                                     |
| Partial interaction |    58 | A recorded action covers part of a frame, or the UI fixture and database test ran separately.                                                                              |
| Tested journey      |    38 | The linked note traces the named user action across both appearances with a measured frame or dialog and a verified result in the regular app using disposable PostgreSQL. |

## Distribution

| Workspace                              | Source only | Reported gap | Layout only | Partial interaction | Tested journey | Total |
| -------------------------------------- | ----------: | -----------: | ----------: | ------------------: | -------------: | ----: |
| 05 — Authentication & Access           |          18 |            0 |           1 |                   0 |              0 |    19 |
| 06 — Home / Live Operations            |          15 |            0 |           0 |                   1 |              0 |    16 |
| 07 — Dispatch & Trips                  |           3 |            0 |           1 |                   4 |              0 |     8 |
| 08 — Trip Detail & Assignment          |          41 |            0 |           1 |                   1 |              1 |    44 |
| 09 — Routes & Stops                    |          18 |            0 |           1 |                  25 |              1 |    45 |
| 10 — Fleets & Vehicles                 |          65 |            0 |           1 |                   3 |              0 |    69 |
| 11 — Drivers                           |          67 |            0 |           1 |                   2 |              0 |    70 |
| 12 — Riders                            |         104 |            0 |           2 |                   2 |              1 |   109 |
| 13 — Support & Incidents               |          88 |           18 |           0 |                   6 |             21 |   133 |
| 14 — Reports & Analytics               |          79 |            3 |           1 |                   7 |             11 |   101 |
| 15 — Settings & Platform Controls      |           9 |            0 |           0 |                   1 |              0 |    10 |
| 16 — Profile & Account                 |          11 |            0 |           1 |                   0 |              0 |    12 |
| 16A — People & Messages                |           7 |            0 |           1 |                   0 |              0 |     8 |
| 17 — Audit Log & Roles                 |           6 |            0 |           1 |                   0 |              3 |    10 |
| 18 — Subscriptions, Payments & Credits |           4 |            0 |           1 |                   6 |              0 |    11 |
| All                                    |         535 |           21 |          13 |                  58 |             38 |   665 |

## How to read a row

The CSV keeps the same workspace order and names as the source inventory. A pair is identified by both source IDs. The two design links open the exact Figma frames. The evidence link is relative to this directory and points to the applicable passage of the review note. The note links to measurements, captures or tests. Some earlier notes identify the test by filename alone. The test-ID column is empty in those rows. A blank outstanding field means the cited assessment has no additional recorded gap for that row.

A successful layout check, one source ID, a Figma navigation link or a provider-wide test count cannot establish a paired workflow result. The index counts each pair once at its strongest evidenced level. An entire screen can be signed off only after verifying all applicable controls, appearances, data states and their consequences. The aggregate here counts scoped evidence. It cannot establish how many complete-product workflows are ready for a pull request.

The fleet-company presentation destination `3512:156674` / `3512:156376` and the dedicated cancellation overlays `4073:4353` / `4073:4345` have separate evidence outside the frozen list. The external operator portal had no dedicated companion reference. [Finance dialogs](../checkpoints/2026-12-03/finance-plan-records.md) · [Fleet references](../route-operator-contact.md)

The Settings search uses dark detail `770:660` within the dark overview `770:564`. Its light overview is `825:573`. The search evidence covers this control. [Settings search](../checkpoints/2026-12-03/search-and-fleet.md)

The case-call evidence covers selecting a verified case contact, opening an intercepted telephone link, saving a staff-reported outcome and reading the call log. The 18 role-specific ringing, connection and terminal overlays remain open. Recording “No answer” is an observed staff action. The device call result has no independent measurement in this workflow. [Call scope and source references](../checkpoints/2026-12-03/support-case-calls.md)

The reopening record identifies each observed viewport and appearance. Where new evidence shares a frame with an earlier call-history or handoff scenario, the CSV links both notes. Supervisor decisions have no dedicated design pair. [Reopening evidence](../checkpoints/2026-12-03/support-case-reopening.md)

At 390 × 844 px the archived-form note’s layout box extended 3 px beyond the scroll body. The complete last 80 × 9 px of painted text was identical before and after scrolling in each appearance, with 2.5 px of clearance and zero painted pixels outside. This fixture measurement is recorded separately from app workflow coverage. [Source observations](../checkpoints/2026-12-03/support-case-reopening.json)

Reports includes a signed schedule-creation journey, recovery from a lost receipt and return to the selected schedule. The owner-private example also exercises the cancellation and confirmation paths for a recipient. A delivered report requires separate evidence. [Report dialogs, measurements and open controls](../checkpoints/2026-12-03/report-schedule-workflow.md)

Scheduled run files retain their service dates and trip counts. The owner download passed independently of the dedicated Figma delivery history workspace. [Scheduled CSV evidence](../checkpoints/2026-12-04/scheduled-report-files.md)

Delivery history now has a measured run-selection journey. Its evidence covers filters, original recipients, the selected CSV and read recovery. [History evidence and remaining controls](../checkpoints/2026-12-04/report-delivery-history.md)

Recipient-level history and the guarded batch retry retain the selected run and original file. [Retry evidence and outstanding delivery states](../checkpoints/2026-12-04/report-recipient-retry.md)

## Replay

From the repository root, run the script below at the revision containing this index. It reads the committed evidence tree, checks the unique IDs and each cited pair, then writes the index to the chosen directory. The indexed desktop register has SHA-256 `1f044a0fa535406326a92fbcda1ff2872923d53616fa38bfdbf301c9b5fe53a5`. [Index builder and reviewed mappings](build-pair-index.py)

```sh
python3 apps/ops/review/pair-inventory/build-pair-index.py --repo . --output /tmp/ops-pair-index
```
