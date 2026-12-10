# Dispatch schedule conflicts and manual reassignment

Two services shared a driver for 25 minutes. In both appearances the old Dispatch queue displayed zero. With the private candidate, the tile reports two affected departures, and each row identifies a driver overlap. A dispatcher can open either trip, choose Reassign, select or clear a proposed crew, inspect six eligibility checks, confirm and reopen the saved assignment. The queue returns to zero after the conflict clears.

[Interactive private Dispatch example](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/dispatch-conflicts/index.html) · [Observed defect and repaired Figma links](dispatch-interval.md) · [Measurements and published asset hashes](dispatch-interval-results.json)

| Scenario                 | Checked behavior                                                                                                                                                                            | Evidence                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPS-DISPATCH-CONFLICT-01 | Shared driver, shared vehicle, both resources, adjacent services, missing duration, simultaneous start, cancelled departure, captured active target, cross-page and midnight boundaries.    | Isolated PostgreSQL and normal Ops endpoints. In a page size of one, both departures independently reported the collision.                                                                                 |
| OPS-DISPATCH-CONFLICT-02 | Two affected departures for 60-minute runs starting 35 minutes apart, zero for adjacent runs, a dash for incomplete timing, and a separate error and retry for an unavailable read.         | The logged-in app and the owner-private interactive example exercised all four outcomes in six viewport and appearance combinations.                                                                       |
| OPS-DISPATCH-CONFLICT-03 | Choose the affected run, open Manual reassignment, select or clear a crew, return to unassigned trips, reopen the chosen run on reload, confirm, reload the new driver and clear the queue. | Each of the six regular browser sessions recorded one successful assignment. The existing competing and lost-receipt relief checks passed. The manual flow also passed twice in the offline phone preview. |

## Measurement and design decisions

The tile counts distinct affected departures in the filtered page. Each row checks scheduled or active assignments for its recorded driver and vehicle across all pages and both sides of midnight. One trip involved in two clashes counts once. A later departure exactly at the earlier service’s end is adjacent. Matching starts establish overlap even if a duration is missing. For different starts the earlier trip’s recorded end determines the result. The maximum permitted running time is 24 hours. Active trips use the planned terminal time captured when the trip started. A competing assignment with insufficient timing evidence prevents an exact zero. The screen reports a lower bound when it has both confirmed conflicts and unresolved departures.

The editable conflict frames are 1874:24261 and 1874:23633. Their Reassign actions now lead to 1893:1298 and 1893:670. The presentation’s Assign selected crew actions lead to 3716:25 and 3716:2. In the app a crew requires deliberate selection, eligibility checks and a version-checked confirmation. The displayed percentage measures the fraction of six checks met. It makes no estimate of travel time.

| Viewport    | Queue width | Crew row height | Enabled assignment button | Confirmation width | Page and panel overflow |
| ----------- | ----------- | --------------- | ------------------------- | ------------------ | ----------------------- |
| 1440 × 1024 | 336.8 px    | 72.5 px         | 38 px                     | 680 px             | 0 px                    |
| 834 × 1194  | 776 px      | 64 px           | 44 px                     | 680 px             | 0 px                    |
| 390 × 844   | 344 px      | 64 px           | 44 px                     | 358 px             | 0 px                    |

These values were measured in both appearances. The desktop crew row matches the 72.5 px source row. The primary action’s measured fill is #6b636e in light and #57446d in dark. The dedicated companion page 4:19 contained zero direct children. Responsive behavior uses the documented guidance and archive sizes.

[Light comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/dispatch-conflicts/comparison-light.webp) · [Dark comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/dispatch-conflicts/comparison-dark.webp)

Version 19 of the owner-private integration contains the unapproved product patch and replayable tests. The regular app used signed test sessions and disposable PostgreSQL. The private example uses synthetic responses captured from that app and retains the decision in browser session storage. Its six served renders used the published JavaScript and CSS. The branch contains review evidence.

## Remaining gaps

The source conflict board also depicts a driver shift ending early, maintenance and a resolved history row. Those states, the full map and selected-trip overlay, and reliable ETA remain open. The presentation’s Clear selection footer has no recorded action. The regular app supports clearing a selected crew. Source and application coverage of this larger board remains partial. Support queue data states and handover, report delivery, privileged access and the wider 665-pair review continue.
