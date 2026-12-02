# Route draft dialogs on phones and tablets

On 2 December 2026 the regular Ops app was exercised in Chromium touch viewports with an isolated route catalogue. The two scenarios were **New route / Confirm** (light `3663:257376`, dark `3663:257347`) and **New route / Sample setup** (light `3663:257434`, dark `3663:257405`). The desktop comparison includes exports from all four Figma frames. [Desktop evidence](route-draft-setup.md)

Figma’s responsive instructions call for the heading and close control to align, scrolling fields to clear the footer and actions to stay reachable in either orientation. The current Tablet & Phone Companion page has no workflow frames. Archived phone Routes & Stops and tablet Subscriptions and Audit frames establish the device sizes used below. The companion checks measure these layout and interaction requirements in the app. [Responsive guidance](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=2700-53100) · [Companion page](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=4-19) · [Archived phone](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=548-1340) · [Archived tablet](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=537-981)

| CSS viewport                          | Chromium touch checks in light and dark                                                                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 390 × 844 and 320 × 568               | The confirmation heading previously overlapped its subtitle by 26 px at 390 × 844. It now clears it by 6 px at both widths. At 390 × 844 the setup heading clears its subtitle by 14 px. |
| 844 × 390                             | Both dialogs fit in the viewport at a height of 358 px. The operator can scroll to the final instruction with both actions visible.                                                      |
| 768 × 1024, 834 × 1194 and 1194 × 834 | Both dialogs measure 680 × 537 px. The heading and subtitle have 12 px of separation in portrait and landscape.                                                                          |

All 24 dialog layouts fit without horizontal scrolling. The close button measured 44 × 44 px with its centre within 1 px of the heading’s centre. All footer buttons measured at least 44 px high. At 1440 × 1024 the original desktop position and dimensions passed in both appearances. [Screenshots](evidence/route-draft-responsive.webp) · [Geometry and touch assertions](tests/route-form-layout.mjs)

In all twelve theme and viewport combinations the operator tapped **New route**, opened an empty draft, entered a long route name, opened source setup and dismissed it. The typed name survived. Reopening setup and selecting the scheduled fixture showed **Weekdays · 06:00–06:45**. Applying the source copied its name. Cancelling kept the original route selected and issued zero creation requests. The separate interrupted-save test applied a single request key twice. CAT-17 repeated that case against disposable PostgreSQL and verified one route and one audit entry. [Browser workflow](tests/route-states.mjs) · [Database test](../../../services/api-next/tests/catalog.pg.test.ts)

The [workspace search and queue checks](companion-search.md) record additional phone and tablet results across all 15 workspaces.

The [editable route draft checks](editable-route-draft.md) cover saving and resuming an unfinished edit at all six touch sizes.

The [save-version review and receipt](route-version-return.md) also exercise both return actions on phones and tablets.

## Open route scenarios

| Scenario                                                      | Figma behavior and remaining work                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Operator contact unavailable · light `3656:34`, dark `3656:2` | The design includes the operator, fleet desk, contact details, **Back to route** and **Open operator profile**. The route data currently has no fleet-operator relationship for resolving this contact. The application needs the relationship and both contact data states. In each Figma appearance, Back closes the dialog. Open operator profile navigates to the matching fleet operator profile (light `3512:156674`, dark `3512:156376`). [Figma frame](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3656-34) |
