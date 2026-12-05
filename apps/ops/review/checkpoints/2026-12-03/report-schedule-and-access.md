# Scheduled reports and privileged access

Four scenarios passed through the regular HTTP service and a disposable PostgreSQL 16.4 database on 3 December. The separate private Reports and Audit patch was checked against the reopening candidate on review revision `022877d4`. Its SHA-256 was `eaf2da9759bd123ca98c96d05998c7d21bfcb297c3d552e2febe81797e0f66ce`. This checkpoint covers service behavior and source controls. Rendered workflow verification remains open.

| Scenario | Measured result |
| --- | --- |
| OPS-REPORT-SCHED-01 | Two simultaneous creates returned 201 and persisted one schedule with two chosen recipients and zero prior runs. A changed payload under the same key returned 409. Another owner saw zero schedules and received 404 for that schedule. An unauthorized directory request returned 403. |
| OPS-REPORT-SCHED-02 | Six clock checks placed the next occurrence strictly in the future in Accra. At the scheduled daily 08:30 or Monday 06:00 instant, the next occurrence advanced one day or week. A monthly 07:00 run crossed from December into January correctly. |
| OPS-REPORT-SCHED-03 | Concurrent processing recorded two due occurrences. The eligible recipient counts were one and zero. Confirmed delivery was unavailable for both. Revoking the owner produced an ineligible-owner outcome. The test made zero external sends. |
| OPS-AUDIT-PRIV-01 | With 202 ordinary accounts, the enabled superadmin count moved from zero to two, then to one after account changes. The rider read returned 403 and a revoked session lost access. The count uses distinct active admin accounts with the superadmin grant, excluding pending invitations and deleted accounts. |

The Figma schedule creator (2907:83130 / 2907:83083), frequency selector (2907:83306 / 2907:83271), review (2907:83377 / 2907:83341) and saved receipt (2907:83439 / 2907:83413) preserve the selected schedule. The private implementation supports the existing network-performance CSV. Artifact generation, per-recipient provider confirmation, and retry of the selected delivery remain open.

Access Reviews (3413:1619 / 3413:788) opens the decision confirmation (3418:2819 / 3418:2789), then the recorded decision (3418:2841 / 3418:2811). Its Privileged Users KPI opens 3413:4943 / 3413:4112. The database check verifies the account-level superadmin count. Permission-specific grants, scheduled renewals and signed approve or decline decisions await implementation and verification.

The earlier Reports UI run passed four component tests. The separate Audit-only contract suite passed 30 checks on patch `82f5ff6a5f77621ed8f6d0f93e52e9354d8d2440b1c9923f9e5aab0d5407664e`. The isolated database log SHA-256 was `477fec989ec1eef0da3969a37da32ac86cf9469f7201b03b9c4cd4fb0dadb611`. These results do not promote a desktop design pair.
