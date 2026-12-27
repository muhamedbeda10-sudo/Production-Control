# Checklist: what the redo must not lose

What Beda asked for since December that a new page must still do, by page. A box is ticked when the new page was seen doing it. The full list, a row per ask with its date and its proof, is kept with the project's files, not here.

## Every page
- [x] The three lines apart, one shape for the line switch
- [x] The day in the address; an older day shows that day's own run and never changes by itself
- [x] Column heads stay in sight, sort and filter; widths, order and hidden columns stay on the account
- [x] Full names of parts
- [x] A figure says how it is worked out
- [x] Back returns to the rows as they were
- [x] Light and dark, laptop and phone, no sideways scroll of the page
- [x] Side panel for details, dialog for a decision

## Orders
- [x] Opens on the late orders of the three lines by who to call, each once, with the part numbers that hold it
- [x] One reason for a group, orders taken out of it, and what will be done in one line
- [x] What will be late, what Area 2 has to take, what is finished and not closed, the rest by station, each folded under what it adds up to
- [x] A type of any line picked from one list
- [x] By station: what is ready there, the late first
- [x] By order: groups by station, BoM, week, due day; late, will be late, no reason; status, plan month, week, closed orders
- [x] The part an order waits for, named
- [x] One reason for several orders, from the fixed list
- [x] Delay record: every note of an order kept
- [x] Print and Excel of each view
- [ ] How long a row has waited at its station

## Plans
- [x] Where each line's month ends at this pace, what it needs a working day and what it makes
- [x] What was added, corrected and cancelled in each plan, with the day and the file; other months still open named
- [x] What is left by type, a line at a time; each type opens its orders
- [x] The working days of queue at each station, by its slowest component, as a map of the stations; what has too few papers named apart
- [x] Late orders at the end of each recorded day of the month
- [x] The week: how much of its sheet, rows left from earlier weeks, days that passed open; day by day with one search box, finished rows folded; one cell a component (what is left and where it waits), its stations on a press, the whole table under All stations
- [x] The week in work: the day each line is likely to leave beside the sheet's, and what of it fits by the week's end, with the station that is full
- [x] A pasted list beside a plan: only there, only here, different; the differences copied; nothing changed by it
- [x] Print or Excel of each view

## One order
- [x] Opens for an order and for a BoM, with no search box on it
- [x] What is left by stage and part; expected finish of each component beside its due day
- [x] Papers, plan rows, parts map, closing rows, handover, history

## Records
- [x] The photo opens beside the rows, upright, its rows marked; wheel zoom, turn, download
- [x] Press opens, double press edits, right press for the rest, several rows together, keys
- [x] Back opens a list where it was left; rows typed stay when another view is looked at; a fix typed asks before it is left
- [x] Rows typed, pasted from Excel, duplicated, undone; what the reader missed added to the open paper
- [x] Production, Attendance and Stops worked the same way; plain rows only, no sums of departments
- [x] Missing papers, odd quantity, off the week's plan, extra marked; day reviewed
- [x] A row not counted is coloured, with no column for it
- [x] Where a paper's pieces went
- [ ] The name question answered in the row, kept for the papers after it
- [x] Opened by two readers who did not build it (24-12: code, security, use, look; also One order and Orders); their findings mended and tried again

## Today
- [x] A paper owed is named by machine and shift, answered in its place, taken back with Undo
- [x] The rows that need an answer, the shifts with no attendance, the work on no order: each count equals the list it opens
- [x] Every machine beside its usual day, day and night, with its stops and what it made outside; a press opens its days and rows
- [x] What the day added up to by department; no share where nothing came in
- [x] Work on no order over a week or a month, by kind
- [x] The rows, the papers, the people and the stops one press away, their old addresses kept

## Orders: what is worked on, what is finished
- [x] Working now: every piece of the day's papers on its order, or said to be on none and why
- [x] Finished: which kind of finished is said; the newest first

## The handover (inside Orders)
- [x] Closest to finished first, and why orders are late with counts, on Orders, By order
- [x] Painted and not on the MTR, the late first, with Copy
- [x] To log: all together or the ticked, its counts read first, taken back with Undo
- [x] The closing log whole: ERP number in its cell, closed with Undo, cancelled with its reason, edited, deleted, rows of one closing together, notes
- [x] Closed on the ERP by component against the days before, and by day
- [x] The MTR's rows and its readings; rows gone or voided shown and not counted
- [x] One closed on the ERP by mistake opens again from "Closed, row by row"; Undo gives back each row's former state
- [x] The rows behind "waiting for a part" open beside the page, each piece once
- [x] Print on every view of Handover
- [x] Opened by a reader who did not build it (24-12: code, security, use, look); the findings mended and tried again

## Report and Setup
- [ ] The sheet and its Excel identical by cells
- [ ] "Before you send it" beside the sheet
- [ ] Parts maps as a tree, gaps, factory settings, forms, users, change history

## Before each release
- [ ] `npm run compare:pages` says identical
- [ ] Every report opened on the trial copy by its **live** definition (`get_reports` with its slug, never the seeded one): as it opens, on a day (`?day=`) and over a period (`?from=&to=`), the Production report first (109 broke every report over a period: the copy's own was by day)
- [ ] Nothing in the release PR stands as "not tried": a page or a control nobody opened keeps it on `dev`
- [ ] Number lock and screen lock on the live inputs
- [ ] Full tests, types, lint, build; one review on the release PR
- [ ] Live version read and each new page opened
