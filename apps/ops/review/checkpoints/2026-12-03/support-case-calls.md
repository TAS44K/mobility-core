# Support case calls and redial

The call log belongs to the selected case. Opening a telephone link lets the device handle the number. A staff member must report the observed outcome before it appears in the case history. The review intercepts telephone links before they reach a dialer. [Measurements and source actions](support-case-calls.json)

## Source controls and application scope

| Case action                  | Figma light / dark    | Reviewed scope                                                                                                                                                                                                                                |
| ---------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incident detail, call action | 1303:86 / 1302:59     | The source Call rider action goes directly to the rider’s ringing overlay. The app’s Overview opens Call participant for the case owner. It checks the case relationship and available number before exposing a dial target.                  |
| Conversation, Call log       | 1306:188 / 1305:161   | The source opens the case call-history overlay. The app reads this case’s recorded outcomes. Other Conversation controls have separate workflows.                                                                                             |
| Choose a participant         | 2763:2366 / 2763:2328 | The source picker has separate Rider, Driver and Medical liaison actions. In the app only an eligible contact on the actual case can supply a telephone link. Rider and driver cases are separate. The liaison has no available relationship. |
| Call history                 | 2763:2491 / 2763:2462 | The source offers Close and an action to call again. The app retains separately recorded outcomes, shows an unavailable read or a confirmed empty result, and rechecks the current contact before dialling again on an open case.             |

The source picker measures 680 × 586 px in both appearances. The call-history overlay measures 680 × 466 px. The rider no-answer overlay measures 520 × 580 px. The editable source and the presentation copy each have their own action destinations. The regular app’s single Record call outcome form is a staff reporting workflow with no independent source frame.

## Telephone overlays still open

| Figma state       | Rider light / dark    | Driver light / dark     | Liaison light / dark    | What remains open                                                                                                                      |
| ----------------- | --------------------- | ----------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Ringing           | 2764:2206 / 2764:2178 | 2764:66902 / 2764:66874 | 2764:67239 / 2764:67210 | The prototype starts a three-second timer. Opening the app’s dial link supplies no evidence of ringing.                                |
| Connected         | 2764:2262 / 2764:2234 | 2764:66958 / 2764:66930 | 2764:67297 / 2764:67268 | In Figma, End call opens the ended receipt. The app has no confirmed connection event or live call controls.                           |
| No answer         | 2764:2318 / 2764:2290 | 2764:67014 / 2764:66986 | 2764:67355 / 2764:67326 | A staff member can record no answer. The role-specific overlay and its Message or Call again destinations remain open.                 |
| Connection failed | 2764:2374 / 2764:2346 | 2764:67070 / 2764:67042 | 2764:67413 / 2764:67384 | The staff-reported failure is retained. The source terminal view has its own Message and Try again actions.                            |
| Cancelled         | 2764:2430 / 2764:2402 | 2764:67126 / 2764:67098 | 2764:67471 / 2764:67442 | In Figma, End call while ringing reaches this state. The app can store a staff report of cancellation.                                 |
| Ended             | 2764:2486 / 2764:2458 | 2764:67182 / 2764:67154 | 2764:67529 / 2764:67500 | Recorded timing may be unknown or explicitly zero. It does not establish when a connection occurred or reproduce the terminal overlay. |

The liaison outcomes require an explicit case relationship and a callable, authorised contact. The data model currently supplies neither. The app gives the operator an unavailable contact state. The call picker and history can have measured action evidence while the telephony overlays retain their own open records.

## Closed cases

| Source state     | Figma light / dark      | Outstanding workflow                                                                                                                              |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reopen case      | 2775:71318 / 2775:71292 | The call-history action on a closed case leads to a reason form in Figma. In this candidate, closed call history is read-only.                    |
| Reopened receipt | 2775:71370 / 2775:71344 | Figma returns to the same case with the prior closure in its history. Reopening and then placing a follow-up call requires separate verification. |

The source search covered 22,021 text layers and 26,585 frame or instance names on the Support page. It found the call, redial and history controls above. The search found zero explicitly named callback-scheduling controls. A scheduled callback therefore has no identified workflow reference on that page.

## Measured regular-app interactions

Six sessions used the normal Support UI and disposable PostgreSQL. Each reopened five staff-reported outcomes for the selected rider case. The separate driver case retained zero reports after its dial link was opened and the reporting form closed. An unavailable history read exposed Retry. A successful empty read returned zero. The tested rider reports include both unknown duration and an explicitly entered zero-second duration. The phone target was intercepted before the device dialler in every case.

| Viewport    | Appearance | Participant picker | Populated history | Outcome form | Page and dialog horizontal overflow |
| ----------- | ---------- | ------------------ | ----------------- | ------------ | ----------------------------------- |
| 1440 × 1024 | light      | 680 × 586 px       | 680 × 466 px      | 680 × 537 px | 0 px                                |
| 1440 × 1024 | dark       | 680 × 586 px       | 680 × 466 px      | 680 × 537 px | 0 px                                |
| 834 × 1194  | light      | 680 × 586 px       | 680 × 466 px      | 680 × 537 px | 0 px                                |
| 834 × 1194  | dark       | 680 × 586 px       | 680 × 466 px      | 680 × 537 px | 0 px                                |
| 390 × 844   | light      | 358 × 586 px       | 358 × 466 px      | 358 × 537 px | 0 px                                |
| 390 × 844   | dark       | 358 × 586 px       | 358 × 466 px      | 358 × 537 px | 0 px                                |

Across the six sessions, the test intercepted 18 telephone links and reloaded 30 synthetic rider call reports. Each driver case retained zero reports. All three dark sessions also recovered a lost write receipt. The first 1440 px light Chromium renderer terminated. The same production build and complete scenario passed on a fresh isolated database with WebGL enabled and one renderer. At 390 px the adapted dialogs have 16 px side margins. The phone and tablet dimensions use responsive guidance. Separate companion source frames for these workflows remain unavailable.

## Refresh and case isolation

Before the fix, four measured refreshes temporarily showed zero list rows. Desktop light, tablet dark and phone light had three previously visible rows. Phone dark had one. After the fix all six sessions retained their five visible rows during the asynchronous refresh. A first-load read failure still exposes an unavailable state and Retry.

Three isolated PostgreSQL cases checked full phone identity, recording permissions, version and retry handling, revocation, a phone change, cross-case token rejection and staff accountability. The contract suite passed 29 checks, the audit suite passed two and the Support component suite passed two. The API and Ops type checks and the Ops production build passed. [Per-scenario evidence and measurement provenance](support-case-calls.json)

The first two 91 px history rows fit together on desktop and tablet. The phone history scrolls within the dialog. Companion footer controls measured at least 44 px tall, and the dial links use 16 × 16 px icons. The participant picker and call log match the measured desktop source dialog dimensions. The owner and liaison rules and the device handoff account for the content differences listed above.

## Private review example

The owner-private version 22 example exercises the case picker, staff outcome, history and redial with browser-local fixtures. Six local package sessions and two offline phone sessions retained two rider outcomes and one separate driver outcome, preserved unknown and explicitly zero durations, and recovered a lost receipt. Each run recorded zero network writes. [Open the case-call review](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-calls/index.html)

The same six workflows passed from the served private files. The owner fetch verified 89 files. The 88 non-HTML assets matched the package byte-for-byte. The served HTML retained its package asset references. Ten private entry points returned HTTP 200 and served their expected revision-specific JavaScript or opening packages. The source revision and package checksums are in the measurement record.

Six case-owner handoff regressions passed on the same regular app build at 1440, 834 and 390 px in both appearances. The two desktop queue regressions passed. The companion queue replay is tracked separately.
