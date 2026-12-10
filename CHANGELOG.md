# Changelog

What reached production (`master`), newest first. Each merge of `dev` into `master` moves the **Unreleased** items into a dated section with its commit; the PRs, issues and ADRs say more. Older history: `git log`.

## Unreleased (on `dev`)

### Added
- LV panels' and meter boxes' monthly plans on the LV Plan Tracker (Plan orders): the planning department's Sub-Station file into the LV plan, the Meter Box file into the MB plan (DMB / SMB only; CT MB and Remote MB left out and listed), or one order by hand; reviewed before Confirm like the TX file. New rights `lv.plans` and `mb.plans`, held by nobody at first (#243).
- Plan orders: when a plan file (Transformers, Sub-Station or Meter Box) is refused because its layout changed, "Let the AI find the columns" asks the AI which column holds each field; the map is shown, then the app reads the file with it into the usual review and Confirm. The AI reads no figure (ADR 0028, #248).

### Changed
- UI kit: one `Button` / `IconButton` (variant, size, busy), `Input` / `Select` / `Field` for forms, and a `Popover` (`usePopover`, `useDismiss`: a press outside or Escape closes it, Escape gives the focus back) in place of the hand-made ones in the account menu, "More filters" and the period picker; `useConfirm` / `useAsk` live in `components/dialogs.tsx`; a row's Delete has one quiet-red style (#284).
- Database: the three foreign keys left without an index (AI feedback's account, an inbox item's sender, a cutting plan's replacement) get one, and a test fails on any new one; a BOM prep mark may be on the meter boxes (MB) too (#292).
- Three lines instead of two: TR, LV (USS + PSS) and MB (ADR 0026); the rule and the glossary say so, the screens follow in their own issue.
- Decisions are ADRs (`docs/adr/`), plans and work are GitHub Issues, terms are in `GLOSSARY.md`; the decision log and handoff files are gone (ADR 0001).
- Excel files are read and written with ExcelJS alone: the `xlsx` library (SheetJS, installed from its own CDN) is gone, so `npm ci` needs only the npm registry. Uploads take `.xlsx` / `.xlsm` (and `.csv` on the report's papers); an old `.xls` gets a note on how to save it as `.xlsx` (#240).

### Fixed
- Every text field looks like one: inputs with no type and time fields (Plant, Workers, Users, Capacity, Closing edit and notes, Downtime, Plan orders by hand) get the border, focus ring and phone height; ESLint refuses an input without a type; an iPhone no longer zooms into the 13 px filter fields (#282).
- The app's own dialog asks before a delete in Admin (accounts, workers, places, work centres), before removing an inbox item and before "Sign out everywhere", in place of the browser's grey box; the commit button of a dangerous dialog is a filled red. The new-account and reset password fields are marked `new-password`, so a browser offers a fresh one instead of filling the admin's own. Enter while an Arabic or other input method is still composing no longer submits (search, notes, filters, tables). The phone's bar follows the app's light or dark choice, and the page runs under an iPhone's notch with its edges kept clear (#284).
- Typed attendance on Shifts voids the rows it replaces (a paper's included) instead of deleting them: the Log shows them struck through and can put one back; a clear voids too (#259).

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
