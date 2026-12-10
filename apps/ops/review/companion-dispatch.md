# Dispatch on phones and tablets

The private visual review on 3 December 2026 includes the following Dispatch interactions. The product source and regression test were prepared against `preview/ops-ui` at `4509731e98964933009ed3ffaa24f4a1c26951bd`. The visual preview carries the earlier private artwork, maps, search and startup treatment. These changes await Mawuena’s review.

| Scenario                    | Light frame | Dark frame | Checked interaction                                                                                                                                                                         |
| --------------------------- | ----------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dispatch context            | 1275:982    | 1275:94    | Activate each of the four KPI tiles, including from Timeline. The chosen panel identifies itself and its focused heading clears the sticky command bar.                                     |
| Ready to depart expanded    | 1874:953    | 1874:325   | Review matched departures, select Open manifests, choose the second departure, read its rider, return to the chooser and reopen the departure timeline.                                     |
| Available drivers expanded  | 1874:22890  | 1874:22262 | Open the availability panel, open one driver's filtered directory, return, and open the full roster. Exercise a missing company, partial availability, confirmed absence and a failed read. |
| Schedule conflicts expanded | 1874:24261  | 1874:23633 | Open from the summary, verify the selected queue and its same-start total. Resolving a collision remains open.                                                                              |

The source panels are Available drivers `1874:23470` / `1874:22844` and Ready to depart `1874:1533` / `1874:907`. The Ready footer labels **Open manifests** in both appearances, at `1874:1543` / `1874:917`. Both controls have empty Figma reaction lists. The review interpretation lets the operator choose a ready departure and uses its ID to read its manifest. Selecting a driver searches the existing roster by that driver's ID.

The current [companion page](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=4-19) still has no Dispatch frames. The adaptation uses the archive’s 390 × 844 phone and 834 × 1194 tablet and the [responsive guidance](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=2700-53100). The original Ready desktop tiles measure 301.25 × 85.01 CSS px. The app measured 301.8 × 85 at 1440 × 1024.

## Measurements

Rows report the dark visual preview in CSS pixels. Both appearances passed the same text, art, page-width and queue interaction assertions. The text extent comes from DOM text ranges. An empty measurement is never substituted for zero. On phones the explanation has a dedicated line across the card. Tablet portrait keeps two equal columns, while tablet landscape can show four.

| Viewport    | Columns | Updated card height | Previous text outside card | Updated text outside card |
| ----------- | ------: | ------------------: | -------------------------: | ------------------------: |
| 320 × 568   |       2 |               144.3 |                         23 |                         0 |
| 390 × 844   |       2 |               128.6 |                       16.2 |                         0 |
| 430 × 932   |       2 |               116.7 |                        9.5 |                         0 |
| 600 × 900   |       2 |               116.1 |                        2.1 |                         0 |
| 768 × 1024  |       2 |               102.6 |                          0 |                         0 |
| 834 × 1194  |       2 |               102.6 |                          0 |                         0 |
| 844 × 390   |       2 |               102.6 |                          0 |                         0 |
| 1024 × 768  |       2 |               102.6 |                       17.7 |                         0 |
| 1194 × 834  |       4 |               116.1 |                        3.6 |                         0 |
| 1280 × 800  |       4 |               116.1 |                        3.6 |                         0 |
| 1366 × 768  |       4 |                  85 |                          0 |                         0 |
| 1440 × 1024 |       4 |                  85 |                          0 |                         0 |

At the archive phone size, text in the selected trip console also extended 11.4 px beyond the original card. The updated console measured zero text overflow and zero text overlap with its artwork at both archive sizes. The touched Dispatch planning, toolbar and queue controls meet the 44 CSS px touch target. The selected destination was checked with browser hit-testing as well as keyboard focus, including after returning from a manifest.

## Data and coverage

The regular app's authenticated frontend entry point was exercised with intercepted localhost API responses backed by an isolated in-memory SQLite database. The private visual preview ran separately with operational data disconnected. An ordinary fixture returned 1 unassigned trip, 2 matched departures, 2 available drivers and 2 conflicting departures. A paginated fixture returned 1,000 available drivers and 198 unassigned trips on the current departure page. The tests also cover incomplete availability with at least one confirmed driver, incomplete availability with none confirmed, confirmed empty results and unavailable records. Only the active, non-archived roster contributes to current availability. A roster with missing reports has an unknown total. Any driver whose availability is confirmed can still be inspected. The three trip counters apply to the current departure page and its filters.

The dispatch actions use recorded driver, assignment and manifest fields. Testing exercised read-only journeys through the frontend. Server authorization, fleet-operator role isolation, real shift planning, distinguishing returning and relief-ready drivers, a departure’s boarding/check phase, automatic relief matching and the other prototype scenarios remain open. The scheduling action opens the existing departure timeline. The current-shift count shown in Figma would need an authoritative shift dataset. No full desktop scenario was closed by the card measurements.

[Phone and tablet comparison](evidence/dispatch-companion.webp) · [Browser test](tests/dispatch-companion.mjs) · [Scenario index](desktop-states.json)
