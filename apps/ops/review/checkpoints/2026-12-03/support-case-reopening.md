# Closed case reopening and supervisor review

Both the case Overview and the closed Call log offer reopening. In the private candidate the service rechecks the time since the recorded closure when the operator submits. Exactly **168 elapsed hours** still qualifies for direct reopening. Older cases stay closed until another named, eligible supervisor approves the request. Elapsed hours make the decision consistent across time zones and when a form crosses the boundary while open.

Eight isolated PostgreSQL scenarios passed through the regular service. The contract suite passed all 31 checks. The regular app completed 12 of 12 signed sessions across the short Call log and archived Overview paths on build 7146bde7. The local review example passed six sessions across three sizes and both appearances. Its offline file passed both phone sessions. The owner-private example passed all six hosted sessions. [Open private review](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-reopen/index.html) The prior 12 Support regressions apply to version 22. [Scenario measurements](support-case-reopening.json) · [Version 22 post-publication results](post-publication-regressions.json)

## Figma paths

| Entry or outcome                    | Source light / dark     | Prototype & Handoff light / dark | Desktop source size |
| ----------------------------------- | ----------------------- | -------------------------------- | ------------------- |
| Archived case, Overview entry       | 1334:659 / 1334:263     | Source entry traced              | Case page           |
| Closed Overview entry               | 2779:13201 / 2779:12517 | Source entry traced              | Case page           |
| Closed Call log                     | 2763:2491 / 2763:2462   | 3512:486351 / 3512:486323        | Case page           |
| Reason from Call log                | 2775:71318 / 2775:71292 | 3512:485569 / 3512:485550        | 680 × 413 px        |
| Reopened receipt, then Back to case | 2775:71370 / 2775:71344 | 3512:485606 / 3512:485588        | 680 × 368 px        |
| Archived reason, details and owner  | 2762:66704 / 2762:66672 | 3512:485144 / 3512:485120        | 680 × 537 px        |
| Supervisor review required          | 2762:66765 / 2762:66736 | 3512:485189 / 3512:485168        | 680 × 457 px        |
| Supervisor review requested         | 2762:66823 / 2762:66794 | 3512:485231 / 3512:485210        | 680 × 461 px        |
| Save failure and retry              | 2761:66919 / 2761:66890 | 3512:484813 / 3512:484792        | 680 × 461 px        |
| Reopened case Overview              | 1335:710 / 1335:314     | 3512:432398 / 3512:431831        | Case page           |

The archived Overview opens the taller form. The closed Call log asks for a reason in the shorter dialog. Its receipt returns to the selected case. The supervisor-requested receipt in the archive flow dismisses with either footer control.

The live Call log shortcut changes the case status and open count without evaluating the seven-day condition used by the archived form. This affects both appearances of the source and presentation copies. The staged editor repair applied the guard to all four controls in a synthetic editor, with 18 selected cases per control. The original actions, rollback and repeat application were checked. Saving and reading back those four corrected controls in the live Figma file remains open.

## Service and data states

| Scenario                     | Verified through the normal service and isolated PostgreSQL                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPS-SUPPORT-REOPEN-01 / 02   | The active owner can reopen the selected case. Repeat closures keep independent records. A recovery supervisor can act for an inactive or missing owner. Reopening preserves ownership.  |
| OPS-SUPPORT-REOPEN-03 / 04   | Competing submissions preserve one reason. Erasure removes reopening and closure text. A missing historical owner or resolution remains unavailable.                                     |
| OPS-SUPPORT-REOPEN-REVIEW-01 | One microsecond before the boundary and at 168 hours, direct reopening was eligible. One microsecond after, review was required. The database returned unknown for a missing timestamp.  |
| OPS-SUPPORT-REOPEN-REVIEW-02 | A named request retained the prior closure and owner. History contained four events after the request and five after approval. Replaying the receipt preserved those counts.             |
| OPS-SUPPORT-REOPEN-REVIEW-03 | Decline kept the case closed and retained the reason. An ineligible recipient could be replaced. Competing decisions returned HTTP 200 and 412, with two history events for that review. |
| OPS-SUPPORT-REOPEN-REVIEW-04 | A recovery supervisor could request an independent decision. The historical case had unavailable original owner and resolution. The query found zero closing events for that case.       |

The app's proposed **My reviews** action lets the addressed supervisor approve or decline. The source identifies a named supervisor on the pending receipt and supplies no decision screen. The action preserves ownership. A declined request leaves the case closed. The source also shows a response deadline. The app shows that deadline as unavailable until a recorded SLA provides one. Both interpretations await Mawuena's review.

## Measured desktop and companion checks

| Build and scope                                                                       | Measured result                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Signed regular app, 1440 × 1024 light, build 65d2cc7e                                 | The reason dialog measured 680 × 413 px and its receipt 680 × 368 px. After two closure cycles a stale tab received HTTP 412. Back to case and reload retained the selected case, prior closure, owner, one earlier call and five history events. A separate authority test confirmed that an ordinary colleague was read only and a recovery supervisor retained the former owner without implicitly claiming the case. |
| Signed regular app, 1440 × 1024 light, corrected build 34d5124e                       | The archived form measured 680 × 537 px, with Reason, Details and Owner. Its save-failure dialog measured 680 × 461 px and offered Keep draft and Try again. Both dialogs had zero horizontal overflow. The capture reached the failure dialog. It did not complete the subsequent retry. WebGL was unavailable in this run.                                                                                             |
| Browser-local review example, 1440 × 1024, 834 × 1194 and 390 × 844 in light and dark | All six sessions exercised direct reopening, an older case waiting for its addressed supervisor, decline and resubmission, eventual approval, draft retention after failure and return to the same case on retry. The offline file repeated both phone appearances. The example recorded zero network writes and zero dial actions.                                                                                      |
| Phone deadline text, 390 × 844 review example                                         | The paragraph box extended 3 px below its viewport. Visible glyphs ended at row 609, with 2.5 px clearance and zero painted pixels outside. After a 4 px scroll, the aligned 80 × 9 px text regions matched byte for byte in both appearances. There were 454 painted pixels in light and 514 in dark. This measures text rendering.                                                                                     |

[Regular observations, local and offline workflow measurements, and phone image evidence](support-case-reopening.json)

## Reopening verification by layout

In a separate 1440 px light run on build e3df75a9, the 44 px supervisor selector retained focus at scroll position 0 after selection. The prompt heading remained at y = 409.5–430.5 inside the scroll body (391.5–656.5). The regular session displayed the review receipt and supervisor decision. Chromium closed before the final acceptance action, so this session counts only as partial evidence.

The signed sessions use the regular application and an isolated PostgreSQL database. Each completed session records its own build, viewport, appearance, measured dialogs and return path. The protected supervisor decision extends the design and has no dedicated source frame.

The final signed browser replay served the unchanged production bundle on loopback. It compiled the same service sources ahead of time and waited for the selected case controls after navigation committed. The JSON gives the authored and executed test hashes.

| Viewport | Appearance | Call log and same-case return                                 | Archived form, supervisor request and decisions                                                                                       |
| -------- | ---------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1440 px  | Light      | Passed. 680 × 413 px reason dialog. Five events after reload. | Passed. 680 × 537 px form. The case stayed closed through decline and reopened after the addressed supervisor approved a new request. |
| 1440 px  | Dark       | Passed. 680 × 413 px reason dialog. Five events after reload. | Passed. 680 × 537 px form. The case stayed closed through decline and reopened after the addressed supervisor approved a new request. |
| 834 px   | Light      | Passed. 680 × 413 px reason dialog. Five events after reload. | Passed. 680 × 537 px form. The case stayed closed through decline and reopened after the addressed supervisor approved a new request. |
| 834 px   | Dark       | Passed. 680 × 413 px reason dialog. Five events after reload. | Passed. 680 × 537 px form. The case stayed closed through decline and reopened after the addressed supervisor approved a new request. |
| 390 px   | Light      | Passed. 358 × 413 px reason dialog. Five events after reload. | Passed. 358 × 537 px form. The case stayed closed through decline and reopened after the addressed supervisor approved a new request. |
| 390 px   | Dark       | Passed. 358 × 413 px reason dialog. Five events after reload. | Passed. 358 × 537 px form. The case stayed closed through decline and reopened after the addressed supervisor approved a new request. |

Separate 1440-dark, 1440-light authority checks kept the inactive prior owner in the history and confirmed that an ordinary colleague had read access only. The authorized supervisor did not implicitly claim the case.

The 390-dark historical-closure check retained the recorded close time. It showed the unavailable resolution, an unassigned previous owner and zero fabricated close events.

The final local example displayed a 44 px supervisor selector and retained the decision guidance inside the request card. It exposed the reason required to decline next to its field. All six sessions retained the original closure and kept the case closed while a decision was pending. The earlier phone glyph measurements refer to build 34d5124e.

The short reason, short receipt, archived form, review guard, pending receipt and failed-save cards were compared with their Figma exports on a 1440 px desktop. All twelve sampled top-interior surfaces matched exactly in the private example on e3df75a9. The sampled light surface was RGB 245, 235, 219 and the dark surface was RGB 31, 26, 38. Source and captured image hashes and the sample coordinates are retained in the JSON. The extra supervisor selector identifies the person who may decide, and the app leaves a missing response deadline visible as unavailable.

Of 12 signed desktop dialog screenshots compared with Figma, 12 had the same panel coordinates and dimensions. The largest sampled color difference was 2 on the 0–255 RGB channel scale in the signed JPEGs. The JSON ties each image to its measured regular-app run.

The 3 December Figma read found zero children and zero frames on the current companion page (4:19). The approved responsive guide is 2700:53100. Archived Support references 535:981 (834 × 1194 tablet), 535:1065 and 548:2325 (390 × 844 phone) show general workspace layouts. Archived Routes phone 548:1340 and Audit tablet 537:981 independently confirm those test sizes. The dedicated companion page has no reopening frame. Browser interactions at 320 × 568, 768 × 1024 and landscape sizes remain separate responsive checks.

Both Ops TypeScript configurations passed on the preceding build. All 166 checked code, configuration and dependency inputs matched the corrected build. The Node configuration also passed on the corrected build. The app configuration reruns reached the environment memory limit. The corrected Vite production build passed.

The private example reran all six combinations plus both offline phone appearances. At 390 px its last line moved from a 3 px line-box overhang to 5 px of clearance. Its visible text ended at row 601 with 10.5 px between the last painted row and the clip boundary in both themes. Desktop and tablet dialog geometry was unchanged across the two fixture builds.

The 390 px signed archive form on e3df75a9 had a 4 px line-box overhang in both appearances, with 1.5 px of clearance below the last painted text. A single rule on screens up to 600 px moved that note up by 8 px. Removing the declaration reproduces the full previous stylesheet byte-for-byte. The corrected signed sessions recorded 4 px of line-box clearance in light and 4 px in dark. The corresponding painted-text clearances were 9.5 and 9.5 px.

The served run retained the two completed desktop sessions and recorded 24 timeline assertions across the four tablet and phone reruns. An early tablet run stopped at a short history assertion. On the instrumented 834 px dark retry, the five-second assertion expired, but its immediate read saw all five rows at 5,245 ms. A separate assertion confirmed those rows at 9,111 ms. On the first 390 px dark run the Timeline click timed out after 30 seconds. A fresh dark-phone session completed the same actions and retained the expected history. These timings describe the test process only.

The browser loaded 89 authenticated preview files under the private HTTPS origin with WebGL disabled. The example used synthetic, browser-local case actions. Six served sessions completed with zero outgoing mutations and zero dial actions. Eleven preview entry points and their packaged payloads returned successfully. Signed PostgreSQL and regular-app measurements are recorded separately.

## Remaining evidence

The owner-private example passed all six hosted sessions. [Open private review](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/support-reopen/index.html) The Figma shortcut still needs a native editor write and readback in four controls. The dedicated companion page has no workflow reference for this case. Whole-page composition, actual provider calls, a linked liaison and a recorded response deadline remain open. Check map rendering separately in sessions recorded with WebGL unavailable.
