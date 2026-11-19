# Shift log

**Shift log** (`/shifts`) — the supervisors' page, one day at a time: every worker registered in a section (Tools → Production Workers), narrowed to a line, a section or a search.
On top, the **last 30 days** at a glance, one cell a day: green when every department with people recorded, amber when some did, red when none did, grey on a Friday or a holiday with nothing recorded — a cell opens its day.
Under it, the page's one bar: the line, the day (‹ › or typed), the section, then the attendance's Record / Day-Night board switch, its search and the 📅 **Recorded days** popup.
Its two views — Daily attendance and Machine stops — are the Shifts tab's places in the green bar (`?view=`), the day and line kept.
What a shift is worth (Shift hours) is set with Tools → Production Workers.
Each worker gets ONE choice that says whether he came and on which shift — ☀ **Day** (07:00–16:00), 🌙 **Night** (19:00–04:00) or ✕ **Absent** — plus optional overtime (day 16:00–19:00, night 04:00–07:00 the next morning) and a note.
Both shifts default to 8 net base hours plus 3 optional OT hours.
The overtime saved is the period Settings names, to the hundredth of an hour (2.25 h is a period), and a day recorded under an earlier period keeps the figures already on its rows when it is re-saved.
A worker with no record for the day is **not set** (never silently present or absent).
Record **one department at a time**: choose its tab and save as soon as everyone in that department is set, even when the other departments are still unfinished.
**Save & next department** saves then advances; the department tabs show recording progress.
Switching departments and a successful save preserve other departments' drafts. "Set … not set to Usual / Day / Night / Absent" fills the rest in one click, keeping anyone on vacation absent.
**Usual shifts**: every worker has the shift he usually works — days or nights (`Worker.usualShift`, days unless set; migration `20261117064500_worker_usual_shift` put the night crew of the plant's employees sheet on nights and added the one press operator of that sheet who was not on the list).
**Usual** sets each not-set worker to his own usual shift, so a day is one click and then only the exceptions: a swap for one day is picked on that day's row and changes that day alone.
The usual shift is never recorded by itself — a day still has no record until the supervisor saves it — and it carries a dot on the worker's Day or Night choice.
The ☀🌙 **Usual shifts** popup (the shift log's bar, and Tools → Production Workers) lists the people by section with a Day / Night choice each, a ⇄ that swaps a whole section's crews when they change over, a search, and one Save for everything changed.
Changing a usual shift needs `workers.manage` (`setUsualShifts`): the popup's button shows in the shift log's bar only to someone who keeps the workers list, and a supervisor without it records the day's own shift, as before.
A worker's own popup on the workers list has the same field, and the list marks the ones usually on nights with a moon.
The figures on top — day shift, night shift, overtime, absent, not set — are also the list's filters, beside the man-hours against the capacity.
The **Day / Night board** lists the two shifts' people side by side by department, with the absent under them; it is what Ctrl+P prints, and its Excel comes from the assistant.
**Save [department]** (pinned to the bottom of the screen) writes every worker in that department, including those hidden by search, section or attendance filters, and re-sums its man-hours into the figure the calibration and the plan's capacity check read (Admin → Standard Times shows it read-only).
The capacity check (Plan Tracker) and the assistant's what-ifs price the plan's promises the same way (`owedPlanQtys`): one order's pieces once however often a line is repeated, the in-house share only (outsourced and N/A components owe no hours), the pace over the full days elapsed, and a stage set to 0 h/day as over capacity rather than unset.
Undo and Clear also affect only the chosen department.
The **Day / Night board** still covers the whole selected line/factory for print and export.
**Recorded days** is a table of day/night attendance, absences, man-hours and machine-stop counts for every recorded date.
Use From/To filters, pagination or **All days**; check individual rows, a page or all matching dates across pages for bulk deletion.
Each row opens attendance or stops for editing; the date field also opens older dates.
Delete day (or Delete selected) removes attendance, notes, stops and daily hour totals in one transaction for the confirmed dates and departments, requiring recording permission for all of them.
Production output and worker profiles are retained.
Recording needs `shifts.<dept>`; viewing is free, and the save action itself refuses a worker still not set, and a row under a department the worker is not registered in (a worker moved or retired since keeps the rows already recorded).
The assistant's `record_shift_day` follows the same rule: workers it is not told about are refused, not guessed, unless the person says what the `rest` of them get (day, night, absent, or `usual` — each on his usual shift) — an automation that records shifts has to say it in its instruction.
The assistant reads each worker's usual shift with the day (`get_shift_day`) and sets it with `add_worker` / `update_worker`.
The vacation rule applies to today only: the workers list keeps when a vacation ends, not when it began.
**Work centres**: a Fabrication worker is booked to the centre he was on — laser / punch, bending or fin folding — his section's by default (Channels book to bending), changed on the row when he moved that day, so each centre's man-hours can be set against what it produced.
**Machine stops** (a view of the shift log, from the Shifts menu in the green bar): choose start/end clock times and the app computes duration to the minute.
**To is optional while unresolved**: save only From, then use **Resolve** later to enter the actual end time and date.
Open incidents remain visible on subsequent days with elapsed duration.
**Still open** clears a previously guessed end.
Notes can be updated while it stays open.
A dated repair can span multiple days; daily losses and available machine hours count only its actual overlap with each factory day (up to now while open).
Previously recorded rows without an explicit end date keep their original start-day booking; a timed stop recorded through the assistant carries its end date too (the next day when it crosses midnight) and is refused while its end is still to come.
Open rows store `isOpen=true`, no end and `hours=0` as a marker; loaders calculate live elapsed hours, so that marker must never be reported as zero downtime.
A clock end earlier than the start automatically suggests the next date; adjust **End date** when needed.
Choose **Other equipment** to type an unlisted asset's name and department (and work centre for Fabrication); it is logged without creating a schedulable machine.
The table, the editor and the assistant's sheet keep the range.
Timed stops cannot overlap on the same asset, including across midnight; older duration-only rows retain their hours and can be corrected without inventing times.
Why — one of the plant's codes (`lib/domain/downtime.ts`: breakdown mechanical / electrical, no material, no operator, no drawing or program, setup, quality, power or air, planned maintenance, other) with an optional note; each stop can be corrected in place (hours, cause and note) or deleted on its own.
Recording needs the machine's department's `shifts.<dept>`.
The assistant records and deletes them too (`record_machine_stop`, `delete_machine_stop`), never guessing a reason.
**Hours a piece, by work centre** (Admin → Standard Times, admin): the hours ONE piece of each item takes at each centre — laser / punch, bending, fin folding, welding, shot blast, painting — typed by hand per KVA class.
An empty cell keeps the estimate (the stage's hours split over the centres the item routes through); a typed figure replaces it in the standard-hours engine itself (`lib/domain/stdEngine.ts`), so every earned hour, efficiency, calibration, load and capacity figure in the app is priced with it — and an item the timings sheet never priced (AR, MB) gets hours at last.
The assistant sets them with `set_centre_hours`.
The three Fabrication centres come pre-typed for every class from the plant's manpower sheet (laser 1.99 h, bending 2.45 h, fin folding 4.1 h a 500 kVA transformer, spread over the components and the classes in the estimate's proportions; migration `20261025180000`), set by "Manpower plan sheet" — clear a cell to fall back to the estimate.
There is no figure per machine: every machine is priced and planned with the standard time of the centre it belongs to (the "Times per Machine" screen was removed; its old figures stay in the database, unread).
**Shift hours** (Shifts → Shift hours, admin): what the day shift, the night shift and each shift's overtime are worth.
Every man-hour the app counts is measured with them — the shift log's day, a machine's crew, the figure the standard times are calibrated against — so a new roster is a setting, not a code change.
A day already recorded keeps the shift it was recorded under and is re-counted with the new hours.
Which shift a production record counts on by the time it is typed is not set here: it is the recording windows' (Admin → Settings, see [Daily log](02-daily-log.md)).
**Machines & lines** (Tools → Machines, `machines.manage`): the plant's machines by department — code, name, work centre (every laser and punch is "Cutting"; bending, fins, tubes, roll blank; a paint line or shot-blast cabinet is a "Line"), hours a day, retire / bring back — seeded from the fabrication list.
The plant's ten-odd **bending presses are one machine** (`BND-1`) for now: one queue, one load.
Hours a day are seeded from the capacity sheet's own crews (laser 15 + bending 8 + fin folding 10 people on the 11-hour shift → 15 h a machine, 88 for bending, 110 for fins; 22 a shot-blast cabinet, 159.5 a paint line), so fabrication totals the 363 man-hours a day the sheet states.
Editing a figure keeps it.
The panels' welding department is no longer on the shift log (`ROSTER_DEPTS`): its stage left the app (migration `20261118120000_drop_lv_welding`), the workers registered in that section alone were made inactive, and the days already recorded for it stay in the tables, unread.
Its section (Welding USS/LV) stays for the names on old records and hand-outs, offered to nobody new (`isRetiredSection` in `lib/domain/workerSections.ts`).
