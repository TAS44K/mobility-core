# Support queue · Awaiting reply

| Source pair             | Scenario                   | Verified action                                                                                                                                                                        |
| ----------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2777:83595 / 2777:82815 | OPS-SUPPORT-REPLY-01/02/03 | Filter by a recorded reply due, inspect the summary, open the matching case and record the next reply in Conversation. Search, clear, return, reload and read recovery were exercised. |

In light appearance the menu control 3058:80678 opens the summary and first case control 2777:84283 opens detail 2768:3542.
In dark appearance the corresponding controls are 3055:92496 and 2777:83506, leading to detail 2768:2810. The source includes replies owed by a rider, a driver or Support. Each open case counts once when its owner has recorded an outstanding response. An empty eligible queue or a fully observed queue with no pending reply yields zero. Partial observation shows the known subtotal and unknown cases. A failed read displays an unavailable count. Search can yield zero matches while the population KPI stays positive.

Six normal app journeys used signed sessions and isolated PostgreSQL. They exercised concurrent owner edits, a lost receipt under the same key, actor history, pagination beyond 200 records and closure followed by reopening with unknown status. Twelve more signed sessions in both appearances across 360, 430, 768, 1024, 1280 and 1600 px verified two distinct selected cases, participant and staff turns and unmatched searches. Six authenticated private example sessions exercised the primary layouts independently. [Session measurements and source hashes](support-next-reply.json)

| Viewport    | Measured summary in both themes                |
| ----------- | ---------------------------------------------- |
| 1440 × 1024 | 904 × 764 px, matching the desktop Figma panel |
| 834 × 1194  | 800 × 303.92 px                                |
| 390 × 844   | 368 × 344.20 px                                |

The private example omits the full navigation shell. Its desktop panel measured 962.78 × 764 px. The table above reports dimensions from the regular app. The regular queue uses its existing filter pills. Clearing the filter returns to the queue. The Awaiting reply selection persists across reload and legacy review tabs retain their previous reload behavior. These checks cover the selected case and summary. Automated messages, first-response deadlines, SLA, full inspector parity and a dedicated companion design remain open. The calculation uses a staff observation with a recorded actor and time. A call or escalation alone does not identify who owes a response.
