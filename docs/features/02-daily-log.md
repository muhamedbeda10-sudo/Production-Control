# Daily log

**Daily log** (`/handover`) — the record of what the floor recorded on its worklists (and the production sheets read off a photo on the Plan Tracker, `source` "photo"): nobody adds a row here (there is no Excel import either), and only an **admin** edits, re-dates or deletes one (`requireAdmin` on every write; a supervisor takes a mistake back on the department's weekly plan by typing a lower total).
An edit appends to the row's note rather than replacing it, and a return's own rows — the deduction upstream and the re-delivery's credit — are re-dated, never re-quantified by hand: deleting the deduction cancels the return, deleting the credit reopens it.
On an order on hold an edit that raises a row, or a delete of a minus row (a correction, a return's deduction), is refused until the order is released; lowering a row, deleting one and moving its date still go through (`checkOutputChain` in `lib/server/outputGuard.ts`).

**An empty table says where the rows are.**
The log opens on its last 3 days; when they hold no row, the table names the last day that holds one the other filters keep and offers a button that shows that day (`lastMatch` in `components/HandoverLog.tsx`), beside **Clear the filters**.

**A record counts on the factory day it is typed, on the shift the supervisor picked** (`lib/domain/recordingSlot.ts`, tested; `lib/server/recordingSlot.ts`, `pickedShift` in `lib/server/stageSlot.ts`; spec #130).
Every recording screen — a Floor page, the Plan Tracker of both lines, the Machine plan, a photo's and a daily report's Save — shows **Day | Night** (`components/ShiftPicker.tsx`); the pick stays on that device for the rest of the factory day.
A production record with no shift picked is refused, nothing saved; a delivery carries none.
Every write made "now" goes through that one rule — a Plan Tracker cell, a Floor page's line, a merged row, both lines, Delivered too — so a figure and its take-back typed in the same minute land on the same day, and the record is filed under the weekly plan of the day it counts on.
A record that names its own day (a machine card, a photo read) counts on that day, on the shift picked (`datedSlot`).
A line saved from a file — the daily report's Excel, a sheet's photo — adds only what its day does not hold yet, so a file saved twice is not counted twice; the row's note says when the day already held pieces (see Plan Tracker, "A file is never counted twice").
The recording windows that once moved a morning's records to the night shift of the working day before are gone, with their card under Admin → Settings (and the Settings page, which held nothing else); `Settings.recordWindows` and `Settings.nightRecordUntil` stay in the table, read by nothing.
The shift is stored as `HandoverEntry.shift` (S9 day | S11 night; `PartRecord.shift` too) and shown in the log's Shift column, which sorts and filters; a row from before it was asked shows —.
Delivered rows (both lines) are edited and deleted here like any other row, under the same chain guard; the Delivered rows once entered from the transfer notes are ordinary rows now.
A closing (a transformer's delivery, an LV painting) has its row on the Closing page (feature 7): an edit or a delete here takes its pieces off that row, and a row marked Done keeps them, said in the notice after the save.

**Closed (Odoo).** What the ERP closed is listed with the floor's entries, under the department **Closed (Odoo)** (`ODOO_LOG_DEPT`; `getRecentOdooClosings` in `lib/server/handover.ts`, `odooLogRows` / `mergeLogRows` in `lib/domain/dailyLogView.ts`): every row ticked Done on the Closing page, and every total typed in the Plan Tracker's Edit order (Source "plan tracker"; a correction reads below zero) — on both lines, each on the factory day it was closed, under the order and component it closes.
A Done row is read here and no longer on the Closing page. It is not edited here: its History opens the row's own, and ↺ (the line's Close-out key) opens it again — back to the Closing page; a total typed in Edit order is changed there.
The Dept / Stage filter has **Closed (Odoo)** on both lines.

**The daily production report** (spec #130; the Daily log's **Report** view, `/dashboards/daily`, opened by the key `reports.daily` — every admin was ticked with it).
For a factory day it lists every order of both lines open on that day, or one the day moved, with its SO, SOI, MO, product and FG number; its order qty; the units planned that day (the newest weekly plan, transformers); made that day — split into the day shift's and the night shift's (the day shift's rows first, then the night's; a row with no shift counts in the day's total alone) — and to date (complete units at the line's last stage: `trCompleteOf` in `lib/domain/trackerSets.ts`, `lvComplete`); transferred to FG (the Close-out log's rows ticked Done, as of now); remaining (order qty − FG); its status — Completed (nothing left to transfer), Delayed (its last plan day passed with units to make; a paused order never), else In Progress; achievement % (made ÷ order qty) and shortage %.
The day's achievement counts what the orders planned that day made against their plan. The panels have no weekly plan by day: their plan day is their monthly plan's end.
One builder (`lib/domain/dailyReport.ts`, tested; gathered by `lib/server/dailyReport.ts`) feeds the page and its **Report workbook** (`/dashboards/daily/excel`: Summary, Transformers, LV; A4 landscape; Delayed rows red) by one column list (`REPORT_COLUMNS`).
