# Saving and reopening a route draft

An operator can save a partly drawn route, close the editor and resume from the selected direction’s **Versions** view. **Save draft** opens the Figma receipt after the service acknowledges the save. **Continue editing** returns to the same editor. The route name comes from the selected record. [Light frame](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3651-257370) · [Dark frame](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3651-257277) · [Prototype interaction](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3664-258155)

## Desktop and touch

At 1440 × 1024 on 2 December 2026, the receipt in light and dark appearances matched the source frame bounds. The operator’s incomplete route contained one stop and a pending second selection. Closing the receipt kept both values. After a full page reload, **Resume draft** restored the return direction, that stop, the pending selection and the map view. [Figma and app captures](evidence/editable-route-draft.webp) · [Rendered browser workflow](tests/route-checkpoint.mjs)

| Measured bounds in CSS pixels |   x |     y | Width | Height |
| ----------------------------- | --: | ----: | ----: | -----: |
| Draft saved dialog            | 380 | 243.5 |   680 |    537 |
| Continue editing              | 408 | 710.5 |   624 |     42 |

The same interaction ran at 320 × 568, 390 × 844, 844 × 390, 768 × 1024, 834 × 1194 and 1194 × 834 in each appearance. The receipt stayed within the viewport and the action was at least 44 CSS pixels high. The camera test compares the visible streets before saving and after reopening as well as the stored latitude, longitude, zoom, bearing and pitch. Across 14 captures, zero of the 996,270 compared interior pixels exceeded a difference of 12 in any colour channel. Chromium rounded the desktop canvas capture one pixel wider after reopening. Aligning that pixel gave an exact match in the measured interior. The twelve touch captures needed no offset. [Touch layout guidance](companion-layout.md)

## Saved state and interrupted saves

A working draft belongs to one operator and one route direction. It holds the ordered stop occurrences, each leg’s waypoints and review state, the active leg, the pending stop, unfinished coordinate input and the map camera. A direction with no saved work can report revision zero. An unavailable response offers a retry. An absent camera is stored as null.

The browser fixture interrupted the first reply after recording the save. Retrying sent the identical payload with the same request key and recovered revision one. Reloading the page read that same record. The opposite direction had no saved work. [Isolated browser fixture](tests/route-states.mjs)

CAT-18 exercised the HTTP service against disposable PostgreSQL and PostGIS. Concurrent duplicate saves produced one checkpoint. Another operator could not read it. A stale revision was rejected, an invalid version left the working edit intact, and saving a valid version consumed the matching edit in the same transaction. A stale tab could not recreate it. The published route and existing trips are unaffected by checkpoint saves. [Database and API test](../../../services/api-next/tests/catalog.pg.test.ts)
