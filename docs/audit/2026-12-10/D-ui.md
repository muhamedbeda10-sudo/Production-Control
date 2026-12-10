# D — UI/UX audit (static code reading)

Repo: /home/user/Production-Control @ 7491bd0 (dev). Read-only. Lens: the CLAUDE.md / README UI rules, plus the a11y-enforcer skill (scanner `a11y_scan.py`, `contrast.py`, WCAG 2.2 AA checks for behaviour). Live screenshots are the lead's; everything here is file:line evidence.

Scanner run (`a11y_scan.py components app`): 111 "errors". After reading each: the 80 `form-label` hits are almost all false positives (inputs wrapped in a `<label>` through `Field` helpers: components/primitives.tsx:135, app/admin/plant/PlantManager.tsx:39, app/admin/workers/WorkersManager.tsx:77, components/report/PlanUpload.tsx:84). The click-on-div hits are mostly legitimate patterns (stopPropagation on cells, combobox rows driven by `aria-activedescendant`, a decorative splash). Real issues are listed below; false positives are not.

Contrast computed with the skill's `contrast.py` (WCAG 2.2). Text tokens pass AA in both themes (light: foreground 16.2:1, muted 5.4-6.3:1 on every surface, brand-ink 6.1:1, white on brand-fill 4.9:1, all status fg/bg pairs 5.3-8.2:1; dark: foreground 14.0:1, muted 4.6-7.8:1, brand-ink 7.2:1, status pairs 5.9-8.3:1, white on brand-fill 4.95:1). Failures are on non-text boundaries and a few one-off text colours (UI-17, UI-18).

Severity: High = breaks a stated rule or blocks/misleads the main users (floor supervisors on phones/tablets) in the main flow; Medium = real WCAG AA failure or clear friction/perf cost; Low = polish, consistency, cleanup.

---

## 1. Rule compliance

### UI-1 — High — LV has no weekly Plan Tracker
- Evidence: app/tracker/page.tsx:73-110 (the LV branch returns `LvTrackerTable` and ignores `?view=weekly`); `PlanViewToggle` only appears in components/MasterTrackerTable.tsx:674 and components/WeeklyPlanTrackerTable.tsx:162, never in components/LvTrackerTable.tsx. The weekly view is TR-only (app/tracker/page.tsx:112-133, "the weekly delivery schedule is the transformers'"), and so is the Orders Registry weekly view (app/orders/page.tsx:30-31).
- Problem: CLAUDE.md states the menu item as "Plan Tracker (TR / LV, monthly + weekly)" and the standing rule is both lines on every screen. LV supervisors get no week-by-week screen and no Monthly/Weekly switch at all; switching line on the weekly TR view (`LineSwitch`, components/LineSwitch.tsx:31 uses the path only) drops `view=weekly`, so coming back to TR loses the weekly view.
- Who: LV / meter-box supervisors and planners.
- Recommendation: build the LV/MB weekly view on the engine's LV weekly data (or, if the sheet has no LV weekly plan, show the toggle on LV with a clear "No LV weekly plan" empty state and record the exception in the decision log). Keep `view` when switching line.

### UI-2 — High — The UI still tells people to record on pages that were removed (Floor, worklists, Daily log)
- Evidence:
  - Every TR stage cell's tooltip ends with `floorRecordedWords(dept)` = "recorded on Floor → Welding" (lib/domain/constants.ts:122; used at components/MasterTrackerTable.tsx:1037 and :1177).
  - Priority star: `aria-label="Priority order — shown on top of every dept worklist"` (components/MasterTrackerTable.tsx:1305); LV: "first on the panels' Floor pages" (components/LvTrackerTable.tsx:460, :481, :549).
  - Closing page, visible hints: "Mark Done … the row moves to the Daily log" (components/CloseoutClient.tsx:259), "leave for the Daily log once they are ticked Done" (:746), "A row already closed … is on the Daily log" (:752), "stays in the daily log" (:389, :520), "Written by the closings recorded in the daily log" (:556); page sub "a closed row moves to the Daily log" (app/closeout/page.tsx:50, screen-reader `h1`).
  - Fill-order dialog: "Recording on {mo} anyway notes it in the Daily log" (components/useFillOrderGuard.tsx:24); LooseOutputBanner "spread them onto their MOs from the Daily log" (components/LooseOutputBanner.tsx:42); OrderEditModal mentions Daily log records and worklists (components/OrderEditModal.tsx:110, :199, :214); ImportGuardNote "pieces on the Daily log" (components/ImportGuardNote.tsx:46).
- Problem: D210/D213 removed the Daily log, Floor and worklists; recording is Read papers only. The tooltips and hints point to screens that now redirect to /tracker (next.config.ts redirects).
- Who: supervisors and office staff hunting for a "Floor → Welding" or "Daily log" page that does not exist; trust in the screen drops.
- Recommendation: change `floorRecordedWords` to "recorded from the papers (Read papers)"; rewrite the Closing hints to say where a closed row now shows (the Closed dashboard); drop "worklist"/"Floor pages" from the priority labels; sweep the strings with `grep -rn "Daily log\|worklist\|Floor" components app`.

### UI-3 — Medium — The AI assistant and floor reminders still hand out links to removed pages
- Evidence: lib/server/ai/tools/floorReads.ts:99 and :145 (links "… worklist" → `/worklist/<dept>`), :193 and :228 ("3D Floor" → `/floor`); the assistant still loads `WORKLIST_TOOLS` and `FLOOR_READ_TOOLS` (lib/server/ai/tools/index.ts:10-11, :39) and the `FLOOR_GUIDE` (lib/server/ai/guides/index.ts:3, :14). Floor reminders sent to the inbox say "Record it on [Floor → LV Bending](/worklist/bending?line=LV)" (lib/domain/floorReminder.ts:96-100, lib/server/floorReminders.ts:288-297).
- Problem: a chat answer or an inbox message offers "3D Floor" / "Welding worklist" links that silently land on the Plan Tracker.
- Who: anyone using the assistant or receiving reminders.
- Recommendation: retire the worklist/floor AI tools and guide (or rewrite their links to the Plan Tracker filtered / Trace), and point reminder links at the Plan Tracker for the line.

### UI-4 — Medium — Dashboard figures that do not open the rows behind them
- Evidence: app/dashboard/page.tsx:89-92 — the "Pieces {done}" tiles have no `href`; :153-156 "Pieces per stage" bars have no `href`. "Done per stage" cells all link to `tracker(s.line, "all")` (:107) and every "Component progress" cell links to the same `tracker(h.line, "all")` (:162, :171), so the stage or component clicked is lost. "Achievement" (:73) opens the same unfiltered list as "Planned".
- Problem: the rule "every figure opens an old-app screen" holds only nominally: the screen opened does not show the figure's rows.
- Who: the owner and planners drilling from the Dashboard.
- Recommendation: pass the stage/component to the tracker (its Dept filter and component fold are already address-driven through `useFiltersFromAddress`), and link the Pieces tiles to Trace or the Plan Tracker on the report day.

### UI-5 — Low — Menu does not match the stated menu
- Evidence: lib/domain/appNav.ts:107-121 puts Orders (admin-only) and Capacity under the Planning section; the Planning library/database sit under Administration (:177-180). CLAUDE.md lists Capacity as a top-level item and no Orders page.
- Problem: documentation and app disagree; one of them is wrong.
- Recommendation: decide which one holds and update CLAUDE.md or `appNav`. Stale types remain: `SectionId` still includes `"floor"` and `NavIcon` includes `floor | floor3d | laser | welding | shotblast | painting | delivered` (lib/domain/appNav.ts:16-22).

### Filters: compliance is good (not a finding)
`FilterSelect` is used in every filter bar checked (Plan Tracker TR/LV/weekly, Closing, Material, Shifts, Dashboard, Machine plan, Change history, Orders). The raw `<select>` elements found (33) are form fields, not filters. The exceptions are the date period dropdown (components/DateSlicer.tsx:197-231), which is its own hover menu, and the line/view switches, which are icon segments (UI-15, UI-24).

### UI-7 — Low — Material is transformer-only and never says so
- Evidence: `MATERIAL_LINE = "TR"` (lib/domain/lines.ts:70, :76); lib/server/moMaterial.ts:95 reads TR orders only; app/material/page.tsx has no line switch or note.
- Problem: under the both-lines rule an LV user cannot tell whether LV material is missing or not applicable.
- Recommendation: add a one-line note ("Transformers only: LV panels have no material entries") or an LV state.

---

## 2. States

### UI-8 — Medium — Machine plan "Remove" runs without confirmation
- Evidence: app/cutplan/MachinePlan.tsx:115-118 (`onClick={() => run(() => removePlan(...))}`), whereas comparable deletes confirm (components/ShiftDowntime.tsx:116, components/ShiftHistory.tsx:68, app/capacity/SimulationPanel.tsx:113, components/MaterialLogClient.tsx:155).
- Problem: one click takes the accepted plan off every machine (lines reopen). A mis-tap on a tablet is easy: it is a red button beside "Match machines".
- Recommendation: route it through `useConfirm` with the plan name and line count.

### UI-9 — Medium — Invalid fields are marked by a red border only
- Evidence: 12 sites use `border-bad-fg` / `dm-ctl-warn` as the only error mark (e.g. components/report/ReportIntake.tsx:69, :347 "machine required at Cutting", components/PhotoOutputReader.tsx:361, :402); only 2 `aria-invalid` and 4 `aria-describedby` exist in the whole UI.
- Problem: WCAG 1.4.1 and 3.3.1. Colour-blind users and screen readers get no signal on the main recording flow (Read papers review).
- Recommendation: add `aria-invalid` and a short text reason linked with `aria-describedby`. The row-level Check cell already has the text, so link to it.

### UI-10 — Low — Inline errors that are not announced
- Evidence: components/CloseoutNotes.tsx:64, :116, :198; components/CloseoutClient.tsx:187, :279; components/CloseoutAction.tsx:33; components/ShiftHoursForm.tsx:68; components/useTabData.tsx:54. All render `text-bad-fg` text without `role="alert"`/`status` (compare `Note` in components/primitives.tsx:145, which has it).
- Recommendation: reuse `Note`, or add `role="alert"`.

### UI-11 — Low — Closing notes save on blur
- Evidence: components/CloseoutNotes.tsx:32 (`onBlur={() => { if (!disabled) onSubmit(); }}`).
- Problem: on a phone, tapping elsewhere (or the keyboard closing) commits a half-typed note; Escape is the only cancel.
- Recommendation: save on Enter or on an explicit tick; on blur keep the draft or ask.

### UI-12 — Low — Only a root error boundary, no not-found page
- Evidence: app/error.tsx and app/loading.tsx are the only boundary files; there is no `not-found.tsx` anywhere under app/.
- Problem: a bad address shows Next's default 404 outside the app's look. One failing widget (e.g. the engine on the Dashboard) replaces the whole page rather than its section.
- Recommendation: add app/not-found.tsx in the app's style; consider segment `error.tsx` for /tracker and /dashboard so the filter bar and line switch survive a data error.

### UI-13 — Low — State of tabs and toggles shown by colour or class only
- Evidence: Read papers "Production / Attendance" tabs (components/report/ReportIntake.tsx:325-326) only toggle class `on`, with no `aria-pressed`/`aria-selected`.
- Recommendation: add `aria-pressed`, as `PlanViewToggle` does.

---

## 3. Accessibility

### UI-14 — Medium — The one filter control is announced wrongly by screen readers
- Evidence: components/HoverSelect.tsx:111-125. The trigger is a plain `<button>` carrying `aria-haspopup="listbox"`, `aria-expanded` and `aria-activedescendant`. ARIA does not support `aria-activedescendant` on role button, so arrowing through the options announces nothing. There is no type-ahead (:76-90), so long lists (weeks, months, BOM families) need many key presses.
- Problem: every filter in the app (`FilterSelect`, components/FilterControls.tsx:183-224) uses it.
- Recommendation: use the APG "select-only combobox" pattern (`role="combobox"` on the trigger) and add first-letter type-ahead.

### UI-15 — Medium — Icon-only switches for line, plan view and departments
- Evidence: line switch components/LineSwitch.tsx:31-35 (TR/LV told apart by icon, name only in `title`); Shifts line segment components/ShiftsLineFilter.tsx:32-40; Monthly/Weekly components/PlanViewToggle.tsx:32-55; department `IconToggle`s on the weekly tracker (components/WeeklyPlanTrackerTable.tsx:166-171, components/FilterControls.tsx:245-272).
- Problem: on a phone or tablet (no hover) the names never show, so a supervisor must guess which icon is TR and which is LV, or monthly versus weekly. Screen readers are fine (`aria-label`).
- Recommendation: show a short text ("TR"/"LV", "Month"/"Week") beside or under the icon, at least on `(hover: none)`.

### UI-16 — Medium — Touch targets below size on the controls supervisors use most
- Evidence: the filter chip's clear ✕ is 18×18 and overlaps the trigger (app/globals.css:1693-1697, WCAG 2.5.8 fail); `.chip-toggle` is 26px high (:1470), `.chip-icon` 28px (:1478), `.icon-btn` 26px (:772-776), `.hs-option` about 29px (:1663). The coarse-pointer rule enlarges only native `input`/`select`/`.btn` to 42px (:887-893), so the HoverSelect trigger (a `<button>.ctl`, 30px, :1468) stays small. On phones a filter bar mixes 42px selects with 30px filters.
- Who: shop-floor supervisors on phones and tablets, often with gloves.
- Recommendation: in `@media (pointer: coarse)` give `.hs-trigger`, `.hs-option`, `.chip-toggle`, `.seg-icon`, `.icon-btn` and `.filter-chip-x` a minimum of 40-44px, or at least 24px plus spacing for the ✕.

### UI-17 — Medium — Control boundaries fail non-text contrast in both themes
- Evidence: every input, select and filter trigger is drawn with `border: 1px solid var(--border-strong)` (app/globals.css:624-634). `--border-strong` #c8ced7 on #ffffff = 1.58:1 (light); #434c58 on #1a1f26 = 1.90:1 (dark). WCAG 1.4.11 needs 3:1 for a boundary that identifies a control. The checkbox (muted border) passes.
- Who: older users and sunlight or glare on the floor: the fields are hard to see.
- Recommendation: give `.ctl`/inputs a border near `--muted` (≥ 3:1: light #8a94a3 is about 3.0:1 on white; dark #6b7584 is about 3.2:1), or add a fill difference. Keep `--border-strong` for table rules.

### UI-18 — Low — One-off text colours under AA
- Evidence: Dashboard LV line name in `--viz-2` #2a78d6 used as text (app/dashboard/page.tsx:27, :67, :105, :124): 4.42:1 on white, 4.01:1 on the page background (light). The delayed-MO link uses `text-brand` (app/dashboard/page.tsx:188): in dark #1f9660 on #1a1f26 = 4.41:1 (globals.css says `--brand` is "never text"). `--prod-1` Tank chip, white on #2a78d6 = 4.42:1 (app/globals.css:90).
- Recommendation: use `--brand-ink` for the link, and a darker ink (e.g. `--info-fg`) for the LV label text, keeping viz-2 for swatches.

### UI-19 — Medium — Row actions on the trackers have no keyboard or visible way in
- Evidence: the TR/LV/weekly row menus open only on `onContextMenu` (components/MasterTrackerTable.tsx:849, :1298; components/LvTrackerTable.tsx:560, :816; components/WeeklyPlanTrackerTable.tsx:458, :503); no ⋯ button is rendered (unlike `useRowMenu` in components/DataTable.tsx:235-269). iOS gets long press from components/TouchLongPress.tsx; the only hint is a `title` "right-click for actions" (MasterTrackerTable.tsx:1299).
- Problem: keyboard users cannot reach Trace, Material or Ask AI from a row; touch users do not know a long press exists.
- Recommendation: add the `RowMenuButton` (⋯) in the MO cell, as other sheets do.

### UI-20 — Medium — AI and inbox windows: modal without a focus trap or focus return
- Evidence: components/FloatDock.tsx:100-110 sets `role="dialog"` with `aria-modal={layout !== "compact"}` (large and phone layouts), but neither FloatDock nor components/floatWindow.ts calls `trapTab` or restores focus (only Escape, floatWindow.ts ~:119). `Modal` does both (components/Modal.tsx:112-149).
- Problem: on a phone the window covers the screen, yet Tab walks into the hidden page behind it; on close, focus is lost to `<body>`.
- Recommendation: reuse `trapTab` and the before/after focus logic from Modal when the layout is not compact.

### UI-21 — Low — Context menu keyboard model
- Evidence: components/ContextMenu.tsx:96-99, :137-183. It has `role="menu"` but no ↑/↓/Home/End handling (Tab only), Tab leaves the menu open, and focus is not returned to the row or trigger on close.
- Recommendation: add arrow-key roving focus, close on Tab, and restore focus.

### UI-22 — Medium — Much information lives only in `title` tooltips
- Evidence: 675 `title=` attributes in components/ and app/ against 15 `<Tooltip>`s. Examples: why a stage is the bottleneck and the hold reason (components/MasterTrackerTable.tsx:1037, :1299); Dashboard tile sub-text truncated with the full text only in `title` (app/dashboard/page.tsx:219, :221); the Read papers off-reason (components/report/ReportIntake.tsx:236).
- Problem: native titles never show on touch and are unreliable for keyboard users and screen readers.
- Recommendation: for information that matters (hold reason, bottleneck, disabled reason), use `Tooltip` (it opens on focus and tap when `interactive`) or visible text.

### UI-23 — Low — Dialog name missing when the title is JSX
- Evidence: components/Modal.tsx:153 sets `aria-label` only when `title` is a string; components/MoMaterialPopup.tsx:406 passes JSX, so that dialog is unnamed.
- Recommendation: put an `id` on `.modal-title` and use `aria-labelledby`.

### UI-24 — Low — Date-range slider reads indexes, no skip link, hidden password toggle
- Evidence: components/DateSlicer.tsx:257-264 (`type=range` "From"/"To" without `aria-valuetext`, so a screen reader says "37" instead of a date); app/layout.tsx:96 has `<main>` but there is no skip link past the sidebar; app/login/LoginForm.tsx:56 gives the show-password button `tabIndex={-1}`.
- Recommendation: add `aria-valuetext={formatDate(...)}`, a "Skip to content" link, and drop the `tabIndex=-1`.

---

## 4. Responsive and RTL

### UI-25 — High — On tablets and phones the tracker loses its row identity when scrolled sideways
- Evidence: the sticky MO/SOI/BOM/Required columns are pinned only from 1024px up (app/globals.css:1527-1537, "on a narrower screen they would eat the whole width, so they scroll with the rest"). Column widths in components/MasterTrackerTable.tsx:76 and components/TrackerColumns.tsx:173-175. The trackers do not use `table-cards` (only 8 list tables do).
- Problem: a supervisor on a 768-1023px tablet or a phone scrolling to Painting sees numbers with no MO or BOM beside them. The Plan Tracker is the main screen and has about 30 stage columns.
- Who: floor supervisors on tablets and phones.
- Recommendation: below 1024px pin one narrow identifier (BOM or short MO, about 6-7rem) and let the rest scroll; or offer a per-row card or detail view on phones.

### UI-26 — Low — Arabic in user-typed text
- Evidence: Closing note input and display (components/CloseoutNotes.tsx:23-37, :76-80) and the downtime note (components/ShiftDowntime.tsx:173) have no `dir="auto"`, while the AI composer and inbox do (components/AiChat.tsx:538, components/InboxView.tsx:122-155). No Arabic content carries `lang="ar"` (`<html lang="en">`, app/layout.tsx:69).
- Problem: an Arabic note with MO numbers in it renders in LTR order inside a centred cell (numbers jump), and screen readers read Arabic with an English voice.
- Recommendation: `dir="auto"` on free-text inputs and their display; `lang="ar"` on the assistant's Arabic answers.

### UI-27 — Low — Two date formats and per-page number helpers
- Evidence: the Dashboard and the Orders weekly registry use the engine's `dayLabel` → "Thu 10-12-2026" (lib/tracking/views.ts:186-190; app/dashboard/page.tsx:47-56; components/WeeklyPlanRegistry.tsx:55, :69), while the rest of the app uses `formatDate` → "Thu 10 Dec" (lib/domain/format.ts:39-47). Local number helpers duplicate `formatNumber`/`formatFigure`: app/dashboard/page.tsx:26, app/cutplan/MachinePlan.tsx:27, app/capacity/parts.tsx:39, plus about 20 inline `toLocaleString("en"/"en-US")` calls. The Delayed MOs "Line" column prints the engine's line string (TX…), while the app says TR (app/dashboard/page.tsx:190).
- Problem: 10-12 reads as 12 Oct to some readers; the format.ts header promises "the app's ONE way".
- Recommendation: format the engine's serials through `formatDate` and use format.ts everywhere.

---

## 5. Consistency

### UI-28 — Low — Near-duplicate building blocks
- Evidence:
  - `PageHeader` vs `PageHead` (components/ui.tsx:14, :43; PageHeader is used once).
  - Four empty states: `EmptyState` (components/primitives.tsx:22), `TableEmpty`, `EmptyRow`, `SheetEmpty` (components/DataTable.tsx:80, :397, :407). The weekly tracker writes its own (components/WeeklyPlanTrackerTable.tsx:191) and the Dashboard its own (app/dashboard/page.tsx:39, :182).
  - Two hover dropdowns: `HoverSelect` and DateSlicer's own period menu (components/DateSlicer.tsx:197-231).
  - `ExportButton` vs `TableExport`.
  - Segmented switches written four ways: `Tabs` (primitives.tsx:59), `.seg` in ReportIntake, `LineSwitch`, `ShiftsLineFilter`.
  - KPI tiles: `Kpi` (primitives.tsx:195) vs the Dashboard's local `Tile`/`Table` (app/dashboard/page.tsx:212-237) vs `ItemCards`/`ProgressRing`.
- Recommendation: fold each family into one component when it is next touched. Start with the date menu (it should be a `FilterSelect` with quick picks, which is what D222 asks for).

### UI-29 — Low — TR vs LV wording drift
- Evidence: fold button "BOM" in TR vs "BoM" in LV (components/LvTrackerTable.tsx:750); search placeholders "MO / BOM / SOI / Customer / KVA…" (TR) vs "MO / BOM / SOI / FG / SEC…" (LV) vs "project / MO / SOI…" (weekly); LV cell `aria-label="Not welded"` (components/LvTrackerTable.tsx:397) while README says panels are no longer welded (it fits meter boxes only, but the label reads as a panel stage).
- Recommendation: one glossary spelling (BOM), one placeholder pattern.

---

## 6. Client performance

### UI-30 — Medium — Hovering a filter prefetches whole dynamic pages
- Evidence: `HoverSelect` opens on mouse pointer-enter (components/HoverSelect.tsx:100-106) and calls `onOpen`, which `router.prefetch(h, { kind: "full" })`s every option (components/useAddressFilter.ts). Dashboard "Plan month" prefetches all months (components/dashboard/DashboardBar.tsx:43-45); Shifts sections (components/ShiftsLineFilter.tsx, READY_SECTIONS 6); Week picker 4 (components/PlanViewToggle.tsx:81); Machine plan 4 (app/cutplan/MachinePlan.tsx:102); Monthly/Weekly on pointer-enter (PlanViewToggle.tsx:41).
- Problem: moving the mouse across the filter bar fires several full server renders of `force-dynamic` pages (engine runs, DB reads) that nobody asked for, on one KVM-2 VPS shared with Postgres and n8n.
- Recommendation: prefetch on an actual open (click or keyboard), cap it at 2-3, or prefetch only the likely next value.

### UI-31 — Medium — Dead features shipped in the tracker client bundles
- Evidence: app/tracker/page.tsx:164-167 passes `features` = only `tracker.prep` and `editableDepts={[]}`; LV gets `canEdit/canStatus/canPriority={false}` and `editableStages={[]}` (:96-104). Yet components/MasterTrackerTable.tsx statically imports and keeps code for `PhotoOutputReader` (460 lines, :44, rendered only when `photoDepts` is passed, :676), `OrderEditModal` (257, :35), `LooseOutputBanner` (:4), the inline cell editor and push-to-worklist modal (:471-505, :1482-1530), and server actions from the removed worklist (`@/app/worklist/actions`, :18). LvTrackerTable has the same dead edit/status/priority paths (:331, :445-488, :596).
- Problem: all of it is parsed and hydrated on every Plan Tracker load (phones included), and it keeps stale wording alive (UI-2).
- Recommendation: delete the unreachable paths, or at least `next/dynamic` the modals and readers.

### UI-32 — Medium — The trackers render every row
- Evidence: there is no `useRowLimit`/`MoreRows`/windowing in components/MasterTrackerTable.tsx (1560 lines) or LvTrackerTable (877); `filtered` and `groups` are drawn in full (:373, :430). Each row has about 6 components × 5 stages of cells, each with a computed `meterStyle` and `title` (:1037).
- Problem: with a few hundred open orders that is tens of thousands of cells; filter changes re-render the whole sheet (only the search box is debounced, components/FilterControls.tsx:95-150). Slow on mid-range phones.
- Recommendation: reuse `useRowLimit` (components/DataTable.tsx:436) as other sheets do, or virtualise rows; memoise the row component on `r`.

### UI-33 — Low — Orphan files and dependencies from removed screens
- Evidence: not imported anywhere: components/Floor3D.tsx (748), floorScene.ts, floorMovers.ts, webgl.ts, DailySheetImport.tsx (527, and DailyLines.tsx used only by it), FloorHistory.tsx, FloorMachinesList.tsx, ShiftBoard.tsx. `three` and `@types/three` remain in package.json:40, :49. The `--floor-*`/`--model-*` tokens (app/globals.css:128-170, :331-361) and the worklist tints remain. `/worklist/*` screens are still listed in lib/domain/lines.ts:77-79, and many `revalidatePath("/worklist/…", "/handover", "/floor")` calls remain (app/orders/actions.ts:38-286, app/worklist/actions.ts:56, …).
- Note: three.js is not in the client bundle today (nothing imports Floor3D); the dependency and dead source remain.
- Recommendation: delete them with the decision rows D210/D213 as the reason.

### Checked and fine
- Polling is modest and pauses when the tab is hidden: inbox every 5 min, access every 90 s (components/InboxBell.tsx:22, components/AccessRefresh.tsx:15); clocks tick at 30-60 s.
- Every table is centred by one unlayered rule (app/globals.css:572-577). It does not cover tables portalled outside `<main>`, but Modal portals into `<main>` (components/Modal.tsx:168), so popups are covered too.
- Modal: focus moves in, Tab is trapped, focus returns, and stacked dialogs are handled.
- Destructive deletes elsewhere confirm.
- Reduced-motion is respected.
- The login error uses `role="alert"`.
- `'use client'` without client features is limited to 3 small files (TopPlace, ShiftBoard (orphan), charts/labels).
