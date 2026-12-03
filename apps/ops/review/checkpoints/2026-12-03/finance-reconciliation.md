# Finance review queue and payment navigation

Checked on 3 December 2026 through the regular Ops Payments screen, a signed staff fixture, the replacement API and isolated PostgreSQL. The regular app and the private example also exercise the Finance plan records from the [previous checkpoint](finance-plan-records.md).

| Scenario | Figma frames, light / dark | Verified behavior |
| --- | --- | --- |
| OPS-FIN-RECON-01 | Reconciliation Work Queue 3462:4168 / 3462:3500 | Enter from Payments, move forward and back across real cursor pages, reopen the last page after reload, recover from a failed read and open the purchase belonging to that review. |
| OPS-FIN-RECON-02 | Reconciliation Work Queue 3462:4168 / 3462:3500 | Inspect the selected review and record a manual decision. A missing receipt followed by a retry produced one stored decision. Returning to a now-empty last page does not report the whole queue empty. |
| OPS-FIN-NAV-01 | Transaction Ledger 3462:1496 / 3462:807 | The Active plans, Payments collected and Payment issues controls reach the corresponding Accounts, Payments and Failed payments views. The ledger and reconciliation view survive reload. The ledger and manual review actions fit at the measured widths. |

The original regular app requested a single page of 200 open reviews. Older records could still contribute to Payment issues without being reachable in the queue. The private candidate now requests 50 per page, follows the server cursor and preserves the current page while a linked purchase is open. A fresh session on a later page can return directly to the first page. Review amounts are amounts under investigation. A resolved review records a staff decision. Evidence of a provider match requires separate provider facts.

## What was measured

Each of the six runs started with zero open reviews, then created 201 in its isolated fixture. The five page sizes were 50, 50, 50, 50 and 1. The final review belonged to a different purchase. A failed read displayed an unavailable state and recovered through Retry. The source accepted the first decision before the test withheld its receipt. Two submissions used the same key and the database contained exactly one decision for that review. After closing it, the final page was empty and the first page still contained open records.

Both appearances ran at 1440 × 1024, 834 × 1194 and 390 × 844. The document, review list and transaction ledger each measured 0 px of horizontal overflow at those widths. At 390 px the earlier table clipped the amount and action behind horizontal scrolling. Narrow panels now display labelled records with the value and the action visible together. The same work reran OPS-FIN-PLAN-01/02/03 in all six regular-app configurations. Ops and API type checks passed.

The original Figma composition places filtered record rows beside the provider comparison. The regular app currently exposes a manual review queue with a link to the selected purchase. The Figma Open, Matched and Flagged filters, the comparison of recorded and provider amounts, the difference-review decision, employer batches and the complete transaction ledger filters remain open. The paid-plan cancellation provenance gap is recorded separately. These measurements do not certify either full desktop pair.

[Reconciliation source, light](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3462-4168) · [Reconciliation source, dark](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3462-3500) · [Regular app and Figma side by side](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/finance/reconciliation-comparison.webp) · [Phone view](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/finance/reconciliation-phone-dark.png)

## Private preview

Owner-private Finance version 17 uses source `6fd06c84e8028f4ac9822f61deecf6bf19d6f773` and archive SHA-256 `94712ef7fbd7ee6136d655dd3c0796f177dc814bc74cb543795a94452ced9f34`. The cumulative private product patch SHA-256 is `4771fbfd9c19345887eab0bbe9671542798c4487c0cc759c4d93d0e7594638da`. The regular app and private example both rendered light and dark at all three widths. The published JavaScript and CSS matched the tested assets. All six served runs and the two offline phone runs navigated all five pages, reopened the linked payment and recorded an isolated decision. The preview keeps example decisions within the browser session. The real application uses the API and its transaction log. The two affected Ops test files passed all 10 tests following the responsive change.

[Open reconciliation](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/finance/index.html#/payments?finance=reconciliation) · [Measurements and published asset digests](reconciliation-measurements.json)
