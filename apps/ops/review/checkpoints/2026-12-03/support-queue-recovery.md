# Support queue recovery

A confirmed empty queue and an unmatched rider search used to show the same message. Both desktop themes had zero Clear search actions. The regular Support screen now distinguishes those cases and gives a delayed or failed read its own state. An operator can return to the queue, clear a search, create a case or retry a failed source.

[Interactive Support queue](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-queue/index.html) · [Measurements and prototype destinations](support-queue-recovery.json) · [Desktop light comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-queue/comparison-light.webp) · [Desktop dark comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-queue/comparison-dark.webp)

| Scenario | Source light / dark | Outcome through the normal app |
| --- | --- | --- |
| OPS-SUPPORT-QUEUE-01 | 2777:11752 / 2777:11044 | A held case read opens Loading support cases. Open cases shows a dash until both sources return. |
| OPS-SUPPORT-QUEUE-02 | 2777:10339 / 2777:9631 | With two successful empty reads, Open cases is 0. New case opens the real intake. Submitting it stores exactly one case in the isolated database and opens its record. Reload retains it. |
| OPS-SUPPORT-QUEUE-03 | 2777:8926 / 2777:8218 | An unmatched search reports 0 matches with 1 open case. Clear search and Back to queue restore the record. Reset filters restores it after selecting Closed. Clicking the magnifier focuses the input. The resting surfaces join with a measured 1 px edge in both appearances. |
| OPS-SUPPORT-QUEUE-04 | 2777:13165 / 2777:12457 | A failed case read shows a dash and a working Retry. Retry passes through loading before the case returns. If incident reporting alone fails, the known case remains visible, the combined Open cases total is unavailable and the independently measured Escalated count is 0. Only the failing source is retried. |

## Data and actions

Open cases combines unclosed support cases with unresolved driver incidents. Both source reads must finish for an exact combined total. Staff search and filters change the list of matches independently of this total. Escalated uses the verified pending-supervisor records. An unrelated incident outage cannot invalidate a successful escalation read. Neither the first-response SLA nor Awaiting reply has verified coverage in this change.

The light and dark source Clear search controls return to 822:567 and 766:540. Source Retry opens the matching loading frame. The equivalent presentation controls return to 3512:425446 and 3512:424733 or the loading frames 3512:499316 and 3512:499005. The empty state’s New case opens the intake overlay. The normal app uses the current operator’s records when returning from a state. The interactive example uses synthetic response shapes captured from that app and stores example case creation only in the browser session.

## Measurements and coverage

Regular Chromium at 1440 × 1024, 834 × 1194 and 390 × 844 exercised all four states in both appearances against disposable PostgreSQL. The interactions passed in six additional served example sessions and in two offline phone sessions. All measured panels and pages had 0 px horizontal overflow. At 1440 px, the recovery panel and source frame panel both measure 904 × 764 px. The heading is 24 px. The primary action is 240 × 42 px with source fills #6b636e in light and #6c4387 in dark. Tablet and phone actions measure 44 px high. The magnifier and input meet at a measured 0 px gap on focus. Source desktop screenshots and normal app captures are in the private review source. The companion workflow page contained zero frames on 3 December. Companion checks use its responsive guidance and the archived sizes.

The case escalation, supervisor acknowledgement and four-event history regression passed in all six device and appearance combinations. Twelve additional Home and Settings search interactions retained typed input and the joined 1 px focus edge. Both Ops TypeScript configurations, the production build and 190 component checks passed. Eight private entry points served their expected payloads in version 20.

## Outstanding

Open work includes route filtering and sorting in Support, the first-response and awaiting-reply measures, callbacks, and transferring responsibility only when the receiving owner accepts the handoff. Both Change owner and Request handoff open the same assignment form on source frames 1304:20139 and 1304:110. Their intake overlays are 2761:2080 and 2761:2048. The light Review assignment action opens 2761:2142. The queue-state checks do not establish full visual or workflow parity for the entire Support workspace. Other Dispatch, finance, reports, privileged-access and companion interactions remain in the review inventory.
