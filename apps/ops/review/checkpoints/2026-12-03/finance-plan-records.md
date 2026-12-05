# Finance plan records and cancellation evidence

Reviewed on 3 December 2026 in the regular Ops application and the Finance source and presentation frames.

| Scenario        | Interaction checked                                                                                           | Result                                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPS-FIN-PLAN-01 | Accounts → account → Full plan record → linked purchase → reload → Close                                      | The purchase belongs to the selected rider, membership and billing period. A changed rider, different period or subsequently ended plan withholds that payment. Closing returns to the selected account record. |
| OPS-FIN-PLAN-02 | Cancelled plans → recorded endings this month → rider or plan search → Full record → Done → Back to accounts  | A recorded ending shows its membership ID and effective date. An ending without a trustworthy reason or payment link shows that information as unavailable.                                                     |
| OPS-FIN-PLAN-03 | Change a membership to ended while its current billing period remains open → refresh account and rider counts | Finance had reported two active plans after one ended. The corrected count is one. The same definition is used by the rider and operational summary queries.                                                    |

## What the numbers mean

A paid-plan cancellation requires an event that identifies the membership and classifies its effective end as a cancellation. The membership model records an effective end but does not establish the cause. Checkout activates membership. Closing a billing period, a purchase reversal, pause, failed purchase and withdrawn standby offer do not establish a paid-plan cancellation. Finance therefore leaves the cancellation count unavailable. The underlying directory reports recorded membership endings in the calendar month in Africa/Accra. Its search covers rider and membership reference. Each result is identified by its actual effective end. The source acknowledges the requested reporting month even when it returns zero records. An older or unavailable source produces an unavailable state with Retry. A filter with no matches has a separate clear-search action.

The isolated test moved one of two active memberships to ended, while its billing period remained open. The directory returned zero endings before the change and one after it. Total cancellations stayed unavailable in both cases. A current or paused plan may link to the purchase of its own billing period. An unclassified ended plan cannot establish that link. The plan drawer and payment detail retain the account on refresh and verify that the purchase, rider and period still agree.

## Figma source and presentation

The original Full record control already populated the shared dialog from the selected row. Its independent default was an unrelated failed payment. The Cancelled Plans screens now open dedicated dialogs with their own record binding on both the source page and the presentation page. Payment screens still use their payment dialog.

| Location            | Light frame → dialog     | Dark frame → dialog      |
| ------------------- | ------------------------ | ------------------------ |
| Finance source      | 3490:4520 → 4073:4353    | 3490:3853 → 4073:4345    |
| Prototype & Handoff | 3511:14458 → 4079:258269 | 3511:14151 → 4079:258262 |

The saved actions were read back for all three records on all four frames, including both hit targets for each selection (24). Each record supplied its own rider, plan, effective date and reason. The dialog closes with Done or the scrim. Back to accounts returns to the matching theme. Both appearances were rendered from the source and handoff file. The 1440 × 1024 reference uses a 720 × 740 dialog at (360, 142) with a 664 × 568 vertical scroll area. The app uses a 680 × 495 dialog for the information it can verify and a 358 × 495 dialog at 390 px. Exact visual parity and a populated, classified cancellation cohort remain open.

[Source, light](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3490-4520) · [Source, dark](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3490-3853) · [Light presentation](https://www.figma.com/proto/3QUXXUAFlm9fQl5gPnzZBC/Trotxi-Ops?page-id=4%3A20&node-id=3511-14458) · [Dark presentation](https://www.figma.com/proto/3QUXXUAFlm9fQl5gPnzZBC/Trotxi-Ops?page-id=4%3A20&node-id=3511-14151)

## Test and preview evidence

The regular app tests started at Payments, used a signed test staff session with the real API and an independent PostgreSQL/PostGIS fixture per size and appearance. Each exercised search, selection, missing or changed identity, no membership, link ownership, reload, missing capability, request failure and recovery. The measured widths were 1440, 834 and 390 px in both appearances. The document overflowed horizontally by 0 px in each. The dedicated companion page had zero direct children when checked. The smaller renders use the existing companion guidance. These checks cover the interactions above.

The Ops suite passed 190 tests, API passed 137 and the contract suite passed 27. All 20 rider and operation database checks and the targeted renewal period identity check passed. The standalone private preview uses isolated snapshots, the regular Finance components and selectable example data. The served JavaScript and CSS matched the locally tested bytes. Six interactions used the served files and two additional phone renders ran fully offline.

The owner-private preview is version 16, source `a482b3001cf39b3e1d3755538ce7e44b149ecf96`. Its archive SHA-256 is `3d13573663fc3bdc5f63ef8ee82234876df898c5b8b237ef29070532071dd6fa`. The cumulative private candidate patch SHA-256 is `1bbf1655df36ee360eb21a47f45bb1cc8dfa1d6d7798e5ea29ba470ea4a01adc`.

[Private Finance preview](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/finance/index.html) · [Regular-app measurements and published asset checks](finance-plan-measurements.json)
