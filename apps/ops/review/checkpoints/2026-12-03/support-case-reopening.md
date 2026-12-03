# Closed case reopening and supervisor review

Both the case Overview and the closed Call log offer reopening. In the private candidate the service rechecks the time since the recorded closure when the operator submits. Exactly **168 elapsed hours** still qualifies for direct reopening. Older cases stay closed until another named, eligible supervisor approves the request. Elapsed hours make the decision consistent across time zones and when a form crosses the boundary while open.

Eight isolated PostgreSQL scenarios passed through the regular service. The contract suite passed all 31 checks. The regular app has three scoped desktop-light observations. The local review example completed six workflows across three layouts and both appearances. Its offline copy completed both phone appearances. The full signed regular-app matrix and owner-private hosted runs are pending. The prior 12 Support regressions apply to version 22. [Scenario measurements](support-case-reopening.json) · [Version 22 post-publication results](post-publication-regressions.json)

## Figma paths

| Entry or outcome | Source light / dark | Prototype & Handoff light / dark | Desktop source size |
| --- | --- | --- | --- |
| Archived case, Overview entry | 1334:659 / 1334:263 | Source entry traced | Case page |
| Closed Overview entry | 2779:13201 / 2779:12517 | Source entry traced | Case page |
| Closed Call log | 2763:2491 / 2763:2462 | 3512:486351 / 3512:486323 | Case page |
| Reason from Call log | 2775:71318 / 2775:71292 | 3512:485569 / 3512:485550 | 680 × 413 px |
| Reopened receipt, then Back to case | 2775:71370 / 2775:71344 | 3512:485606 / 3512:485588 | 680 × 368 px |
| Archived reason, details and owner | 2762:66704 / 2762:66672 | 3512:485144 / 3512:485120 | 680 × 537 px |
| Supervisor review required | 2762:66765 / 2762:66736 | 3512:485189 / 3512:485168 | 680 × 457 px |
| Supervisor review requested | 2762:66823 / 2762:66794 | 3512:485231 / 3512:485210 | 680 × 461 px |
| Save failure and retry | 2761:66919 / 2761:66890 | 3512:484813 / 3512:484792 | 680 × 461 px |
| Reopened case Overview | 1335:710 / 1335:314 | 3512:432398 / 3512:431831 | Case page |

The archived Overview opens the taller form. The closed Call log asks for a reason in the shorter dialog. Its receipt returns to the selected case. The supervisor-requested receipt in the archive flow dismisses with either footer control.

The live Call log shortcut changes the case status and open count without evaluating the seven-day condition used by the archived form. This affects both appearances of the source and presentation copies. The staged editor repair applied the guard to all four controls in a synthetic editor, with 18 selected cases per control. The original actions, rollback and repeat application were checked. Saving and reading back those four corrected controls in the live Figma file remains open.

## Service and data states

| Scenario | Verified through the normal service and isolated PostgreSQL |
| --- | --- |
| OPS-SUPPORT-REOPEN-01 / 02 | The active owner can reopen the selected case. Repeat closures keep independent records. A recovery supervisor can act for an inactive or missing owner. Reopening preserves ownership. |
| OPS-SUPPORT-REOPEN-03 / 04 | Competing submissions preserve one reason. Erasure removes reopening and closure text. A missing historical owner or resolution remains unavailable. |
| OPS-SUPPORT-REOPEN-REVIEW-01 | One microsecond before the boundary and at 168 hours, direct reopening was eligible. One microsecond after, review was required. The database returned unknown for a missing timestamp. |
| OPS-SUPPORT-REOPEN-REVIEW-02 | A named request retained the prior closure and owner. History contained four events after the request and five after approval. Replaying the receipt preserved those counts. |
| OPS-SUPPORT-REOPEN-REVIEW-03 | Decline kept the case closed and retained the reason. An ineligible recipient could be replaced. Competing decisions returned HTTP 200 and 412, with two history events for that review. |
| OPS-SUPPORT-REOPEN-REVIEW-04 | A recovery supervisor could request an independent decision. The historical case had unavailable original owner and resolution. The query found zero closing events for that case. |

The app's proposed **My reviews** action lets the addressed supervisor approve or decline. The source identifies a named supervisor on the pending receipt and supplies no decision screen. The action preserves ownership. A declined request leaves the case closed. The source also shows a response deadline. The app shows that deadline as unavailable until a recorded SLA provides one. Both interpretations await Mawuena's review.

## Measured desktop and companion checks

| Build and scope | Measured result |
| --- | --- |
| Signed regular app, 1440 × 1024 light, build 65d2cc7e | The reason dialog measured 680 × 413 px and its receipt 680 × 368 px. After two closure cycles a stale tab received HTTP 412. Back to case and reload retained the selected case, prior closure, owner, one earlier call and five history events. A separate authority test confirmed that an ordinary colleague was read only and a recovery supervisor retained the former owner without implicitly claiming the case. |
| Signed regular app, 1440 × 1024 light, corrected build 34d5124e | The archived form measured 680 × 537 px, with Reason, Details and Owner. Its save-failure dialog measured 680 × 461 px and offered Keep draft and Try again. Both dialogs had zero horizontal overflow. The capture reached the failure dialog. It did not complete the subsequent retry. WebGL was unavailable in this run. |
| Browser-local review example, 1440 × 1024, 834 × 1194 and 390 × 844 in light and dark | All six sessions exercised direct reopening, an older case waiting for its addressed supervisor, decline and resubmission, eventual approval, draft retention after failure and return to the same case on retry. The offline file repeated both phone appearances. The example recorded zero network writes and zero dial actions. |
| Phone deadline text, 390 × 844 review example | The paragraph box extended 3 px below its viewport. Visible glyphs ended at row 609, with 2.5 px clearance and zero painted pixels outside. After a 4 px scroll, the aligned 80 × 9 px text regions matched byte for byte in both appearances. There were 454 painted pixels in light and 514 in dark. This measures text rendering. |

[Regular observations, local and offline workflow measurements, and phone image evidence](support-case-reopening.json)

## Remaining evidence

Complete the full signed matrix for the short Call log and archived Overview entries on the same app build. Verify the selected case, reason, details, closed and reopened counts, retained closure and ownership after reload. Exercise the outside-window request as its author and decision as its named supervisor, including errors, retry and a declined case. Record desktop measurements at 1440 px before evaluating the corresponding workflows at 834 and 390 px in both appearances. The dedicated companion page has no reference frame for this workflow. The compact-screen comparison uses the archived guidance and records actual scrolling and control reachability.

Repeat the scoped interactions on the owner-private served preview and record any affected regression separately. Frame counts and service passes do not establish a rendered pass. The version 22 checks remain accessible from the checkpoint index.
