# Finance provider comparison and ledger filters

Reviewed 3 December 2026. The regular Ops app reads a charge or refund from the selected purchase and compares independently recorded amounts. The owner-private preview uses isolated example accounts. [Open the comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/finance/index.html#/payments?finance=provider-comparison)

| Scenario           | Interaction and evidence                                                                                                                                                                                                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPS-FIN-COMPARE-01 | Open a charge. A recorded GHS 264.00 and provider GHS 264.00 produced GHS 0.00. A second signed receipt for GHS 244.00 against GHS 264.00 produced a GHS 20.00 shortfall. A missing receipt displayed Unavailable in the provider amount, reference and difference.                                                  |
| OPS-FIN-COMPARE-02 | Confirm an exact match or flag a discrepancy. The decision appears under Matched or Flagged and survives reload. A lost receipt and retry produced one decision. Competing writes produced one decision and one stale response. Insufficient finance authority, stale evidence and unsupported matches were refused. |
| OPS-FIN-COMPARE-03 | Open a refund. The recorded GHS 15.00 request became comparable after its own processed provider refund arrived. A separate GHS 15.00 refund with another reference kept its recorded app amount and difference unavailable. A later contradictory charge receipt reopened a previously matched charge.              |
| OPS-FIN-COMPARE-04 | Open the full record, reload and return. The receipt shows the selected comparison alongside its own purchase. A substituted purchase fails the ownership check. An empty Matched filter, a different rider with no matching rows, and a failed data read have separate evidence.                                    |
| OPS-FIN-LEDGER-02  | Open Payments and choose Settled, Pending or Refunded. Each filter returned one different purchase in this fixture. A requested refund stays in Settled until the independent processed refund arrives.                                                                                                              |

## Operational definitions

Difference is the app amount minus the provider amount in pesewas. A charge pairs the recorded attempt with its identified provider collection or authenticated discrepant charge receipt in the same environment. Conflicting receipts prevent a match. A processed refund pairs with the original refund request by provider refund identity, collection, attempt, purchase and rider. Matching amounts alone cannot identify a refund.

Settled means the platform recorded a provider-confirmed collection. Refunded includes partial processed refunds and takes priority for that purchase. Pending requires an actual pending attempt on an unresolved purchase with no recorded charge discrepancy. The ordinary ledger still exposes the attempt's collection state. Settlement into a bank account and employer batch reconciliation require their own evidence.

Match and flag decisions classify a specific evidence snapshot. Database checks verified that the decisions preserved collection and refund counts, billing periods, reversals, ride balances and credit balances. An older charge whose independent receipt is missing stays unavailable.

## Design and device verification

The source reconciliation pair is 3462:4168 / 3462:3500. The Full record, decision and feedback frames are 3468:265342 / 3468:265333, 3468:265366 / 3468:265361 and 3468:265376 / 3468:265371. The ledger pair is 3462:1496 / 3462:807. The active filter and review button use the sampled source fills `#6b636e` in light and `#8d5ab8` in dark. The source payment and provider references remain visible in the regular app. Manual reviews and card renewals remain available as separate tools.

| Viewport    | Review dialog width | Comparison columns          | Horizontal overflow      |
| ----------- | ------------------- | --------------------------- | ------------------------ |
| 1440 × 1024 | 680 px              | 445.2 and 404.8 px          | 0 px in both appearances |
| 834 × 1194  | 680 px              | Two stacked 762 px sections | 0 px in both appearances |
| 390 × 844   | 358 px              | Two stacked 330 px sections | 0 px in both appearances |

The phone amount and KPI artwork occupy separate rows with a measured 4 px gap. Show all accounts clears the rider and search together. The visual comparison uses the desktop source with isolated records. Phone and tablet checks use companion guidance. The dedicated companion page 4:19 still has zero direct children.

[Measurements and published asset digests](provider-comparison-measurements.json) · [Light comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/finance/provider-comparison-light.webp) · [Dark comparison](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/finance/provider-comparison-dark.webp)

The owner-private integration is version 18, source `e5964380322afbbdfe317d6e05090f2d371e9f7c`. All six published Finance runs exercised the real served JavaScript and CSS. The self-contained Finance preview also passed offline in both phone appearances. The regular application was exercised separately against disposable PostgreSQL. The private example applies decisions in the browser session.

## Remaining work

A paid-plan cancellation still needs a trustworthy cause, effective date and membership identity. Existing unexplained membership endings remain visible separately. Employer remittance batches and bank payout dates, the full desktop inventory and remaining companion interactions are open. The earlier Finance notes cover the cancellation record and the manual queue.
