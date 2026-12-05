# Dispatch trip tracking status

5 December 2026 · OPS-DISPATCH-GPS-01

The Trip overview in light `3712:257548` and dark `3712:257186` contains a 315 × 100 px Service health card. Its two source cards are `3712:257776` and `3712:257419`. The example combines vehicle diagnostics and fuel. The overview API supplies the trip status and the most recent recorded position. The previous implementation displayed “Fresh GPS” for an assigned scheduled departure with no position because it treated a fallback on-time badge as tracking evidence.

The private app now shows “Not started” before departure and “No GPS fix” for an active trip without a recorded position. A recorded fix seven minutes before refresh shows “GPS stale · 7 min old”. An interrupted overview read shows a dash and “Tracking unavailable”. Reload restores the observation for the same trip. A measured fix age of zero seconds qualifies as fresh. Vehicle diagnostics, fuel level, ETA and the rest of the frame remain open.

Six signed regular-app Chromium sessions entered the Trip console with disposable PostgreSQL 17.12 and PostGIS. Four observations per session measured the card at 314 px on desktop, 392 px on tablet and 178 px on phone. All 24 measurements recorded zero horizontal overflow for the card and page. The matching 1440 × 1024, 834 × 1194 and 390 × 844 hosted sessions exercised the five-state sequence using captured responses. All 215 frontend tests and the regular production build passed. The phone and tablet sizes come from responsive guidance and archives. Dedicated companion workflow frames were unavailable on 5 December.

The owner-private candidate integrates the change on top of V40 and preserves the later phone search. The scoped interaction covers the tracking read, error and recovery. [Measurements and revision hashes](dispatch-service-health.json) · [Private interactive example](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/dispatch-conflicts/index.html?flow=tracking)
