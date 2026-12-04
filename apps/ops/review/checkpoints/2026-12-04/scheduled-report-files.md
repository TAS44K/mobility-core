# Download a scheduled network report

The schedule owner can download the CSV for a specific run from its history. The file retains the original service-date range and trip counts when read again. The downloadable bytes contain aggregate completed trips, cancelled trips and other departures. Each download rechecks access. [Private example](https://trotxi-ops-visual-review.baccahmike.chatgpt.site/report-files/index.html) · [Run evidence and measurements](scheduled-report-files.json)

| Scenario | Evidence |
| --- | --- |
| OPS-REPORT-FILE-01 | The February 1 occurrence included January 2 and 31, excluded January 1 and February 1 and returned 0 completed, 1 cancelled and 1 other departure. A subsequent change to source data preserved the original CSV. A genuinely empty period returned three measured zeroes. |
| OPS-REPORT-FILE-02 | The owner retrieved the selected run. Another administrator and a revoked owner could not retrieve it. A legacy occurrence without a file returned unavailable. The existing concurrent-worker, zero-recipient and ineligible-owner cases also passed. |
| OPS-REPORT-FILE-03 | Six isolated browser sessions opened the regular application, experienced a failed file read, reloaded the schedule and downloaded the matching CSV with the original run ID and expected bytes. Both appearances passed at 1440, 834 and 390 px. The touch control grew from 27 to 44 px high. Page overflow measured zero at all six sizes and appearances. Six served-file replays and both offline phone appearances downloaded the selected file. |

## Operational definition and open work

Use the 30 completed Africa/Accra service dates before the scheduled due date. This follows the report’s 30-day range while excluding the partial service day. Frequency controls when the report runs. The immutable file reflects the recorded trip statuses at generation time. An owner with no eligible recipients can still retrieve their report. A missing historical file remains unavailable. No provider or notification transport was invoked.

The source delivery history pair 2912:91607 / 2912:90849 and presentation pair 3512:865481 / 3512:865072 use a separate history workspace with run detail actions. The verified download currently lives inside schedule details. The full history screen, all per-recipient delivery states, recipient-specific retry and provider evidence remain open. This checkpoint awards no additional Figma pair. The existing 85 scoped pairs include 31 measured journeys. The companion page 4:19 still has no dedicated workflow frames. The test used archived device sizes and an isolated authentication adapter in the regular application.

The private source contains the candidate, verification scripts and measurements under review-source/report-run-files. Only evidence is recorded on the product review branch.
