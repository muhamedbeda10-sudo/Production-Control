# B — Business-logic audit (Production-Control, dev 7491bd0)

Lens: manufacturing-systems-architect (production-control, capacity, KPI references). Read-only audit; nothing in the repo was changed.
Method: read the code paths, then ran the real engine (`lib/tracking/engine.js`, VER `2026-12-10 B17`) and the app wrappers (`lib/tracking/oldTracker.ts`, `intake.ts`, `planUpload.ts`) on the shipped inputs `data/tracking/sheet-final-2026-12-09.json.gz` (1,158 Log rows, 141 attendance rows, TX 136 / MB 6 / LV 27 orders) with scratch scripts in `/tmp/claude-0/s/901067772154/scratchpad/` (`t2`..`t14`).
`Engine.gs` itself (the rule source the engine is copied from) is not in the repo and its working copy (`/mnt/project-files/...`) is not reachable from here, so engine rules were judged against the decision rows, not against Engine.gs.

Severity: Critical = wrong production figures for many orders or data loss; High = a screen or KPI the factory acts on is wrong or disconnected; Medium = wrong in a realistic scenario; Low = edge case or latent.

---

## Findings

### LOG-1 — High — Duplicate-paper check flags legitimate lines and misses real re-reads
- **Where:** `lib/tracking/intake.ts:346-361` (`LOG_KEY = 7`: date, shift, stage, machine, FG, part, qty), used by `app/api/report/read/route.ts:146` and `app/report/intakeActions.ts:68-72`.
- **What is wrong:** the identity of a production line leaves out Parts #, MO and BOM. Two different lines of one paper that share machine, FG, part and qty (parts form: part 1 = 8 pcs, part 2 = 8 pcs; or the same qty for two MOs) are flagged "already recorded". The only way past is "record them anyway", which switches the guard off for every flagged row in the batch, including a real duplicate. The reverse also holds: the same paper read twice with one figure read differently (8 vs 9) is not caught.
- **Scenario:** Bodor 1, Day, FG-12006 Core, part # 1 = 8 and part # 2 = 8 on one laser paper. The review marks row 2 as a duplicate. The supervisor deletes it (Core part 2 under-counted, the core units never complete) or ticks "record anyway". If the batch also holds a real duplicate, that one gets in too and the pieces count twice.
- **Evidence:** reproduced. `alreadyIn` on [part 1 qty 8, part 2 qty 8, whole Core for PF01/MO/47000 qty 8] gives `[false, true, true]`; a re-read with qty 9 gives `false`. In the sheet's own Log, 74 groups of rows share this key while differing in Parts # / MO / BOM: about 6 % of all rows would have been flagged.
- **Recommendation:** add Parts #, MO and BOM to the key, and keep the paper's file hash as a separate "same file again" check. Make "record anyway" per row, not per batch.

### LOG-2 — High — Closing, Capacity, Material and the Machine plan still read the deleted old order and ledger tables
- **Where:** `lib/server/capacity.ts:43` (measured man-hours from `deptDayHours`), `:82` and `:122-124` (`masterOrder` and `handoverEntry` for orders and done); `lib/server/loads.ts:23,53`; `lib/server/closeout.ts:48,61,149-150`; `lib/server/closeoutClosings.ts:38`; `lib/server/moMaterial.ts` (`masterOrder`); `lib/server/cutPlan.ts:206,345`.
- **What is wrong:** since 09-12 the orders are the engine's plan rows and production is the engine's Log (`TrackRow`). The old `masterOrder` and `handoverEntry` rows were deleted, and typed attendance (D218) goes to `TrackRow att`, not `deptDayHours`. These screens are still in the menu and show figures computed from empty or frozen tables. That breaks the "every figure is the engine's" rule (CLAUDE.md) and the "one count" promise.
- **Scenario:** a planner opens Capacity to promise a date. TR orders loaded = none (`masterOrder` is empty), so the bottleneck shows an idle plant. Labour capacity uses man-hours measured from `deptDayHours`, which stopped on 09-12 and then falls back to headcount × shift hours. Closing cannot resolve an MO or BOM for its ledger IDs.
- **Evidence:** confirmed by reading. D213 says Material, Closing and Machine plan are "to be fed from the sheet's numbers on an approved plan". Capacity is not named there.
- **Recommendation:** until each screen is moved onto `engineTracker()` / `TrackRow`, show a "not fed since 09-12" banner or hide it. Feed Capacity's demand from `engineTracker().tr/lv` (remaining = required − done per stage) and its measured hours from `TrackRow att`.

### LOG-3 — Medium — Attendance can be counted twice
- **Where:** engine `attSection` sums every attendance row of a department, day and shift (`lib/tracking/engine.js:1486-1499`); the same in the Dashboard's `raw.att` (`:2071-2074`). Paper intake adds rows (`appendAppRows`, `lib/server/tracking.ts:61-79`), while typed attendance replaces them (`saveTypedAttendance`, `:87-120`).
- **What is wrong:** the "one row per department, day and shift" rule is enforced only for typed attendance. A paper row for a key that already exists is blocked only by the batch-wide "record them anyway" switch (LOG-1). Once ticked, the engine adds both rows.
- **Scenario:** Welding USS/LV Night 08-12 is recorded from the xlsx (25 present). The same sheet is photographed and read again, with "record anyway" ticked for another row. LV present on the Dashboard goes 91 → 116, absent 4 → 7, and man-hours and Shifts double for that department.
- **Evidence:** reproduced (`t11.mjs`). Dashboard `att.LV`: `[91,4]` → `[116,7]`.
- **Recommendation:** make paper attendance go through the same replace-by-key path as typed attendance (`saveTypedAttendance`), with the audit row. Never let two rows of one key co-exist.

### LOG-4 — Medium — An undated night paper is recorded on the wrong day (a night that has not happened yet)
- **Where:** `components/report/ReportIntake.tsx:113` (the day defaults to today), `lib/tracking/intake.ts:186` ("When the paper shows no date use ${dayISO}"), `:214-217` (`dateOf` fallback), `logIssues` / `attIssues` (`:291-293`) only block dates after today.
- **What is wrong:** the rule is "date = the day the shift started". At the usual reading time (the morning after), "today" is the wrong default for a night paper. Nothing blocks Night + today before the night shift has started.
- **Scenario:** the night shift runs 09-12 19:00 → 10-12 07:00. Its paper has no date and is read at 07:30 on 10-12. It is recorded as Night of 10-12, so 09-12 Night shows as a paper gap. The 10-12 report and Dashboard carry a night's output before that night happened. "Finished in the shift" units (D106) and the day's achieved-vs-target move by a day.
- **Evidence:** confirmed by reading.
- **Recommendation:** when the read shift is Night and the paper has no date, default to the factory day before when the factory clock is before the night start (e.g. 19:00). Block Night + today before that hour. Show the chosen date as an explicit warning.

### LOG-5 — Medium — Trace's paper timeline does not add up to the Plan Tracker's numbers
- **Where:** `lib/server/tracking.ts:422-428` (`engineLogOf`: only Log rows whose MO cell equals the MO, or whose BOM cell equals the BOM); `lib/server/trace.ts:145`; `lib/server/lvTrace.ts:57`.
- **What is wrong:** the engine places most rows by FG or BOM (oldest open order first, capped at qty, spill to the next order). Trace lists only the rows that name the MO, including rows the engine moved away to another order. It omits every row the engine placed on the MO without naming it. A BOM trace omits FG-only rows (452 of 1,158 Log rows carry only an FG).
- **Scenario:** a supervisor opens Trace for PF01/MO/47764 to see why its Tank shows 12 welded. The timeline shows no paper, or papers whose pieces actually went to another MO.
- **Evidence:** measured (`t13.ts`). Of 107 TX MOs with progress, 85 have no Log row naming them; 27 BOMs have no row naming the BOM. Part of that progress is opening balance, but the mismatch is systemic.
- **Recommendation:** build the Trace timeline from the engine's own allocation (the Details tab `det` / `detailsTab`, which lists every Log row placed on an MO with the quantity placed). Mark rows that named the MO but were moved.

### LOG-6 — Medium — TX Delivered, Finished and Completed are frozen with no MTR since 09-12
- **Where:** TX status = every component's Delivery cell ≥ qty (`engine.js:1027-1043`, `statusCells` = the Delivery columns); `o.BF` Completed for TX = `minifs(Delivery,'Y') >= AS` (`:1237`); `trTrackerRows` `status: Finished → closed` (`oldTracker.ts:114`). Delivery comes only from `inp.mtr`.
- **What is wrong:** the MTR tab stops at 09-12 (CLAUDE.md: the daily MTR pull is not built yet). No TX order can become Finished or Completed. "Hide finished" never hides a newly finished TX order, Dashboard "Completed / Open" counts drift, and the Weekly "delivered" stage stays at its 09-12 value. Achievement (D221) is unaffected (delivery is not a making stage), so screens disagree with each other: Achv 100 % while the order is still open.
- **Evidence:** confirmed by reading. Known data gap per CLAUDE.md, listed because of its effect on status KPIs.
- **Recommendation:** until the MTR pull ships, label TX Delivered / Finished as "MTR to 09-12". Alternatively, add an interim status "Made (all painted)" so open-order lists are not inflated.

### LOG-7 — Medium — Shot blasting (SHB) on the TR Plan Tracker is an app-side estimate that can break the stage chain and silently drops pieces
- **Where:** `lib/tracking/oldTracker.ts:58-81` (`shotBlastOf`), used for SHB and, through `items[].shp`, for the Weekly view's CF finish (`engineWeekly.ts:41-44`) and Trace's "ShotBlast" sets.
- **What is wrong:**
  - (a) The placement is capped at order qty but not at what is welded. SHB can exceed Weld, breaking welded ≥ shot blasted.
  - (b) What cannot be placed (order Finished, FG not in plan, row not ✓) disappears with no "not placed" mark, unlike the engine's other stages.
  - (c) Rows with FG only are spread over every model of that FG.
- **Scenario / evidence:** reproduced (`t12.ts`). PF01/MO/49028-004 Cable Box shows weld 4 / SHB 6, and PF01/MO/47920 Tank weld 0 / SHB 1. Arrester Bracket: 73 shot-blasted on the papers, 49 placed. Cable Box: 70 recorded, 62 placed.
- **Recommendation:** cap SHB at the order's welded figure for the component. Report the unplaced SHB quantity, as the engine does for other stages. Longer term, move SHB into Engine.gs (one engine).

### LOG-8 — Medium — Two Confirms of the same papers can both be recorded
- **Where:** `app/report/intakeActions.ts:57-75`. The duplicate check (`alreadyIn` on `trackingInputs()`) runs before and outside `appendAppRows`, whose advisory lock (`lib/server/tracking.ts:64-66`) only serialises row numbers.
- **What is wrong:** two people (or two tabs) confirming the same paper at the same time both pass the check, then both append.
- **Scenario:** a supervisor and Beda both read the 08-12 laser paper and press Confirm within seconds. Every line counts twice, and Done / units finished jump.
- **Evidence:** confirmed by reading. The UI disables the button only within one tab.
- **Recommendation:** run `alreadyIn` inside the `appendAppRows` transaction, after `pg_advisory_xact_lock`, against the rows in the database. Or add a unique key per file hash plus line.

### LOG-9 — Low — Impossible calendar dates are moved to another day silently
- **Where:** `lib/tracking/views.ts:178-183` (`serialOf` uses `Date.UTC` without a calendar check); `lib/tracking/intake.ts:214-217` (`dateOf` accepts anything `Date.parse` takes); `typedAttIssue` (`:330`) only checks `serialOf(...) === null`.
- **What is wrong:** a misread "2026-11-31" or "2026-02-30" passes validation and is stored as 01-12 or 02-03.
- **Evidence:** reproduced: `Date.parse("2026-02-30")` = 2 Mar in V8, and `serialOf` rolls over the same way.
- **Recommendation:** use `parseISODate` / `calendarDate` (`lib/domain/dates.ts:44-58`), which already reject these.

### LOG-10 — Low — Dashboard LV line only counts products named exactly USS or PSS
- **Where:** `engine.js:2032` (`LN3`: LV panels = `['USS','PSS']`), with `o.line` = the LV plan's Product column (`engine.js:203`, `PLAN.LV.line = 3`).
- **What is wrong:** an LV order whose product is written otherwise (e.g. LSS, which the README names, or "USS-2") shows on the LV Plan Tracker but is left out of the Dashboard's Planned / Done / Achievement and the done-per-stage tiles.
- **Evidence:** confirmed by reading. Today's data has only USS and PSS, so it is latent.
- **Recommendation:** in Engine.gs, take every LV-plan order onto the LV line. Or warn on a product outside the list.

### LOG-11 — Low — Engine mutates its shared `PLAN` constant per run
- **Where:** `engine.js:194-195` (`P.totRow`, `P.lastData` written on the module-level `PLAN`); read back by `oldTracker.ts:34-37` (`ENG.PLAN[line].lastData`) after the run.
- **What is wrong:** the tracker rows use the `lastData` of whichever `computeAll` ran last, not of their own run. A plan review (`reviewTxPlan`, extra TX rows) or another input set interleaving between a run and its `trTrackerRows` / `lvTrackerRows` changes the loop bound. Harmless with today's inputs (TX has no TOT row and MB/LV are the same in every run), but a latent wrong-rows bug.
- **Evidence:** confirmed by reading.
- **Recommendation:** return `lastData` in the run's output (`out.plans[tab]`) and read it from there.

### LOG-12 — Low — Old recording actions are still callable and write to a ledger nothing reads
- **Where:** `app/tracker/photoActions.ts` (`savePhotoOutput`, still bundled through `components/MasterTrackerTable.tsx:44`), `app/worklist/actions.ts`, `app/lv/actions.ts`, `app/handover/actions.ts`. These are "use server" exports that write `handoverEntry` (`recordingSlot`, `stageSlot`, `outputGuard`).
- **What is wrong:** the screens are gone (D210, D213), but the actions remain reachable server endpoints. A record made through them (old client, script, assistant) is accepted, and then the Plan Tracker ignores it while Capacity and Closing read it (LOG-2). The old rule also files a night record on the day it is typed (`lib/domain/recordingSlot.ts:24-27`), not the shift's start day as the engine does.
- **Evidence:** confirmed by reading.
- **Recommendation:** remove or hard-disable the old write actions. Keep their tables read-only.

### LOG-13 — Low — A plan revision of an MO carried in two months touches only the newer row
- **Where:** `lib/tracking/planUpload.ts:127-128` (the MO → row map keeps the last row of an MO), `:143-144` (a different month means "otherMonth", nothing changes).
- **What is wrong:** if an MO sits in Nov and Dec (D215 allows an order in more than one plan month), uploading the Nov revision lists it under "kept under another month" and does not change the Nov row. The review shows this, so it is not silent, but the change cannot be made by file.
- **Evidence:** confirmed by reading. Today's TX list has no MO in two months (`t3.mjs`).
- **Recommendation:** key the map by MO + month.

---

## TR / LV consistency (owner's rule: every feature on both lines)

| Feature | TR | LV / MB | Note |
|---|---|---|---|
| Plan orders: monthly file + one order by hand (D219, D220) | yes | **no** | "not yet" in D219/D220; LV/MB plans change only by a sheet reload |
| Plan Tracker Weekly view | yes (`engineWeekly`) | **no** (`app/tracker/page.tsx:73` returns before the weekly branch) | the engine has no LV/MB weekly plan; CLAUDE.md still says "TR / LV, monthly + weekly" |
| Delayed rule | weekly sheet in force (D122) | plan month end (D118) | approved difference; a TX MO not in the weekly sheet is never Delayed |
| "Finished/closed" (Hide finished) | every component delivered (MTR) | painted complete (`oldTracker.ts:160`) | different meaning on the same filter; TX frozen, see LOG-6 |
| Delivered column | MTR | none | by design (no LV delivery stage) |
| SHB column | app estimate (LOG-7) | n/a | |
| 🧱 material marks | yes | no (`tracker/page.tsx` LV branch) | |
| Box/part average (D221) | n/a | yes (`mbBoxAverage`) | checked OK |

## KPI computed in more than one place

- **Achievement:** engine `compAch` → `o.BG` (MO); line = `BGq / AS` (engine `planLines`, used by the Dashboard); group = `groupAchievement` (`lib/domain/achievement.ts`); line total = `trackerSummary.ts:173`. All are qty-weighted means of `o.BG`, so they agree.
  - The old `masterTracker.ts:113` / `lvTracker.ts:82` still compute `complete / planQty`. They are reached only as fallbacks (Trace when the engine fails, `floor3d`) and would show the pre-D221 measure if hit.
- **Done / complete:** engine `o.AW` is used by the tracker, Dashboard and Trace (same).
  - Capacity and Closing use `handoverEntry` (LOG-2): different.
- **Attendance man-hours:** Shifts uses `attendanceHours(present, overtime, Settings hours)`. The engine's Daily Report shows heads only. Consistent inputs, no conflict found.

## Checked and OK

- No NaN, Infinity or "undefined" anywhere in the engine output: every recorded day × 3 shifts on the shipped inputs (`t2.mjs`). Division by zero is guarded (`o.AS === 0` → `''` for BF / BG / BH; `req ? … : ''` on the Dashboard; `planned > 0` in `dashView`; `m.required <= 0` skipped in `groupAchievement`).
- Achievement is capped per stage at 100 % (`Math.min(1, c.Y / o.AS)`). On the real data no TR or LV row has achievement > 1 or < 0, no stage figure > required, and no complete > required (`t6.ts`).
- D221: TX skips Bending (bending = cutting), Core Frame and Fins end at Welding, Delivery is excluded, Mono Frame / Drain Valve are excluded. Only those two have no per-unit figure (`t7.mjs`).
  - LV/MB box average is never "complete" while a part is short (`mbBoxAverage` guard). Checked on every box at every stage (`t6.ts`).
- TX plan file upload is idempotent (re-uploading the 12-2026 Rev_2.0 file after applying it: 0 added, 0 changed, `t10.ts`). Whole-number / non-negative / BoM / duplicate-MO checks hold. Typed order 0-9999 whole. Confirm is refused when the inputs changed since the review (`saveTxPlan` re-checks `importedAt` under the lock). Writes are in one transaction with audit rows.
- Typed attendance: one row per department, day and shift (replace-by-key), whole numbers 0-999, no future day, in one transaction with audit rows.
- Factory day = Africa/Cairo everywhere it matters (`factoryDayISO`, `pastDayOr`, the intake's future-date block, Weekly "today"). No server-local `getHours` / `getDate` in tracking code. Engine dates are whole serial days (TZ- and DST-free). Weekend mask Friday is the same in the engine (Lists W2 `0000100`) and Capacity (`isFridayISO`).
- Night shift ordering: the engine's slot = day × 2 + Night, so the night of D sits between Day D and Day D+1.
- Capacity: machine capacity × availability and rate-based unit minutes cancel (no double-counted loss). Bottleneck = highest utilisation; no-capacity resources are reported.
- Cache: one copy per process, invalidated on every write (`importedAt`); a load overtaken by a newer write is dropped.

## Not verified (access)

- Engine.gs (the rule source) is not in the repo: `planner/85_Production_Tracking_Sheet` holds only CSVs, and the working copy path is unreachable. The "verbatim copy" claim and future rule changes cannot be reviewed in a PR. Recommend committing Engine.gs (and Report.gs) under `planner/85_Production_Tracking_Sheet/apps-script/`.
- Live database state (`TrackRow` app rows since 09-12) was not inspected: a cloud session cannot reach it.
