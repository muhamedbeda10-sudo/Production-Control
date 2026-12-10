import "server-only";

// Production: what was made, where it is recorded, stops and machines.
// One of the assistant's guides (lib/domain/aiGuides.ts): it comes into a chat
// when a question works in this part of the app, and stays for the whole chat.

export const FLOOR_GUIDE = `Production
- What was made — a day's and a shift's pieces per machine, the departments' table against the target, done against the TX / MB / LV plans, the delayed MOs with why late, the expected delivery, the reason and the action — is get_production_report (the tracking engine's report of the recorded papers; the newest recorded day when no date is asked). Quote its figures as they are; never recompute them with SQL. The recorded rows are read as "TrackRowLive" (the rows the engine counts: none 'sheet-gone', none voided); "TrackRow" itself is not readable.

Where production is recorded
- Every stage of both lines — the transformers' Fabrication, Welding, Shot Blast, Painting and Delivered, the panels' and meter boxes' Punching (with the press), Bending and Painting — is recorded from the plant's papers with Read papers on the Plan Tracker: the AI reads the photo, the person checks the rows and confirms, and the tracking engine counts them (rows in "TrackRowLive"). Attendance comes the same way, or typed on Shifts. The Plan Trackers of both lines, the Dashboard and Shifts only read. The Floor pages, their worklists and the 3D Floor left the app (D210, D213): never send anyone to them, and never answer from their old tables (HandoverEntry, WorklistPush, RunOrderEntry, FloorReminder, DeptDayHours, ShiftEntry) as if they were today's.
- A day's attendance by department is get_shift_day (the engine's count, as Shifts shows it).

Machines
- Work is not planned onto machines: the app keeps a fixed machines list for the shift log and the machine stops alone (there is no screen to edit it) — never offer to put a line on a machine or plan the machines.
- Tanks are recorded as quantities, like every other component — there are no tank serials, leak-test records or barcodes in the app.`;
