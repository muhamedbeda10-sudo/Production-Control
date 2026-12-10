# Changelog

What reached production (`master`), newest first. Each merge of `dev` into `master` moves the **Unreleased** items into a dated section with its commit; the PRs, issues and ADRs say more. Older history: `git log`.

## Unreleased (on `dev`)

### Added
- LV panels' and meter boxes' monthly plans on the LV Plan Tracker (Plan orders): the planning department's Sub-Station file into the LV plan, the Meter Box file into the MB plan (DMB / SMB only; CT MB and Remote MB left out and listed), or one order by hand; reviewed before Confirm like the TX file. New rights `lv.plans` and `mb.plans`, held by nobody at first (#243).
- Parts maps (#268): the Parts Map (engine input `pmap`) has a writer again. Plan orders › Parts maps (and every TX plan review) lists the transformer BoMs with no map — their Parts # papers were counted as pieces, never as units, with nothing on screen saying why — and seeds a BoM's map from the planner's cutting library (each cut part on the Form TX line its name has on the other BoMs), reviewed, then saved under the tracking lock with Change history; right `plans.import`. A "No parts map" mark on the Plan Tracker's order row and on Trace. The rule (ADR 0015) is unchanged; LV panels and meter boxes use their line's generic map lines.
- Plan orders: when a plan file (Transformers, Sub-Station or Meter Box) is refused because its layout changed, "Let the AI find the columns" asks the AI which column holds each field; the map is shown, then the app reads the file with it into the usual review and Confirm. The AI reads no figure (ADR 0028, #248).
- Shifts: "No production" per department shift, beside the typed attendance (TR, LV and MB departments of the expected-papers list). A tick writes the engine's Zero Papers row (the line left blank: every line of the department), so Paper gaps counts the paper as a zero paper instead of missing it for ever; an untick voids it (never deleted). Audited, under the tracking lock, with the right typing that department's attendance needs; refused for a shift that has not started and for a department with production rows on the shift (#269).
- Log: the "No production" ticks of Shifts are listed with the day's attendance (department shift, "No production", who ticked it and when; an untick struck through with who and when), counted in Attendance and Voided rows only, filtered by line and shift; History opens their Change history. Ticked and unticked on Shifts only (#335).
- Log › Day summary: a department shift ticked "No production" shows on its department's card ("Night · No production"), follows the Shift pick, and is counted in the subtitle (#338).
- Change history (#289, AUD-1): every change now names who made it in every area. The plant's tables (places, work centres, machine crews), cutting plans and part cuts logged no person; the workers list, the assistant's settings and each person's AI allowance, a cutting plan's lines brought in again and a weekly plan's orders replaced by its import were not logged at all. Each change shows its reason (a void's or a fix's reason, the file an import came from, a day deleted on Shifts) and its line (TR, LV, MB); the search also finds a reason. The assistant's settings and allowances are the owner's to read; the API key is logged by name only. A test now holds the audited tables to the migrations, and lists every table left out with why (`NOT_AUDITED`, may only shrink).
- Feature flags: Admin → Feature flags (the owner's) turns a part of the app on for the owner, chosen accounts or everyone, with a note, kept in Change history; each flag is registered with its issue, and a rollout with its end day (ADR 0031, #290).

### Fixed
- Planner: a plan is refused at accept when another plan of the same week (same weekly file and sheet) is already accepted, or when the backlog changed since it was built (a plan was accepted or actual cuts came in after it): it says to build again, so no part is planned twice. The assistant's accept card asks the planner first and is not offered then (ADR 0030, #254).
- Planner: a plan built mid-week no longer re-plans the days the accepted plan still has to cut. It takes only what that plan owes for its past days; the running plan keeps the rest and its later cuts still count. Every cutting paper for an MO now counts against the planner's backlog, also outside a plan's window, shared out oldest plan first (ADR 0032, #255).
- Planner: a plan build puts work only on the machines active in Plant setup: a Bodor switched off gets no nest (the other Bodor takes the day), a Hegstar or Saw part goes to the other one when its own is off, and the release check (item 3) fails on any row on a machine that is off, so such a plan cannot be released; a machine with no plan code there (the Saw today) is noted only. A failed read of Plant setup stops the build; with Production Control not connected, or no plan codes yet, every machine is used as before (#256, ADR 0033).
- Planner and Machine plan: a plan line with no MO (the planner writes "-") is counted under its own BOM, not under one "-" order shared by every model, so one model's cuts no longer close another model's units. The planner's dates are Cairo time: a plan built between midnight and 02:00 no longer prints the day before (#258).
- Planner, weekly plan: an order row whose BOM is not a library model id (a US05 unit) is listed as not in the library instead of dropped unseen; a remark with several balances plans each of them, with a warning; a repeated MO keeps every row's remark on Orders. New plan → "Week" takes a chosen week's plan from Production Control (blank = the newest) (#257).

### Changed
- The last native dates and lists on the kit (#286): the change history filters its period with the shared date slicer (quick picks, the strip from the history's first day); Workers' vacation day, Read papers' day and shift, the weekly plan import's sheet and first oven day, a plan order's product and the slicer's own day box are the kit's `DateInput` / `Select`. No native date input or list is left outside the kit, and both are now ESLint errors.
- Type and colour tokens everywhere (#286): no `text-[Npx]` is left; the type scale gains `--fs-read` (15 px, text to read: the assistant's answers, the sign-in form); the heat cells' text is `--viz-on`; the report's Excel button is the kit's `Button` with its error in the bad tone; the sign-in picture and the web manifest keep their literal colours as assets; the browser's `confirm()` is now an ESLint error (`guard/ui-done`, its ratchet is at 0).
- Capacity on the shared UI kit (#286): its form fields and lists are the kit's `Input` / `DateInput` / `Select`, its tables (item output, order finish days, a route's steps) sit in the table frame, a step's and a scenario's edit / delete are the kit's icon buttons; type and corner tokens. TR, LV and MB as before (the box shop's items are LV's, ADR 0026).
- Material, Machine plan and Trace on the shared UI kit (#286): Machine plan's tables and the drawing & nesting history and material-for-this-qty popups sit in the table frame with the kit's row height and head; Trace's table heads leave their look to the kit; the drawing & nesting form and the material popup use the kit's `DateInput` / `Input` / `Select`; type and corner tokens.
- Dashboard, Closing and Shifts on the shared UI kit (#286): Shifts' Recorded days filter their period with the shared date slicer (quick picks, each recorded day dotted) instead of two date boxes; form dates are the kit's `DateInput`, form lists its `Select`; the Dashboard's tables in the table frame and its empty notes the kit's; type sizes and corners from the tokens.
- Plan Tracker on the shared UI kit (#286): a BOM's group of MOs opens from the keyboard too (its chevron is a button that says open or folded, UI2-9; TR, LV and MB); the weekly view's empty states and the LV / MB weekly note are the kit's; type sizes and the frame's corner come from the tokens. An empty list's "Clear the filters" is one kit button everywhere (TableEmpty onClear).
- Log on the shared UI kit (#286): its tables in the table frame (pinned header, enlarge), the kit's empty states, buttons and icon buttons; a fix's day is the kit's `DateInput`; a void's Confirm is the filled red of a commit. A table inside a popup section grows with the popup's own scroll (one scroll, every popup).
- Read papers, Confirm, the Log fix and Shifts take their stages and departments from the engine (#347): the stages from its one list (every stage a paper records, Pressing and the meter-box welding steps included, in the order the work goes), the departments that the engine counts attendance for (a Lists department with no area is no longer offered). The frozen Lists' stage column is no longer read. No figure changes.
- A machine stop or a department's day deleted on Shifts, and a per-unit material figure cleared, now keep their old values in the change history (Admin › Change history), as Closing rows already did; no recorded row is deleted without a trace (#341).
- Filters are in the address on the Plan Tracker (TR, LV + MB, monthly and weekly), the Log and Material: a link or a figure opens the list already filtered and drawn once, Back undoes the last pick, and the Plan Tracker, Orders and Material reopen on their last filters, each line and view on its own; the Log keeps its filters when the day changes (#285).
- Where the engine placed each Log row is read by name (`result.logChecks[].placements` / `byUnits`) by Trace, the Log, the Machine plan's cutting ticks, the TX shot blasting and the paper review, instead of parsing its Placed text or reading `logIJ` (#277). The number, screen and Excel locks are unchanged.
- Definition of done: a PR template, issue templates (bug, feature, rule change; each asks about the three lines) and `npm run check:premerge` (types, lint, tests with the guards and the engine budget, AI evaluations; the planner suites when `planner/` changed). CI on master runs the same script (#279).
- Guards for the database and the tests: a destructive migration needs `-- approved-destructive: #<issue>`; `createdAt` / `onDelete` / naming in the schema; no hard delete of recorded factory data; every ADR named by a test (ADR 0015 and ADR 0026 rule tests added, TR / LV / MB) or marked as having no rule; the engine's time on the fixture within 1.3x its baseline (#281).
- One copy of each rule the screens shared with the engine (#276): Achievement / Remaining's fallback (`achievementOr`, `remainingOr`), man-hours (`manHours`), a meter box's pieces a box (`lib/domain/rules/meterBoxPieces.ts`, which the engine reads), the paper stage to plan stage map (`planStageOf`), the weekly plan's week in force (`weeksInForce`) and the MO key. The number, screen and Excel locks are unchanged. Left for a RULE PR after #206: the Weekly view's balance rule still differs from the engine's (one rule moves that screen), and night-shift man-hours on `nightOvertimeH` (#293).
- One line picker everywhere (#283): `LinePicker` takes the place of the line switch and of the Shifts and Log pickers, lists TR · LV · MB from the one list of lines (Shifts: the two shops), and shows each line's icon in its own colour. The lines' colours are shared tokens (`--line-*`, used by the Dashboard too), and the type scale and radii are Tailwind utilities (`text-label`, `rounded-card`…).
- Guards: ratchet tests in `tests/guards/` (layer boundaries, UI kit, naming, formatting) keep today's count of each old pattern per file and fail when new code adds one; ESLint warns on the same patterns (`guard/ui-syntax`, layer imports) so the old code still passes (#280).
- UI kit: one `Button` / `IconButton` (variant, size, busy), `Input` / `Select` / `Field` for forms, and a `Popover` (`usePopover`, `useDismiss`: a press outside or Escape closes it, Escape gives the focus back) in place of the hand-made ones in the account menu, "More filters" and the period picker; `useConfirm` / `useAsk` live in `components/dialogs.tsx`; a row's Delete has one quiet-red style (#284).
- Reading files with the AI (Read papers, the weekly plan, a plan file's columns) is the flag "AI reads files" instead of `AI_IMPORTS=1` on the server; it starts on for everyone (#290).
- Standards: eleven short rule files in `docs/` (architecture, design system, naming, formatting, permissions, audit log, errors, performance, database, testing, feature flags), each naming the check that enforces it; CLAUDE.md points to them and every glossary term has its Arabic word (#278).
- Database: the three foreign keys left without an index (AI feedback's account, an inbox item's sender, a cutting plan's replacement) get one, and a test fails on any new one; a BOM prep mark may be on the meter boxes (MB) too (#292).
- Three lines instead of two: TR, LV (USS + PSS) and MB (ADR 0026), on every screen (#252): the line switch is TR · LV · MB (Plan Tracker, Orders); meter boxes have their own Plan Tracker screen (it opens for whoever sees the LV one), Trace, Closing line, Log filter, Dashboard links, assistant answers and Capacity simulation pick; the family filter on the LV Plan Tracker is gone (old links open the MB line). New rights `mb.closeout` and `mb.prep`, held by nobody at first. Closings already made on meter box orders move from LV to MB. Attendance, Capacity items and machines stay per shop (transformers; LV panels & meter boxes); Material and Machine plan say they hold transformers only.
- Decisions are ADRs (`docs/adr/`), plans and work are GitHub Issues, terms are in `GLOSSARY.md`; the decision log and handoff files are gone (ADR 0001).
- A weekly plan imported on Orders now reaches the engine: the same import writes the week's rows the Delayed list, the Plan Tracker's Weekly view and Capacity read, so they move to the new week from its Saturday (until now they stayed on week 49). Re-importing a week replaces its rows (the old ones voided and kept). After this deploy, import week 50 again on Orders (ADR 0029, #253).
- Excel files are read and written with ExcelJS alone: the `xlsx` library (SheetJS, installed from its own CDN) is gone, so `npm ci` needs only the npm registry. Uploads take `.xlsx` / `.xlsm` (and `.csv` on the report's papers); an old `.xls` gets a note on how to save it as `.xlsx` (#240).
- The assistant's production report needs the Dashboard, and a line's figures, Delayed MOs, machine logs and departments only reach whom sees that line's Plan Tracker; its material tools open by the Material tab or the 🧱 (not by the Plan Tracker alone), and the 🧱's own reads and writes follow the same check (#270).

### Fixed
- Every text field looks like one: inputs with no type and time fields (Plant, Workers, Users, Capacity, Closing edit and notes, Downtime, Plan orders by hand) get the border, focus ring and phone height; ESLint refuses an input without a type; an iPhone no longer zooms into the 13 px filter fields (#282).
- The app's own dialog asks before a delete in Admin (accounts, workers, places, work centres), before removing an inbox item and before "Sign out everywhere", in place of the browser's grey box; the commit button of a dangerous dialog is a filled red. The new-account and reset password fields are marked `new-password`, so a browser no longer fills in the admin's own password. Enter while an Arabic or other input method is still composing no longer submits (search, notes, filters, tables). The phone's bar follows the app's light or dark choice, and the page runs under an iPhone's notch with its edges kept clear (#284).
- Closing: the cutover's starting point is frozen once (from the rows recorded before 09-12), so a late paper or MTR line dated before the cutover waits to be closed instead of hiding in "before"; an order's component is keyed by its plan month too (the same MO in two months is two closings). New tables `ClosingCutover`, `ClosingCutoverRun` and column `CloseoutEntry.orderMonth` (additive) (#275).
- Read papers: a date the AI reads that is not a day (2026-11-31, 08-12-2026) no longer lands the paper on the picked day; the row shows "date not readable" and waits for its day to be picked (#264).
- Dashboard: the Delayed MOs heading shows every delayed MO (the tiles' figure), and says "the 60 oldest listed" when the list is cut (#274).
- A meter box whose product names neither DMB nor SMB counts three hinge covers and two glass holders a box on the Plan Tracker, as the engine counts its papers (its box stages are no longer shown short); Capacity lists it as left out with the reason, and its parts pill says why it has no kind (#273).
- Typed attendance on Shifts voids the rows it replaces (a paper's included) instead of deleting them: the Log shows them struck through and can put one back; a clear voids too (#259).
- Putting voided rows back on the Log checks them as a Confirm of Read papers does: a row whose line, or whose paper, was recorded again while it was voided is flagged, and is put back only with its own tick (#260).
- A fix on the Log meets the rules of Read papers: the stage and lists picked from Read papers' lists, a whole quantity above 0 (an empty one is no longer saved as 0), a part, a machine on Cutting; a fix that makes a duplicate of another live line is flagged and saved only with its own tick. The fix is a real form (Enter reviews, then confirms) (#261).
- The Plan Tracker, Closing, Trace and the Log count the MTR's deliveries after the newest paper day (a Friday's deliveries were left out until the next paper): the to-date run goes to the MTR's last day, never after today. The MTR note says so when the figures shown stop before the MTR's last day (the Dashboard's picked day) (#262).
- An MTR row the hourly sync changes in place keeps its old cells in Change history (who: MTR sync, the columns that changed) (#263).
- The report's Excel file is built one at a time (a second day waits for the first), each day's file kept for the next ask (#263).
- One plan order typed by hand: an MO that sits in two plan months is changed in the month picked (the form asks which), never in its first month; the same on the LV and MB plans (#263).
- Read papers' key (`report.record`) can be ticked on Users & Permissions (every admin starts ticked, by migration); recording follows the Plan Tracker, not the Dashboard, and a production row is recorded only on a line whose Plan Tracker the person sees. The kept papers open only to whom sees the Log or records papers, a BOM's drawing & nesting history only to whom sees that line's Plan Tracker, and a test holds every gate's key to the catalogue (#271).
- One access matrix (ADR 0034): an action is its screen, its key and its lines, and one check, `can`, answers for it. The 🧱's actions, the drawing & nesting mark, Read papers and its reading route, the papers kept and the assistant's material and production-report tools use it first; a write needs its screen as well as its key; a refusal is 401 / 403 with a code. A ratchet keeps new entry points on it (#272).

### Removed
- Repo clutter: the old VBA modules and workbook (`reference/`), the planner's Parts Map sheet CSVs (`planner/85_Production_Tracking_Sheet/`) and an unused logo.
- The old typed-recording code nothing calls any more (the close-out bridge, the chain guards, the fill-order spread, the old tracker loaders; #239).
- The local run (`start-local.bat`, `stop-local.bat`, `docker-compose.yml`) and the planner's PC launchers: the app and the planner run on the server only (#239).
- The planner's legacy scheduler (`sched_mode = legacy`, #239).
- 28 database tables nothing used (the old assistant's reports, stores and jobs, the automations, the Floor's layouts and reminders, the production desk's lines, the worklists' layers…) and the columns that pointed at them (#241). **Take a database backup before this deploy: the drop cannot be undone.**

## 2026-12-10 (`f4e3178`; planner hotfix `4d1ae2c`)

### Added
- The numbers engine is typed app code: screens, the assistant and the Excel report read its result by name, held by the number, screen and Excel locks (H5 S2-S7, ADR 0003).
- Trace explains each figure from the engine and lists each TX shot-blast paper on its order.
- Paper rights, sign-in throttling, session limits; new accounts start with no screens (ADR 0009).
- The LV weekly view; screens readable by keyboard and screen reader (axe: 0 issues on the 22 main screens, light and dark).

### Changed
- Closing, Capacity, Material and Machine plan read the engine.
- The Orders page imports the weekly delivery plan only.

### Removed
- Removed features' leftover code and texts; the daily report workbook reader and the old CLI scripts.

### Fixed
- Planner: the nesting pool workers get the parent's nesting switches, so the planner image builds again (`4d1ae2c`, #231 / #233; live once Coolify redeploys `atc-planner`).

## 2026-12-10 (`d3a7070`)

### Added
- The Log page: every recorded row and paper, with fix, void and put back (ADR 0007).
- The hourly MTR sync from the MTR sheet (ADR 0008).
- The engine as typed app code under a number lock (H5 S0-S1).

## 2026-12-10 (`3c1df58`)

### Changed
- Achievement counts every making stage (ADR 0017).
- Every filter is the one shared dropdown.

### Removed
- The sheet-style `/report/<view>` pages; old addresses open the Dashboard.
