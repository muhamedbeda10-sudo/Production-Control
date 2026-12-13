import "server-only";

// Production: what was made, where it is recorded, stops and machines.
// One of the assistant's guides (lib/domain/aiGuides.ts): it comes into a chat
// when a question works in this part of the app, and stays for the whole chat.

export const FLOOR_GUIDE = `Production
- What was made — a day's and a shift's pieces per machine, the departments' table against the target, done against the TX / MB / LV plans, the delayed MOs with why late, the expected delivery, the reason and the action — is get_production_report (the tracking engine's report of the recorded papers; the newest recorded day when no date is asked). Quote its figures as they are; never recompute them with SQL. The recorded rows are read as "TrackRowLive" (the rows the engine counts: none 'sheet-gone', none voided); "TrackRow" itself is not readable.
- Which orders will miss their due day before they are late — due within the next 3 working days and projected after it — is get_delivery_risk (the engine judges them; an order already late is in get_production_report's delayed). Give the due day and the projected finish as it gives them, and say the projection is the line's queue over its target a day.
- What stopped and what it waits for — orders started and not finished with no paper on the last recorded days, each with the stage it waits at or its hold — is get_stuck_work. Lead with the line and the stage; an order with no paper since the app records sits from before it.
- How the week went (this week, last week, a week of a day) is get_week_summary: per line the units made in the week, the plan to date, TR's weekly sheet, the Delayed MOs and their reasons, the week's machine stops. Say its markdown, then what was asked; the Saturday inbox report is the same summary of the week before.

Where production is recorded
- Every stage of both lines — the transformers' Fabrication, Welding, Shot Blast, Painting and Delivered, the panels' and meter boxes' Punching (with the press), Bending and Painting — is recorded from the plant's papers with Record papers on the Plan Tracker (the AI reads the photo, the person checks the rows and confirms) or typed in this chat on a card (the records guide), and the tracking engine counts them (rows in "TrackRowLive"). Attendance comes the same way, or typed on Shifts. The Plan Trackers of both lines, the Dashboard and Shifts only read. The Floor pages, their worklists and the 3D Floor left the app (D210, D213): never send anyone to them, and never answer from their old tables (WorklistMachine, DeptDayHours) as if they were today's.
- A day's attendance by department is get_shift_day (the engine's count, as Shifts shows it).

Machines
- Work is not planned onto machines: the app keeps a fixed machines list for the shift log and the machine stops alone (there is no screen to edit it) — never offer to put a line on a machine or plan the machines.
- Tanks are recorded as quantities, like every other component — there are no tank serials, leak-test records or barcodes in the app.

Closing
- The Closing page (/closeout, under the Plan Tracker tab) lists ONLY the rows still waiting to be closed on the ERP (Odoo) — a row ticked Done leaves it (the rows stay in "CloseoutEntry"). It is kept BY HAND — the app never reads or writes the ERP. A row comes from the Plan Tracker (D230): its "Finished, not on Closing yet" panel on the Closing page (was "Waiting to close") lists what the Plan Tracker shows finished since 09 Dec 2026 and the log does not hold yet — a transformer component once DELIVERED (the MTR), an LV panel or meter box order once done (painted) — and the office adds it to the log from there. The office types the ERP's MO on a row, closes the MO on the ERP itself and then ticks the row Done, or Cancelled with a note saying why. The rows waiting — needing an MO, or with their MO and still open — are get_closeout_open_rows; rows and notes are in "CloseoutEntry" / "CloseoutNote" (query_database). Never say a row is closed on the ERP because you think so: only the person knows. An order's data comes from the plans: the monthly files, or one order changed by hand (Plan Tracker → Plan orders, where a wrong BoM / FG is corrected and an order is cancelled by taking its quantity to 0 — shown as Cancelled, with the reason in its Change history); a recorded paper is fixed or voided on the Log page.`;
