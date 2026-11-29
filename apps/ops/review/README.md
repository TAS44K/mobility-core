# Trotxi Ops branch preview

Open [Platform Settings](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/platform), [Live operations](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/) or [Dispatch](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/trips). The build identifier at the top links to the source commit. Refresh after the “Ops interface preview” workflow succeeds on `preview/ops-ui`.

The preview renders the same workspaces as the authenticated console. Its separate entry point can read the public app and map configuration. Operator identity, trip records, rider manifests, messages and operational actions require an authenticated deployment. The regular Ops entry point retains the existing Google and passkey flow.

## Review progress

The Trip Console, Routes, Fleet, Drivers, Riders, Payments, Support, Reports, People, Profile, Audit and sign-in screens are available alongside Home, Dispatch and Platform Settings. Authenticated features use the branch API. The review shows its connection state whenever records are unavailable.

The local street fallback uses the project’s licensed Greater Accra map archive. Zoom, pan and live overlays share geographic coordinates. The fallback contains geographic features only.

The Reports arrival metric measures completed trips with a schedule running time and a reported arrival at the last stop occurrence. At departure the database freezes the scheduled terminal time. Early arrivals and arrivals through five minutes after that target count as on time. A correction alone, trip completion alone or a missing target contributes no observation. The CSV includes the numerator, denominator and tolerance. Home separately measures departure punctuality against the scheduled minute.

Dispatch awards one point for each of six recorded assignment checks. It verifies driver credentials and a licence on file, a confirmed availability window covering the service, approved leave, driver schedule overlap, allocated-seat capacity and vehicle schedule overlap. Each check is met, failed or unknown. A suggested driver goes forward for operator review only with all six checks met. The score measures verified checks. The existing assignment command validates the operator’s final selection and trip version.

## Desktop design coverage

[The Figma comparison index](desktop-states.json) records 665 desktop scenario pairs across 15 workspaces. Each pair identifies one dark frame and one light frame. The index includes 65 distinct prototype handoffs and counts duplicate handoff copies once. It is an inventory of design targets. Browser comparisons and workflow checks establish implementation status separately.

Every branch build measures the header and nine major panels at the 1440 × 1024 source size, with a two-pixel tolerance. Chromium also opens 15 workspace destinations in both themes at 1366 × 768, 1440 × 900, 1920 × 1080 and 2560 × 1440. Each destination must render its heading and fit the viewport horizontally.

| Desktop comparison | Light frame | Dark frame | Measured regions |
| --- | --- | --- | --- |
| Trip Console | 1270:1829 | 1268:851 | Overview, rider manifest, current assignment |
| Drivers | 818:558 | 750:504 | Roster, coverage map, inspector |
| People | 3241:960 | 3241:4 | Inbox, conversation |
| Reports | 824:570 | 769:552 | Report library |

The branch preview opens the same React components as the operational app. The header shows its build and connection status. Use the account menu or Ctrl+K to find workspaces. The sign-in layout is also available at [the review sign-in screen](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/#/access).

Internal conversations require an authenticated deployment with the branch API and its database migrations. The preview never opens an account or sends a message. Occupancy uses recorded boardings and capacity captured at departure for completed trips in the selected service dates. The report displays the number of measured trips. Legacy departures without recorded capacity remain unmeasured.
