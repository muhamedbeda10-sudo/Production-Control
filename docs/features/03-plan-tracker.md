# Plan Tracker

**Plan Tracker** (`/tracker`) — the transformers' monthly sheet (one row per BOM, its MOs merged; per component its stages), the LV panels' and meter boxes' sheet (one panel or part per row), and the transformers' weekly plan day by day. Every number is the tracking engine's (`lib/tracking/engine.js` through `lib/server/tracking.ts`; the rows are built in `lib/tracking/oldTracker.ts`): Achievement counts every making stage (D221), and Done, Remaining, status and Delayed are the engine's.
**Both sheets only read.** Nothing on an order is typed on the tracker — no stage cell, no spec, no Required quantity, no Edit order, no hold or priority set by hand (D210, D213); the one mark made here is a BOM's drawing & nesting (below). The specs (KVA, Color, CRC, SFM) and Fins are the plan's; the orders come in with the plan.
**Recording is on the bar** (`barToolsFor` in `app/tracker/page.tsx`), on both lines:
- **Read papers** (`components/report/ReportIntake.tsx`, key `report.record`, admin-only until it is in the catalogue): photos of the departments' production and attendance papers; the AI reads them, the person reviews every row, and **Confirm** writes them into the engine's inputs — the one count every number here comes from. It needs the flag "AI reads files" (Admin → Feature flags, ADR 0031) and a Claude key on the server; without them the button says why.
- **Plan orders** (`components/report/PlanUpload.tsx`, key `plans.import`, the transformers only — D219, D220): the TX monthly plan file, or one order by hand, reviewed then confirmed into the plan list. The LV and meter-box plans do not come in this way yet.
The panels' sheet keeps its Press column (a meter box's Box assy and Bottom cover assy are pressed after their punch; every other row is hatched there) and its Weld column, as the sheet's MB and LV plans count it, read only. A meter box's box row and its stage cards are the average of its parts (D221).
The **Closed** (close-out) column is not shown: the old ERP closings were deleted on 09-12, so it would only read empty.
**What belongs together is framed** on both sheets (the Cascade, `casc-head` / `casc-row` in `app/globals.css` — the same look as every grouped table, see `docs/layout.md`): an opened BOM is framed in the brand colour with its MOs tinted under it, and on the panels' sheet an order opened into its parts is framed again, a few pixels in, in the info colour with its parts tinted (`row-frame`, `part-row`) — on its own or inside its BOM's frame.
The weekly view frames the same way: a project opened into its MOs sits with them in one frame in the brand colour, its MOs tinted (the same Cascade).
The transformers' sheet has no rows under an MO (its components are columns), so there the frame is the BOM's.
The weekly view reads only.
On the weekly view the **core frame has no finishing column**: it is never painted, so its columns are Req, Fab, Weld, SHB and Dlvd, and it is finished by its shot blast (`weeklyStagesFor` in `lib/domain/weeklyPlanView.ts`).
With only Painting picked in the Dept filter, the core frame shows its SHB column in its place.
**Hide finished** on the weekly view leaves out what the measured stage has finished (`filterWeeklyDays`): the rows it finished, and in the rows left the components it finished (`weeklyCellDone`) — their cells read blank, and a component no row of the day still owes loses its columns.
A project opened into its MOs hides its finished MOs the same way, and the day's totals, the component cards and each row's Done and monthly plan count only what is left on show.
It opens on **this week's plan** — the plan of the week today falls in (`currentPlanNo` in `lib/domain/findPlan.ts`: the latest plan that has begun, the one that begins soonest before any has); next week's plan, imported early, is picked from the Week list ("latest") until its own week begins.
An urgent order and an order on hold carry an icon beside their code (`RowMark` in `components/TrackerColumns.tsx`: a lightning, a pause), on the transformers' sheet and the panels' alike; the hold's reason, who held it and since when are the icon's tooltip, and a merged BOM row shows how many of its orders carry each.
An MO or a code clicked on any other screen opens here, searched for it; the Trace opens from this sheet's own links only (see [Navigation](../navigation.md)).
The trace (`components/TraceView.tsx`) counts **sets and items, never pieces added up across items**: one bar (what is traced, the search, refresh, back, the details toggle), a strip of figures in sets (Ordered · Complete · Delivered · Remaining, and Open issues when there are any), then **Progress** — a row an item and a cell a stage (Fab · Weld · Shot blast · Paint · Delivered) with a first **Sets** row: the sets through each stage, per order the least among the items it needs (`setsThrough`, `stageSets`).
Under it the records show one at a time from an icon switch — Ledger, Material, Plan orders — and a link that names one (`#material`) opens on it.
The details beside them are the order's own (BOM, SOI, KVA, rating, plan months, family), a code's orders with their complete sets, and the open issues and remarks when there are any.
The panels' trace (`components/LvTraceView.tsx`) has the same bar and strip, in panels, and one row of the panels through each stage.
Under it, the trace's **Material** shows the order's (or the code's) material by the figures per order (`TraceMoMaterial`, `partMaterialRows`): one row a part and code — the BOM's quantity for a unit as last read, the figure set now ("mixed" when the code's orders differ), the units of the recorded closings with it, what they took and that against the BOM — a chip a part with its units closed of planned, and **Material window** opening the 🧱 window to read.
Under that, only when the earlier nesting sheet carries the order, **Nesting sheet** shows the order's (or the code's) lines of the nesting sheet — the MATERIAL tab's columns as the person keeps them, with what they add up to and **Open in Material** — by its MO, its code under its SOI, or its SOI on a code no order of it carries (`traceMaterialMatch`).
The panels' trace has no Material: the LV panels consume as their BOM says and keep no material sheet.
Only for whoever may open the MATERIAL tab.
No ETA, Complete or Left columns — forecasting every order made the sheet heavy.
The sheet (both lines) opens on open orders: closed ones are sent only when **Status** is Closed or All (the table adds `?closed=1`), since they pile up month after month.

## The plan's week (both lines)

Each order carries the week of its month the plan puts it in (the monthly sheet's WEEK column — see Plan import). The monthly Plan Tracker's bar has a **Week** filter on both lines, offered once any order carries a week: a single week takes the orders planned in it **and** those spread over a range covering it (`WEEK 1-3` shows under Week 1, 2 and 3), a label such as `DEC` matches itself, and **No week** the orders with none (`planWeekMatches`, shared with the assistant's `get_tracker_summary` filter `week`). The LV sheet also shows a **Week** column (folded with Product and SEC Item behind Required's arrow); a merged BOM row lists its orders' weeks. The transformers keep their day-by-day weekly plan (the Weekly view) beside it.

## Drawing & nesting (per BOM, both lines)

A BOM's drawing and nesting are marked on the Plan Tracker — the transformers' monthly sheet and the LV sheet — once for every MO of the BOM (`lib/domain/bomPrep.ts`).
The marks run in order: **Not ready → Drawing ready (DWG, amber) → Drawing & nesting ready (DWG+NEST, green)**; nesting is never marked without its drawing, and a step back is a mark like any other.
The tag sits beside the BOM (the merged BOM row, or a lone MO's row); a click — or **Drawing & nesting…** in a row's right-click menu — opens the BOM's popup: what is ready now, a new mark with **the day it was ready** (not after today) and an optional note, and the **history**: every mark, the newest first, with who marked it and when.
Every mark is a new row of `BomPrepEvent`, never changed or deleted; the BOM's state is its newest row.
Marking needs **Drawing & nesting — mark** (`tracker.prep`) on the transformers and **LV drawing & nesting — mark** (`lv.prep`) on the panels; anyone signed in reads the tags and the history. Without the key, a BOM with no mark shows no tag.
The sheets' **Drawing** filter shows the orders whose BOM is Not ready, Drawing only, Drawing & nesting, or Nesting not ready.
The tag is read only on the weekly view.
