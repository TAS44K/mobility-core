# Support case-owner handoff

Two staff accounts used the regular Support workspace to request, decline and accept ownership of one case. The case retains its original owner while a request is pending or declined. Accepting assigns the recipient and records the decision in the same transaction.

[Private interactive handoff](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-handoff/index.html) · [Measurements, prototype destinations and regression evidence](support-owner-handoff.json)

| Scenario               | Source light / dark     | Interaction                                                                                                                                                                                                |
| ---------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPS-SUPPORT-HANDOFF-01 | 1304:20139 / 1304:110   | In Ownership, Change owner and Request handoff open the same assignment form for the selected case.                                                                                                        |
| OPS-SUPPORT-HANDOFF-01 | 2761:2080 / 2761:2048   | Select another active colleague and enter a reason. Cancel returns to the selected case.                                                                                                                   |
| OPS-SUPPORT-HANDOFF-01 | 2761:2142 / 2761:2112   | Review the current owner, proposed owner and reason. Request acceptance creates one pending handoff.                                                                                                       |
| OPS-SUPPORT-HANDOFF-01 | 2761:2201 / 2761:2172   | The pending receipt names the two staff members. Responsibility stays with the original owner until acceptance.                                                                                            |
| OPS-SUPPORT-HANDOFF-01 | 2761:2259 / 2761:2230   | The addressed recipient accepts. The same case keeps its new owner and history on reload.                                                                                                                  |
| OPS-SUPPORT-HANDOFF-02 | 2761:2317 / 2761:2288   | Declining requires a reason, preserves the owner and records the decision. The original owner can make a new request.                                                                                      |
| OPS-SUPPORT-HANDOFF-03 | 2761:66919 / 2761:66890 | An unconfirmed request keeps the selected recipient and reason. A repeated receipt has one recorded effect. A stale case requires a fresh read.                                                            |
| OPS-SUPPORT-HANDOFF-04 | 1304:20139 / 1304:110   | PostgreSQL regression for staff deactivation and reclaim. Accept and decline cannot transfer the case after the current owner is deactivated. Reclaim retires the pending request and retains the history. |

## Responsibility and history

The prototype branches to an outcome when the viewer checks status. The regular app reads the receiving colleague’s recorded decision. A staff member can inspect the outcome. Only the addressed recipient may decide, and only the responsible owner can choose another recipient. The request uses internal case history and requires no external notification. The isolated tests also checked competing decisions, a lost receipt and erasure of free-text notes with the associated rider record.

## Design references

Both editable ownership boards open the handoff intake, as do the presentation copies at 3512:427845 / 3512:427272. Across both source appearances, the intake measures 680 × 546 px, the review 680 × 495 px and each receipt or failure state 680 × 461 px. The desktop footer’s secondary and primary actions measure 208 × 42 and 404 × 42 px. The current companion page has zero child frames. Companion comparisons use the archived screen sizes and the responsive guidance.

## Measured results

The regular app and published private example passed at 1440 × 1024, 834 × 1194 and 390 × 844 in both themes. The phone dialog measured 358 px wide, with 44 px footer actions. All six regular journeys had 0 px horizontal overflow. A stale decision returned HTTP 412. Reload preserved the selected case and its six history events even after creation of a newer case. Twelve previous queue and escalation interactions, 190 component tests, 28 contract checks and the isolated database regressions passed. The private example also passed twice offline on a phone. [Private example](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-handoff/index.html) · [Light comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-handoff/comparison-light.webp) · [Dark comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-handoff/comparison-dark.webp)

## Open work

The Support source includes participant calls, call outcomes, call history and redial from a case. The regular app still needs this chain. The Figma timeout simulates ringing and a call outcome. A real outcome requires evidence of what happened on that call. A scheduled callback has no identified source control. Queue filtering by route, sorting, first-response and awaiting-reply measures, and broader workspace parity remain in the review.
