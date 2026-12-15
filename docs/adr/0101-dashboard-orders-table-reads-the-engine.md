# The Management report is the Dashboard's orders table; it reads the engine, a delay note is an MO Follow-up row

Supersedes ADR 0060 (Formerly: ADR 0060, the Management report as a screen of its own, 12-12). #782, Beda 14-12 (cards): one Dashboard; the report's rows are one orders table of the three lines on it.

Builds on ADR 0003 (one engine, the locks), ADR 0007 (never delete a recorded row), ADR 0034 (the access matrix) and ADR 0026 (three lines). Replaces the Daily-log design of #130 / #135 (spec #511).

Beda 12-12 14:00 (cards): management wants a daily production report per MO, now. He chose a screen plus an Excel file of the same rows, the delay reason and recovery plan typed on the delayed MO's row, and the file downloaded and sent by him (an automatic email later).

## Decision

1. **Every figure is the engine's.** The report reads `out.result.orders` (per MO: SO, SOI, MO, product, FG, planned, finished on the day and per shift, done, supplied to Area 2 on the day and to date, remaining, status, achievement and its gap, due, expected completion, the notes) and the Dashboard's line figures (`dashView`), by name, in one feed: `lib/tracking/managementReport.ts` (sums and filters only). Its rows are the MOs the engine shows as open on the report day (`showOpen`), delayed first. No rule is added, the number lock does not move.
2. _(Superseded by ADR 0107: the orders table is a table of the Dashboard report, a definition kept as data; the Management Excel file is gone.)_ **One screen, one file:** the Dashboard's orders table (`/dashboard#orders`, #782): every line's rows in one table (`reportRows`), delayed first, with search and line / status / delay-reason filters in the address (filter group `mgmt`); its headline figures are the Dashboard's line summary, its delay reasons a chart (`delayReasonCounts`). `/dashboard/management` redirects there with its day, line and status. The Excel file (exported through Reports since ADR 0102) is the feed's rows written in the house style (Summary + KPIs + one sheet per line, A4 landscape), not the big sheet-shaped report file.
3. **A delay note is the engine's MO Follow-up row** (tab `mof`, `MOF_COLS`: date, MO key, reason, action, expected), which the engine already reads (the newest non-blank cell per column up to the report day). The app writes a new row each time, under the tracking lock, audited, dated the report day; it never changes or deletes one. An empty recovery plan or expected date is written as `-`, so an older one does not show through; the engine reads `-` as no typed date and shows its computed one.
4. **Only a delayed MO takes a note**, checked on the report day's run. The reason is one of a fixed list (`DELAY_REASONS` in `lib/domain/delayNotes.ts`: Machine capacity, Machine breakdown, Material, Manpower, Drawing, Quality, Plan change; #130's six plus Machine capacity, the sheet's most used reason: 33 of its 47 notes); the recovery plan is one line (≤ 140).
5. **Right:** `report.delays` (matrix action `report.delays`, screen `/dashboard`). The owner holds it; nobody else until ticked.

## Considered Options

- **A tab in the big Excel report:** Beda chose a screen (he reviews and types the notes before sending) and a file of its own.
- **A screen of its own beside the Dashboard (ADR 0060, 12-12 to 14-12):** its line headlines, KPIs and delayed MOs repeated the Dashboard's; Beda chose one screen and one table with a line filter over a table per line.
- **A table of its own for delay notes:** the engine already reads MO Follow-up, the Delayed MOs tab and the assistant's report show it; a second store would split the one source.
- **Change or void the older note:** a past day's report would lose what was known that day. A new row each time keeps every day's report as it was.

## Consequences

The engine is untouched (only `MOF_COLS` is exported). The automatic daily email and an AI-written summary on top are later issues, built on the same feed.
