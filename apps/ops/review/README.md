# Trotxi Ops branch preview

Open [Platform Settings](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/platform), [Live operations](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/) or [Dispatch](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/trips). The build identifier at the top links to the source commit. Refresh after the “Ops interface preview” workflow succeeds on `preview/ops-ui`.

The preview renders the same workspaces as the authenticated console. Its separate entry point can read the public app and map configuration. Operator identity, trip records, rider manifests, messages and operational actions require an authenticated deployment. The regular Ops entry point retains the existing Google and passkey flow.

## Review progress

The Trip Console, Routes, Fleet, Drivers, Riders, Payments, Support, Reports, People, Profile, Audit and sign-in screens are available alongside Home, Dispatch and Platform Settings. Authenticated features use the branch API. The review shows its connection state whenever records are unavailable.

The local street fallback uses the project’s licensed Greater Accra map archive. Zoom, pan and live overlays share geographic coordinates. The fallback contains geographic features only.

The Reports arrival metric measures completed trips with a schedule running time and a reported arrival at the last stop occurrence. At departure the database freezes the scheduled terminal time. Early arrivals and arrivals through five minutes after that target count as on time. A correction alone, trip completion alone or a missing target contributes no observation. The CSV includes the numerator, denominator and tolerance. Home separately measures departure punctuality against the scheduled minute.

Dispatch awards one point for each of six recorded assignment checks. It verifies driver credentials and a licence on file, a confirmed availability window covering the service, approved leave, driver schedule overlap, allocated-seat capacity and vehicle schedule overlap. Each check is met, failed or unknown. A suggested driver goes forward for operator review only with all six checks met. The score measures verified checks. The existing assignment command validates the operator’s final selection and trip version.

The standalone preview at `/#/standby-withdrawal` uses a sample offer to show the withdrawal dialog and its result. The live waitlist supports the existing offer and acceptance workflow.

## Desktop design coverage

[The Figma comparison index](desktop-states.json) records 665 desktop scenario pairs across 15 workspaces. Each pair identifies one dark frame and one light frame. The index includes 65 distinct prototype handoffs and counts duplicate handoff copies once. It is an inventory of design targets. Browser comparisons and workflow checks establish implementation status separately.

The [editable route draft comparison](editable-route-draft.md) covers interrupted saves, reloading and resuming a route direction in both appearances.

The [route map layer comparison](route-map-layers.md) covers three working map controls on desktop, phones and tablets.

The [route draft phone and tablet checks](companion-layout.md) cover touch interactions in both appearances and orientations.

At 1440 × 1024 each review build measures the regions below in Chromium against the referenced Figma frames in both themes. Measurements allow two CSS pixels for rounding. The check also opens 15 workspace destinations at 1366 × 768, 1440 × 900, 1920 × 1080 and 2560 × 1440 and checks for the expected heading and horizontal overflow. These checks cover landing layouts. Individual case states and permission-dependent actions have separate acceptance criteria.

| Desktop comparison | Light frame | Dark frame | Measured regions                                           |
| ------------------ | ----------- | ---------- | ---------------------------------------------------------- |
| Sign-in            | 1527:1239   | 1527:508   | Canvas and command header                                  |
| Home               | 599:608     | 593:480    | Roster, live map, trip inspector                           |
| Dispatch           | 1275:982    | 1275:94    | Planning map and assignment queue                          |
| Trip Console       | 1270:1829   | 1268:851   | Overview, rider manifest, current assignment               |
| Routes & stops     | 814:555     | 741:492    | Service routes, map, inspector                             |
| Fleet              | 2244:8394   | 2244:7879  | Fleet overview                                             |
| Drivers            | 818:558     | 750:504    | Roster, coverage map, inspector                            |
| Riders             | 820:561     | 759:516    | Rider directory, demand map, inspector                     |
| Waitlist           | 2537:38144  | 2536:1966  | Rider directory, service demand                            |
| Support            | 822:567     | 766:540    | Support queue, incident map, inspector                     |
| Reports            | 824:570     | 769:552    | Library and Network performance                            |
| Settings           | 825:573     | 770:564    | Categories, organisation configuration, platform attention |
| Profile            | 827:576     | 771:576    | Profile navigation, personal details, account controls     |
| People             | 3241:960    | 3241:4     | Inbox and conversation                                     |
| Audit              | 1258:2207   | 1258:1821  | People and audit activity                                  |
| Finance            | 1260:1246   | 1260:860   | Financial accounts and commute plans                       |

Route coverage counts each physical stop once across the non-cancelled trips on the selected Accra service date. A route counts as on time when all its completed trips that day have recorded terminal arrivals and all met the five-minute tolerance. The percentage uses fully measured routes as its denominator. The Delayed filter includes a route whenever an observed terminal arrival was late.

The branch preview opens the same React components as the operational app. The header shows its build and connection status. Use the account menu or Ctrl+K to find workspaces. The sign-in layout is also available at [the review sign-in screen](https://trotxi-ops-branch-preview.baccahmike.chatgpt.site/#/access).

Internal conversations require an authenticated deployment with the branch API and its database migrations. The preview never opens an account or sends a message. Occupancy uses recorded boardings and capacity captured at departure for completed trips in the selected service dates. The report displays the number of measured trips. Legacy departures without recorded capacity remain unmeasured.

### Workflows still awaiting end-to-end verification

| Workflow                 | Example light and dark frame IDs | Remaining check                                                                                                |
| ------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Withdraw a service offer | 2634:65458, 2634:63719           | Withdraw the selected offer, keep its application open and verify that only the current offer can be accepted. |
| Escalate a case          | 2761:66800, 2761:66770           | Record the escalation, reason and assignee and reopen its history with the required permissions.               |
| Schedule a report        | 2915:11705, 2915:10442           | Save a schedule, run it for the requested period and verify delivery and its audit entry.                      |
| Review privileged access | 3413:1619, 3413:788              | Verify the review decision, enforcement and audit record using isolated roles.                                 |

### Driver interaction evidence · 29 November 2026

The [render comparison](evidence/driver-desktop.webp) places the Figma export beside the regular Ops app at 1440 × 1024. The [Chromium test](tests/driver-states.mjs) runs against that app with browser-local responses. Coordinates below are CSS pixels measured from the top-left of the viewport. Both appearances produced the listed rectangles.

| Scenario                   | Light frame | Dark frame | Measured app bounds (x, y, width, height)                                                                                   | Interactions exercised                                                                                              |
| -------------------------- | ----------- | ---------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Expanded driver coverage   | 2367:10466  | 2367:9981  | Panel (114, 228, 1299, 764). Return button (1165, 928, 220, 42).                                                            | Open from roster, count two distinct active trips with positions, turn location layer off and on, return to roster. |
| Driver search — No results | 2367:11432  | 2367:10947 | Panel (509, 228, 904, 764). Heading (549, 529, 824, 36). Description (549, 585, 824, 44). Clear search (871, 649, 180, 42). | Enter an unmatched query in a populated roster, clear it and recover the original driver.                           |

Availability counts active driver records. An exact total requires a reported availability flag for every active driver. The test checks an unknown total with partial coverage and zero with complete coverage. Map values come from reported positions on active trips. Remaining map comparisons include the source frame’s route traces, status legend and marker-detail treatment.

### Route inspector interaction evidence · 29 November 2026

[App and Figma captures](evidence/route-inspector.webp) show the selected route inspector in the regular Ops build with local fixtures. The [browser checks](tests/route-states.mjs) exercise both appearances at 1440 × 1024.

| Directory scenario | Light frame | Dark frame | Interactions checked                                                                                                                  |
| ------------------ | ----------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Stops tab          | 2128:10851  | 2128:10222 | Open Stops, switch direction, retry an unavailable read, display a measured empty list, and open the chosen direction in route setup. |
| Schedule tab       | 2128:12020  | 2128:11391 | Open Schedule, read the effective timetable, switch to an unscheduled route, and open that route’s recurring departures.              |

In all four renders the inspector measured 904 × 268 at (509, 724). The three detail cards each measured 190 × 78 at y = 838 and x = 527, 731 and 935, matching the source frames. Shared route-status, partner assignment and fleet summaries remain outside these verified interactions.

Stops counts ordered occurrences on the selected published pattern, including repeat visits. The first and last occurrences supply the termini. An unavailable read displays a dash and offers a retry. A successful read with an empty list displays zero stops.

Schedule uses records effective on the current Accra date for the route’s published pattern versions. Service days combine scheduled weekdays. Operating window spans the earliest and latest scheduled departures. Headway is the median interval between distinct departure minutes within each pattern, weekday and service window, pooled across those groups. A single departure provides no interval. The fixture’s 06:00, 06:15 and 06:45 departures yielded 22.5 minutes. Expired schedules and superseded patterns were excluded.

### Route vehicles and alerts · 30 November 2026

[Side-by-side inspector captures](evidence/route-vehicles-alerts.webp) pair the source frames with the regular Ops app. [Chromium assertions](tests/route-states.mjs) exercise the following states in both appearances at 1440 × 1024.

| Directory scenario | Light frame | Dark frame | Evidence                                                                                                                                                                                                                                                                                                             |
| ------------------ | ----------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vehicles           | 2128:13189  | 2128:12560 | Two active vehicles with capacities 24 and 32 yielded 28 seats on average. An empty route showed zero active vehicles and no average. A disconnected board showed both measurements as unavailable. Edit route opened the selected record, submitted its edit token and refreshed the roster after an isolated save. |
| Alerts             | 2128:14358  | 2128:13729 | Recovered from a failed incident read, followed incident pagination, counted two unresolved incidents on one trip and excluded another route’s incident. The fixture reported a late terminal arrival and confirmed demand of 25 against 24 seats.                                                                   |

The inspector measured (509, 724, 904, 268) in CSS pixels. The cards measured 190 × 78 at x = 527, 731 and 935 and y = 838. The route-console link measured 125 × 30 at (1271, 938).

Active fleet counts distinct assigned vehicles on active trips. The mean requires a capacity for every counted vehicle. Route incidents count open or acknowledged reports linked by trip ID to the selected route’s service day. Any measured late arrival appears immediately. An on-time result requires observations for every completed trip. Capacity compares confirmed demand with assigned seats on each scheduled or active trip. A known overload takes precedence. A positive capacity assessment requires complete seat data.

The operating-partner value remains unavailable until a partner-to-fleet assignment is recorded. The partner selection and readiness workflow (light 2006:784, dark 2006:267) remains open. The incident, vehicle and edit fixtures are confined to the browser tests.

### Route stops drawer · 30 November 2026

[Drawer comparison](evidence/route-stops-drawer.webp) pairs the actual Figma drawer with the authenticated Ops component running on isolated browser fixtures. The source scenario is **Routes / Stops Drawer**, light `2005:737` and dark `2005:210`. The [interaction test](tests/route-states.mjs) starts on the route directory and opens **View stops**.

| Region at 1440 × 1024 | Figma (x, y, width, height) | Chromium, both appearances (CSS px, rounded) |
| --------------------- | --------------------------- | -------------------------------------------- |
| Drawer                | 880, 150, 500, 800          | 880, 150, 500, 800                           |
| Search                | 904, 250, 452, 44           | 904, 250, 452, 44                            |
| First stop            | 904, 362, 436, 80           | 904, 362, 436, 80                            |
| Edit stops            | 1066, 886, 290, 40          | 1066, 886, 290, 40                           |

The eight-occurrence test route includes five visits to the same physical stop. Search keeps their original positions (03–07). The test scrolls to the final stop, exercises an unmatched search, closes with Escape, checks focus returns to View stops, and reopens with the search cleared. Both close buttons are exercised. On the return direction, a failed read gives an unavailable count. A successful retry on an empty version gives zero. Edit stops opens the chosen route and direction in pattern setup.

The drawer reads stop names and order from the selected published version. Its window spans the earliest and latest effective recurring departures for that direction. Individual stop times remain unavailable because the published stop occurrence has no timetable field. Search matches recorded stop names, including landmark names recorded as stops. The catalog has no separate landmark alias field. The source’s operator/code chip is represented by the published direction until the catalog provides that assignment. This comparison covers the drawer and its interactions.

### Add stops to a route draft · 30 November 2026

Open **Directions & stops → New version → Add to route**. The [render comparison](evidence/draft-stop-selection.webp) shows each source frame beside the same state exercised in the regular Ops app. The [browser test](tests/route-states.mjs) uses a private loopback fixture with one active stop and one archived stop.

| State              | Light frame | Dark frame  | Interaction checked                                                                                                                                                                     |
| ------------------ | ----------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Selection required | 3663:257492 | 3663:257463 | Open with no selection, go back with zero occurrences, reopen, and select the active catalog stop. Selecting it leaves the draft untouched until Add to route.                          |
| Stop added         | 3663:257550 | 3663:257521 | Append the selected stop and return to the editor with one occurrence. Close also returns to the editor after a second confirmed visit.                                                 |
| Already added      | 3663:257608 | 3663:257579 | Trying to append the same physical stop opens a duplicate notice. Return to draft preserves one occurrence. Add repeat visit explicitly appends the second occurrence for a loop route. |

At 1440 × 1024 the six app dialogs each measured 680 × 537 CSS pixels at (380, 243.5). The first field measured 610 × 75 at (408, 353.5), and the action row measured 624 × 42 at (408, 710.5). The checks assert the measured light and dark panel background colors as well as the geometry. The source’s named example uses the first active stop returned by the catalog. Per-stop time and dwell are unavailable in the pattern draft and display a dash. Each addition updates local draft state. The separate version creation and publication commands retain responsibility for database writes. The isolated catalog database test CAT-01 exercises a loop version through publication, scheduling and trip creation.

### Remove a draft stop occurrence · 30 November 2026

**Remove Stop Confirmation** uses light frame `2128:8727` and dark frame `2128:8313`. The [comparison](evidence/remove-draft-stop.webp) pairs the Figma modal with the regular app. The [interaction test](tests/route-states.mjs) opens it by removing the second visit to the same stop from a four-occurrence pattern draft.

| Region       | Figma and measured app bounds at 1440 × 1024, both appearances (CSS pixels, rounded) |
| ------------ | ------------------------------------------------------------------------------------ |
| Confirmation | x 415, y 212, width 650, height 600                                                  |
| Draft impact | x 443, y 320, width 594, height 104                                                  |
| Remove stop  | x 675, y 710, width 362, height 42                                                   |

Keep stop and Escape each retain four occurrences. Confirming removes only occurrence 02, retains the first visit and yields three ordered stops. The replacement leg requires review. An unaffected leg retains its waypoint and review flag after its index changes. The test also removes the final occurrence and measures zero remaining stops. Each removal edits the in-memory draft, so the confirmation describes draft review and makes no claim of a server audit entry. CAT-04 exercises geometry order and cardinality in the isolated catalog database.

The updated editor announces the removed stop. The complete route-builder canvas and validation panel from the subsequent Stop Removed Draft frames (light `2128:7810`, dark `2128:7304`) remain open for visual verification.

### Review and save a route version · 2 December 2026

The [version review and receipt comparison](route-version-return.md) and [validation captures](evidence/route-version-review.webp) show the Figma frames and regular Ops app at 1440 × 1024. The [browser test](tests/route-states.mjs) opens **Directions & stops → New version → Save version** in its isolated fixture.

| Scenario                | Light frame | Dark frame  | Observed behavior                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ----------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draft / Review required | 3663:257898 | 3663:257869 | An empty sequence reports the two-stop minimum. After adding two stops, a second attempt identifies the unreviewed leg by position and endpoint names. Continue editing and Escape preserve the draft. Travel time displays a dash because this draft has no timetable.                                                                                                      |
| Save version / Review   | 3651:257401 | 3651:257308 | After reviewing the leg, the dialog shows two ordered stops and one reviewed leg. Cancel returns to the editor with zero save requests. Save version submits the two stops in order and their measured geometry.                                                                                                                                                             |
| Version saved           | 3651:257432 | 3651:257339 | An interrupted save response leaves the editor open. Retrying the same payload uses the same idempotency key. The success dialog displays revision 7 and draft status from the returned record. Continue editing and Close return to the existing editor with the confirmed leg, stop order and pending input. The new revision is also selected in the direction’s history. |

All six dialogs measured 680 × 537 CSS pixels at (380, 243.5). The first field measured 610 × 75 at (408, 353.5), and the action row measured 624 × 42 at (408, 710.5). The review uses the same stop sequence and geometry checks as submission. This workflow saves an immutable draft version. Publication is a separate action. CAT-15 exercises concurrent identical retries against isolated PostgreSQL and checks the geometry, revision, audit event and receipt are each committed once.

### Publish a route revision · 1 December 2026

From **Directions & stops**, select a draft revision and **Publish revision**. The [comparison](evidence/route-publication.webp) pairs each Figma dialog with the regular app. The [browser test](tests/route-states.mjs) intercepts all API calls on loopback and exercises both destinations in each appearance.

| Scenario             | Light frame | Dark frame | Figma and Chromium bounds at 1440 × 1024 (CSS pixels)                                   |
| -------------------- | ----------- | ---------- | --------------------------------------------------------------------------------------- |
| Publish Confirmation | 2009:857    | 2009:416   | Dialog (415, 237, 650, 550), summary (443, 345, 594, 120), actions (443, 709, 594, 42). |
| Route Published      | 2009:1733   | 2009:1297  | Dialog (415, 242, 650, 540), summary (443, 441, 594, 124), actions (443, 707, 594, 42). |

The operator enters an effective time in Accra and a reason. Closing the review preserves the entries. Confirming sends the selected version’s edit token. After an interrupted response, retrying the same publication reuses its idempotency key. The receipt shows the committed revision, response update timestamp and effective time. A future effective date is displayed explicitly. Return to routes opens the directory; View route console opens the selected route.

Recurring departures count schedule records for this exact revision whose validity period includes the effective date. Headway uses the route inspector’s median within-direction, weekday and service-window definition. A complete fixture with no matching departures shows zero with unavailable headway. Two eligible departures at 06:00 and 06:25 give 25 minutes. An unavailable catalog supplies no count. Partner capacity and vehicle assignments have no observation in the publication response.

The isolated PostgreSQL catalog tests cover rollback when publication would orphan a trip or the audit insert fails, switching the public version at its effective boundary, and replaying a publication with one audit event (CAT-05, CAT-06, CAT-07, CAT-11).

### Import a draft stop sequence · 1 December 2026

Open **Directions & stops → New version → Import stops**. The [render comparison](evidence/route-stop-import.webp) pairs four actual Figma states with the regular app in both appearances. The [Chromium test](tests/route-states.mjs) selects local files in an isolated browser fixture and saves the resulting sequence through the normal version workflow.

| Import state        | Light frame | Dark frame  | Interaction evidence                                                                                                                                                                                           |
| ------------------- | ----------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Template            | 3663:257840 | 3663:257811 | Downloaded the CSV and checked its filename and exact header. Returned to the chooser.                                                                                                                         |
| Choose file         | 3663:257666 | 3663:257637 | An unsupported header reported a format error. A header-only file measured zero records. A three-row file produced two valid stops and one skipped row.                                                        |
| Confirm replacement | 3663:257724 | 3663:257695 | Expanded the lists and checked the ordered names and skipped row reason. Back and Cancel preserved the previous two-stop draft.                                                                                |
| Completed           | 3663:257782 | 3663:257753 | Confirmed replacement with West interchange followed by East. The leg required a new review. Import itself sent zero version-save requests. The subsequent save included those two physical stop IDs in order. |

At a 1440 × 1024 desktop viewport, all eight dialogs measured 680 × 537 CSS pixels at (380, 243.5). In each render the first field was 610 × 75 at (408, 353.5); the footer was 624 × 42 at (408, 710.5).

The production import accepts a local CSV of stop occurrences. Increasing positive sequence numbers establish file order. Stop names resolve against the active stop catalog, ignoring case and surrounding whitespace. Ambiguous or unmatched records are identified individually. Repeated visits are retained. Confirming replacement clears the previous path and leg confirmations. The catalog database checks cover ordered geometry and atomic version saves. The [parser tests](../src/screens/route-stop-import.test.ts) cover quoted commas, quote escaping, ambiguous names, sequence errors and the 500-occurrence limit.

The template uses the two fields the current pattern draft can store: sequence and stop name. Planned-time and dwell columns require a per-stop timetable model. Files containing extra columns are rejected before replacement. The simulated spreadsheet upload in the source frame is represented by a working CSV file picker. XLSX and per-stop timetable import remain open.
