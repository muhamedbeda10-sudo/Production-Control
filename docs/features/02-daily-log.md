# Daily log

**Daily log** (`/handover`) — the record of what the floor recorded on its worklists (and the production sheets read off a photo on the Plan Tracker, `source` "photo"): nobody adds a row here (there is no Excel import either), and only an **admin** edits, re-dates or deletes one (`requireAdmin` on every write; a supervisor takes a mistake back on the department's weekly plan by typing a lower total).
An edit appends to the row's note rather than replacing it, and a return's own rows — the deduction upstream and the re-delivery's credit — are re-dated, never re-quantified by hand: deleting the deduction cancels the return, deleting the credit reopens it.
On an order on hold an edit that raises a row, or a delete of a minus row (a correction, a return's deduction), is refused until the order is released; lowering a row, deleting one and moving its date still go through (`checkOutputChain` in `lib/server/outputGuard.ts`).

**An empty table says where the rows are.**
The log opens on its last 3 days; when they hold no row, the table names the last day that holds one the other filters keep and offers a button that shows that day (`lastMatch` in `components/HandoverLog.tsx`), beside **Clear the filters**.

**A record counts on the factory day it is typed, with no shift** (`lib/domain/recordingSlot.ts`, tested; `lib/server/recordingSlot.ts`): the plant records by the day.
Every write made "now" goes through that one rule — a Plan Tracker cell, a Floor page's line, a merged row, a return and its re-delivery, both lines, Delivered too — so a figure and its take-back typed in the same minute land on the same day, and the record is filed under the weekly plan of the day it counts on.
A record that names its own day (a machine card, the assistant's dated row) counts on that day, with no shift (`datedSlot`).
The recording windows that once moved a morning's records to the night shift of the working day before are gone, with their card under Admin → Settings (and the Settings page, which held nothing else); `Settings.recordWindows` and `Settings.nightRecordUntil` stay in the table, read by nothing.
The older rows keep the shift they were recorded with (`HandoverEntry.shift`, S9 day | S11 night); the log no longer shows or sets it.
Delivered rows (both lines) are edited and deleted here like any other row, under the same chain guard; the Delivered rows once entered from the transfer notes are ordinary rows now.
A closing (a painting, the core's shot blast) has its row on the Close-out log (feature 7): an edit or a delete here takes its pieces off that row, and a row marked Done keeps them, said in the notice after the save.
