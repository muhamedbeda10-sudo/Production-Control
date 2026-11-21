# Daily log

**Daily log** (`/handover`) — the record of what the floor recorded on its worklists (and the production sheets read off a photo on the Plan Tracker, `source` "photo"): nobody adds a row here (there is no Excel import either), and only an **admin** edits, re-dates or deletes one (`requireAdmin` on every write; a supervisor takes a mistake back on the department's weekly plan by typing a lower total).
An edit appends to the row's note rather than replacing it, and a return's own rows — the deduction upstream and the re-delivery's credit — are re-dated, never re-quantified by hand: deleting the deduction cancels the return, deleting the credit reopens it.
On an order on hold an edit that raises a row, or a delete of a minus row (a correction, a return's deduction), is refused until the order is released; lowering a row, deleting one and moving its date still go through (`checkOutputChain` in `lib/server/outputGuard.ts`).

**An empty table says where the rows are.**
The log opens on its last 3 days; when they hold no row, the table names the last day that holds one the other filters keep and offers a button that shows that day (`lastMatch` in `components/HandoverLog.tsx`), beside **Clear the filters**.

**Every record carries the shift its pieces were made on** (`HandoverEntry.shift`, S9 day | S11 night; `lib/domain/recordingSlot.ts`, tested; `lib/server/recordingSlot.ts`).
The plant records the day shift as it works and the night shift the next morning, so the moment a record is typed says which shift made the pieces — by the plant's **recording windows**.
A window is a stretch of the factory clock inside one day, the shift a record typed in it counts on, and whether that is the same day's or the **working day before's**: the day before, stepping back over a Friday or a holiday unless the shift log has someone on that shift that day — Saturday morning records Thursday's night.
The plant starts with two: 00:00–10:00 the night shift of the working day before, 10:00–24:00 today's day shift.
**Admin → Settings → Recording windows** (`app/admin/settings/RecordWindows.tsx`, `saveRecordWindows`, `Settings.recordWindows`, migration `20261118160500_record_windows`) cuts the day as the plant records: add, change or remove a window (up to eight), each with its from, its to, its shift and its day — an evening window for the night people recording their own shift live, say.
Windows may not overlap or run past midnight (a stretch past midnight is two windows); a time no window covers counts on today's day shift, and the card names those stretches.
A change applies to what is recorded from then on: a record already on the log keeps its day and shift, and Reset to default puts the starting two back.
The cut-off kept for an hour before the windows existed (`Settings.nightRecordUntil`) stays in the table, read by nothing.
Every write made "now" goes through that one rule — a Plan Tracker cell, a Floor page's line, a merged row, a return and its re-delivery, both lines — so a figure and its take-back typed in the same minute land on the same day and shift, and the record is filed under the weekly plan of the day it counts on.
A record that names its own day (a machine card, the assistant's dated row) follows the clock when the day is today, keeps another day on the day shift, and takes a shift said outright as it is (`datedSlot`).
Delivered is a hand-over, not a shift's work: it keeps today and carries no shift, as do imports, a spread row's source and the transfers entered before.
Delivered rows (both lines) are edited and deleted here like any other row, under the same chain guard; the Delivered rows once entered from the transfer notes are ordinary rows now.
A closing (a painting, the core's shot blast) has its row on the Close-out log (feature 7): an edit or a delete here takes its pieces off that row, and a row marked Done keeps them, said in the notice after the save.
The log shows the shift as a sun or a moon in its own column (sorted and filtered like any other), and an admin corrects it: on a row's edit, or for the ticked rows together (**Set shift**, `bulkSetHandoverShift`).
The records already on the log were given their shift by the same rule (migration `20261118140000_daily_log_shift`): one typed on the Plan Tracker, a worklist or a Floor page that still sat on the day it was typed is the day shift's from 10:00 on and moved to the night shift of the working day before when it was typed earlier; one typed before 10:00 and dated back by hand up to three days kept its day as the night shift's; every other row carries no shift.
The audit log names that move "The night-shift rule".
The assistant says a row's shift when it records (`record_output`, `shift`), corrects it with `update_log_entry` and `set_log_shifts`, sets the windows with `set_record_windows` (the whole list, or a reset), and its `daily_log` sheet carries the column.
