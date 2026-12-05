# Dispatch schedule conflicts and manual reassignment

A dispatcher opening Schedule conflicts saw an empty queue for two trips that shared a driver for 25 minutes. The editable Figma screens also had a disconnected Reassign button in each appearance.

## Measured app defect

**OPS-DISPATCH-CONFLICT-01** remains open. Two synthetic trips each had 60 minutes of recorded running time. The second departed 35 minutes after the first. Both IDs were present in the successful trip response. The normal Dispatch tile displayed 0 and the expanded queue contained no affected departures. The isolated PostgreSQL 16.4 query measured 25 minutes of shared-driver overlap. Chromium reproduced the result at 1440 × 1024 in light and dark. The HTML and application state came from the regular app.

The expected count is two distinct affected departures. Sharing a second resource between the same two trips still yields two departures. The end of one service may equal the start of the next. A missing duration can leave the outcome unknown. Cross-page coverage, adjacent services, unresolved readings, smaller screens, reassignment and post-save resolution remain to be exercised together.

## Repaired design navigation

**OPS-DISPATCH-CONFLICT-FIGMA** covers the source interaction only. Inspection found zero reactions on each editable Reassign control. Both presentation controls already had a working click to a matching manual reassignment frame. The editable controls now use the same navigation, scroll reset and 150 ms dissolve. A separate read reopened all four and verified their targets.

| Appearance | Editable conflict → manual reassignment | Presentation conflict → manual reassignment |
| ---------- | --------------------------------------- | ------------------------------------------- |
| Light      | 1874:24261 → 1893:1298                  | 3512:24445 → 3512:25710                     |
| Dark       | 1874:23633 → 1893:670                   | 3512:23813 → 3512:25077                     |

[Light source](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=1874-24261) · [Dark source](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=1874-23633) · [Measured app results and exact prototype controls](dispatch-interval-measurements.json)
