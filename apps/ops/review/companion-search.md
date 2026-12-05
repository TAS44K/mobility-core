# Workspace search and queue cards on touch screens

On 2 December 2026, the Messages search input in the branch preview measured 2 × 16.5 CSS px on a 320 × 568 phone and 16.5 × 16.5 CSS px on a 390 × 844 phone. Both pages passed a horizontal-overflow check. A separate measurement of the actual input exposed the problem. [Before and after](evidence/companion-search-queues.webp)

| Viewport   | Messages input before | Messages input after |
| ---------- | --------------------- | -------------------- |
| 320 × 568  | 2 × 16.5 px           | 105 × 42 px          |
| 390 × 844  | 16.5 × 16.5 px        | 175 × 42 px          |
| 834 × 1194 | 223.5 × 16.5 px       | 194.5 × 42 px        |

The table records the 2 December layout in both appearances with the review badge visible. On 5 December the phone header moved to one row. Tapping the search icon opens and focuses a centered field below the header controls, capped at 240 px. The title and controls stay in place. Closing search keeps the current filter and returns focus to the icon. The menu opens the workspace directory. The input’s accessible name describes its search scope.

At 320 × 568, the Support tab row extended the page to 585 px and Payments extended it to 400 px. Both pages now measure 320 px wide. Each queue fits its 260 px card navigation in two rows. Tapping each tab selects it and returning to the original tab restores its selected state. [Browser assertions](tests/companion-search.mjs)

## What was exercised

- Chromium opened each of 15 workspaces at 320 × 568, 390 × 844, 844 × 390, 768 × 1024, 834 × 1194 and 1194 × 834, using touch input in both appearances. The 180 combinations check overall width, panel bounds, tab and heading text, header controls, and workspace search dimensions wherever search is available. The preview shows the disconnected state.
- The authenticated app separately exercised a two-driver browser fixture in all 12 appearance and viewport combinations. Typing a known name showed the matching driver and hid the other. An unmatched name opened the empty state. Clearing the search restored the roster. Opening the directory, searching for Payments and tapping the result opened the payments workspace with a clear query. The browser intercepted every operational API request and recorded zero operational writes.
- At 1440 × 1024 the driver empty state measured 904 × 764 px at (509, 228), with a 180 × 42 px Clear search button at (871, 649) in both appearances. The source frames are light `2367:11432` and dark `2367:10947`. Both include an operator-name search suggestion. The roster now searches the explicitly linked company. [Operator search checks](fleet-operator-search.md) [Desktop comparison](evidence/driver-desktop.webp) · [Light source](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=2367-11432) · [Dark source](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=2367-10947)

The current Figma companion page contains no screen-by-screen phone or tablet frames. These measurements apply its responsive guidance about reflow, text and touch controls. [Responsive guidance](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=2700-53100) · [Route dialog phone and tablet checks](companion-layout.md)
