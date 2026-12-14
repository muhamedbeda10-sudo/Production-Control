# Shift log

> History: the per-worker shift log below and its Production workers list are gone (attendance is the papers' department counts, ADR 0042; the `Worker` table and its screen were dropped in #628 phase 4). Shift hours are set on Plant setup.

**Shift log** (`/shifts`) — the supervisors' page, one day at a time: every worker registered in a section (Administration → Plant → Workers), narrowed to a line, a section or a search.
On top, the **last 30 days** at a glance, one cell a day: green when every department with people recorded, amber when some did, red when none did, grey on a Friday with nothing recorded — a cell opens its day.
Under it, the page's one bar: the line, the day (‹ › or typed), the section, then the attendance's Record / Day-Night board switch, its search and the 📅 **Recorded days** popup.
Its two views — Attendance and Machine stops — are the switch after the page's name in the top bar (`?view=`, `lib/domain/appNav.ts`), the day, the section and the line kept.
The attendance table's **State** says per department and shift where its figures come from: from the papers, typed on Shifts, carried from an earlier day (the sheet's old rows only), or **production recorded, no attendance paper (counted 0)**, a warning in red with a note above the table; the Dashboard's *Workers present* tile counts those shifts and opens Shifts (ADR 0042, #402). Nothing is carried since 09-12.
What a shift is worth (Shift hours) is set with Administration → Plant → Workers.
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
The ☀🌙 **Usual shifts** popup (the shift log's bar, and Administration → Plant → Workers) lists the people by section with a Day / Night choice each, a ⇄ that swaps a whole section's crews when they change over, a search, and one Save for everything changed.
Changing a usual shift needs `workers.manage` (`setUsualShifts`): the popup's button shows in the shift log's bar only to someone who keeps the workers list, and a supervisor without it records the day's own shift, as before.
A worker's own popup on the workers list has the same field, and the list marks the ones usually on nights with a moon.
The figures on top — day shift, night shift, overtime, absent, not set — are also the list's filters, beside the man-hours (day and night).
The **Day / Night board** lists the two shifts' people side by side by department, with the absent under them; it is what Ctrl+P prints, and its Excel comes from the assistant.
**Save [department]** (pinned to the bottom of the screen) writes every worker in that department, including those hidden by search, section or attendance filters, and re-sums its man-hours into the department's day (`DeptDayHours`).
Undo and Clear also affect only the chosen department.
The **Day / Night board** still covers the whole selected line/factory for print and export.
**Recorded days** is a table of day/night attendance, absences, man-hours and machine-stop counts for every recorded date.
Use From/To filters, pagination or **All days**; check individual rows, a page or all matching dates across pages for bulk deletion.
Each row opens attendance or stops for editing; the date field also opens older dates.
Delete day (or Delete selected) removes attendance, notes, stops and daily hour totals in one transaction for the confirmed dates and departments, requiring recording permission for all of them.
Production output and worker profiles are retained.
Recording needs `shifts.<dept>`; viewing is free, and the save action itself refuses a worker still not set, and a row under a department the worker is not registered in (a worker moved or retired since keeps the rows already recorded).
The assistant reads each worker's usual shift with the day (`get_shift_day`).
The vacation rule applies to today only: the workers list keeps when a vacation ends, not when it began.
**Work centres**: a Fabrication worker is booked to the centre he was on — laser / punch, bending or fin folding — his section's by default (Channels book to bending), changed on the row when he moved that day, so each centre's man-hours can be set against what it produced.
**Machine stops** (a view of the shift log, on the switch after the page's name in the top bar): choose start/end clock times and the app computes duration to the minute.
**To is optional while unresolved**: save only From, then use **Resolve** later to enter the actual end time and date.
Open incidents remain visible on subsequent days with elapsed duration.
**Still open** clears a previously guessed end.
Notes can be updated while it stays open.
A dated repair can span multiple days; daily losses and available machine hours count only its actual overlap with each factory day (up to now while open).
Previously recorded rows without an explicit end date keep their original start-day booking.
Open rows store `isOpen=true`, no end and `hours=0` as a marker; loaders calculate live elapsed hours, so that marker must never be reported as zero downtime.
A clock end earlier than the start automatically suggests the next date; adjust **End date** when needed.
Choose **Other equipment** to type an unlisted asset's name and department (and work centre for Fabrication); it is logged without creating a schedulable machine.
The table, the editor and the assistant's sheet keep the range.
Timed stops cannot overlap on the same asset, including across midnight; older duration-only rows retain their hours and can be corrected without inventing times.
Why — one of the plant's codes (`lib/domain/downtime.ts`: breakdown mechanical / electrical, no material, no operator, no drawing or program, setup, quality, power or air, planned maintenance, other) with an optional note; each stop can be corrected in place (hours, cause and note) or deleted on its own.
Recording needs the machine's department's `shifts.<dept>`.
**Shift hours** (Shifts → Shift hours, admin): what the day shift, the night shift and each shift's overtime are worth.
Every man-hour the app counts is measured with them — the shift log's day, a machine's crew — so a new roster is a setting, not a code change.
A day already recorded keeps the shift it was recorded under and is re-counted with the new hours.
A production record counts on the day its paper names and carries the shift read from it (Read papers, on the Plan Tracker).
**Machines**: the plant's machines by department — code, name, work centre (every laser and punch is "Cutting"; bending, fins, tubes, roll blank; a paint line or shot-blast cabinet is a "Line") — are a fixed list (the Machines & Lines screen and the machines' settings — rules, hours a piece, hours a day — were removed on 21 Nov 2026, migration `20261121200000_drop_std_times_machine_settings`); the machine stops are recorded on it, and a stop on a retired machine is recorded as unlisted equipment.
The plant's ten-odd **bending presses are one machine** (`BND-1`).
The panels' welding department is no longer on the shift log (`ROSTER_DEPTS`): its stage left the app (migration `20261118120000_drop_lv_welding`), the workers registered in that section alone were made inactive, and the days already recorded for it stay in the tables, unread.
Its section (Welding USS/LV) stays for the names on old records and hand-outs, offered to nobody new (`isRetiredSection` in `lib/domain/workerSections.ts`).
