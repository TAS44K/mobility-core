# Route map layers

The **Map layers** button opens the same controls from the route directory, the stop library’s map and the route draft editor. Stop markers, vehicle markers and place labels switch independently. **Show all layers** restores all three and keeps the dialog open. **Done**, the close control and Escape return focus to the map’s layer button. The choices apply to the current map. [Light Figma frame](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3654-61) · [Dark Figma frame](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3654-8)

## Desktop comparison

On 2 December 2026, both Figma source frames and the regular Ops app produced the following bounds at 1440 × 1024. Each value is in CSS pixels. The app used Poppins, the production map renderer, the Greater Accra reference tiles and isolated browser fixtures. The test exercised the regular authenticated entry point and intercepted every operational API request. [Figma and app captures](evidence/route-map-layers.webp) · [Browser checks](tests/route-map-layers.mjs)

| Region                  |   x |     y | Width | Height |
| ----------------------- | --: | ----: | ----: | -----: |
| Dialog                  | 380 | 243.5 |   680 |    537 |
| Stop markers            | 408 | 353.5 |   610 |     75 |
| Vehicle markers         | 408 | 442.5 |   610 |     75 |
| Place labels            | 408 | 531.5 |   610 |     75 |
| Stop marker state badge | 942 |   376 |    60 |     36 |
| Footer actions          | 408 | 710.5 |   624 |     42 |

With three catalog stops and two active trips reporting positions, hiding stops removed their coloured pixels from the map and left the vehicles visible. Hiding vehicles then removed the remaining markers. Enabling the stops brought back just those three stops. Turning place names off changed 4,265 pixels in the light map and 5,093 in the dark map in the measured interior. After restoring place names, the pixel difference from each original view was zero. The tests allow for differences between Chromium renderers. All visibility changes made zero operational writes. [Isolated route fixture](tests/route-states.mjs)

## Data and touch behaviour

The route directory shows active catalog stops and current positions on the selected route’s active trips. The draft map shows that draft’s stop occurrences and active positions for its direction. Geographic place names use the map style’s original visibility when restored. Road and river labels retain their own settings. The screen-reader summary distinguishes an unavailable feed, a confirmed count of zero and a layer hidden by the operator. The disconnected preview can change map appearance without a fleet or stop feed.

The same controls passed tap, dismissal, reopen and restore checks in both appearances at 320 × 568, 390 × 844, 844 × 390, 768 × 1024, 834 × 1194 and 1194 × 834. On a 320 px phone the dialog measured 288 px wide, with a 44 × 44 px close target. In short landscape windows, the layer list scrolls inside the dialog and the footer stays reachable. [Figma responsive guidance](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=2700-53100)
