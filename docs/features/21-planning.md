# 21. Planning — the cutting-plan app inside this one

**Where:** the sidebar's first entry, **Planning** — its pages (home, New plan, Plans, What-if, Library, Database, Planning settings), the Machine plan and Capacity ([22](22-capacity.md)). Shown to the owner, and to whom the owner ticks **Planning — open the planning app** (Users & Permissions → Planning).

## What it is
The planning app (repo `planning-`: the week's plan uploaded, built, nested, compared and accepted, and the plan library) runs beside Production-Control and is opened **under this app's own address and sign-in**. It has no sign-in and no address of its own: every request under `/planning/` goes through `app/planning/[[...path]]/route.ts`, which checks the session and the Planning key, then passes the request to the planner (`PLANNER_INTERNAL_URL`, default `http://127.0.0.1:8765`).

- The person's session cookie never reaches the planner; it gets `X-Atc-User-Id` / `X-Atc-User` (who asks) and `X-Forwarded-Prefix: /planning`.
- Without a session a page load goes to the sign-in page; without the key: 403.
- When the planner is down: a 502 page that says so.
- `GET /api/auth/forward` gives the same answer for a router's forward-auth (Traefik), should a server route `/planning` to the planner directly.

## In this app's frame — one menu
Planning opens on this app's page **`/planner`** in a frame (`app/planner`); the planner hides its own bar and menu inside a frame, and this app's menu holds its pages (`lib/domain/appNav.ts`: Plans in Planning; the Planning library is this app's own page in Administration, `/admin/library`, ADR 0043, and an old link to the planner's Library or Database opens it). `?p=/planning/…` opens one of them, and the address follows the frame as the person moves, so the menu lights the right page and a reload or a shared link opens it again.
The planner's page bar is drawn in this app's top bar: inside the frame the planner keeps its bar out of sight and tells this page what it holds — buttons, choices (a switch, tabs, a select) and status pills, as plain data (`planning:bar`, with the bar's number and `locked` while a dialog is open in the frame).
`lib/domain/plannerBar.ts` checks it: only the frame's own window on this app's origin is heard, and only text and names from short lists pass, never markup or an address.
`components/PlannerBar.tsx` draws it with this app's own controls (not pressable while `locked`), and a press goes back by the item's id (`planning:bar-press`) to be played on the planner's real control, so its dialogs and downloads stay its own.
This page answers each bar with its number and how many items it draws (`planning:bar-heard`), and asks for the bar when it starts listening (`planning:bar-ask`).
A planner that gets no answer, or is told fewer items are drawn than it named, shows its bar itself, so no control is lost between the two.

## Trailing slashes
The planner's pages end in `/` (`/planning/plans/`). Next's own trailing-slash redirect is off (`skipTrailingSlashRedirect`); `proxy.ts` serves this app's own pages at their bare path instead, so `/tracker/` still opens the tracker.

## Running it
- **On the server only** (Beda 10-12: no local run): the planner as a second container on the same network, not published; set `PLANNER_INTERNAL_URL=http://<planner>:8765` on this app.

## One source for each thing (no duplicates)
| What | The one source | The planner |
|---|---|---|
| Machines | **Plant setup** (`Machine.planCode` = the library's id: BOD1, PUN1…, HEG, FIN) | reads `GET /api/planning/machines`; takes each machine's hours a day and rate from it too (ADR 0043 step 5; `machines.csv` only fills what Plant setup does not send); a build puts work only on the active machines (ADR 0033: an inactive Bodor gets no nest, release item 3 fails on rows on an inactive machine) |
| The week's plan (demand, oven days, balances) | **Import plans** on the Orders Registry (Plan, PlanOrder, PlanSchedule) | reads `GET /api/planning/weekly-plan` instead of its own upload (New plan → Week: a chosen week, blank = the newest, #257); a row whose BOM is no model id is listed as not in the library, every balance in a remark is planned |
| What was cut | the **cutting papers** (Read papers → the engine's Log), ticking the **Machine plan**'s lines | gets each plan's complete units from `GET /api/planning/actuals`; its Actual cuts screen only reads |
| The planning library (models, cut parts, gaps, sheet cut times, laser cut parameters, fin rates) | **this app's database** (`LibModel`, `LibCutPart`, `LibGap`, `LibSheetCutTime`, `LibLaserCutParam`, `LibFinRate`; ADR 0043, #418), read and changed on **Admin › Planning library** (`app/admin/library`: whoever sees Planning reads, the key `planLibrary.edit` (the admins) adds, changes or deletes a row after a review; each change in Change history; the parts maps beside Cut parts, right `partsMap.edit`) | writes them over its library CSVs before every engine run and capacity read (`main_app.sync_library`, from `GET /api/planning/library`); not reachable = the files on disk, said |
| Who | this app's account | `X-Atc-User` on every request |

### What the planner reads here (`app/api/planning/…`)
Server to server, never through a browser: header `X-Planning-Key` = `PLANNING_SHARED_KEY` (the same on both, 20+ characters; unset = nothing is served). `proxy.ts` lets `/api/planning/` through without a session; each route checks the key. The `/planning` proxy never forwards a browser's `X-Planning-Key`.

- `GET /api/planning/machines` → `[{planCode, code, name, dept, center, thkMinMm, thkMaxMm, lines:["TR","LV"], active, workCenter, site, hoursPerDay, rate, rateUnit, rateSource, rateConfidence}]` — every machine with a plan code; `hoursPerDay` is the row's hours a day as the Capacity tab counts them (`machineHoursPerDay`: its alike machines, 0 when stopped).
- `GET /api/planning/library` (ADR 0043) → `{files: {"10_TX_Library/tx_models.csv": csv, …}}` — the five library tables as the planner's files, cell for cell (`lib/domain/planLibrary.ts`).
- `GET /api/planning/order-parts[?mo=…&mo=…]` (#392, Free nesting from orders) → `{orders:[{key, so, mo, bom, month, qty, status, components:[{component, plan, cut, left, parts:[{no, name, perUnit, needed, cut, left, libNames}]}]}], countedTo}` — the TR plan orders with pieces left at Cutting (the engine's Parts window figures, `lib/tracking/cuttingOrders.ts`); `parts` only for the picked MOs (at most 200), each part # with its drawings in the cutting library (its Parts Map line). 503 while the papers are not loaded.
- `GET /api/planning/weekly-plan[?week=N]` (the newest imported when no week) → `{week, start, end, ovenDays:[ISO], rows:[{model, so, mo, kva, kv, total, days:{ISO:{CF,TC,TN,CB}}, balance:{CF,TC,TN,CB,fromWeek}|null, remark}]}` — transformers only (`lib/domain/planningFeed.ts`). `model` is the BOM (10004E13M14); `balance` is the remark's balance when given, else what the week targets beyond its days; `fromWeek` from the remark (BALANCE W48).

## The Machine plan (`/cutplan`, sidebar → Planning → Machine plan)
A plan **accepted in Planning** brought onto the machines: each day, each machine (by plan code), each line — MO, model, item, part and size, the sheet (thickness · material · size, sheets), the units and pieces — and what is cut of it.

- **From Planning** (key **Machine plan — bring in & close**, `cutplan.import`): lists Planning's app-built plans; an accepted one comes in (`lib/domain/cutPlan.ts planLines`: Bodor and punches, Hegstar profiles, fin panels; rows without day, machine, part or pieces are left out and counted). A plan comes in again while it is open (the papers tick its new lines). A plan code no machine has is shown as "no machine set up"; **Match machines** puts those lines on their machine once Plant setup gives it the code.
- **Cut = the cutting papers** (owner 10-12, `lib/tracking/cutPlanFeed.ts`): nothing is typed on the plan and nothing is written from it. Each valid transformer **Cutting** row of the engine's Log (✓, line TX) in the plan's window (from its first day, or the day it came in when earlier; a plan a newer one replaced, until the day before that one's window) ticks the lines of its component and BOM (the row's, else the BOM of the MO it is for): a **parts row** (Parts # 1, 3-5) its pieces of the part each number names in the parts map (the paper's legend name and the library's names); a **whole-component row** its units × the pieces one unit takes of every part. The pieces go to the lines of the MO the engine put the row on (a row split over several MOs: each its units' pieces first; an MO the plan does not hold: any line of the model), the lines planned on the paper's machine first (its code on Plant setup, "Bodor 1 (B4-09)" → BOD1), then the earliest day; no line takes past its pieces less those carried. The pieces of the plan's components that fit no line are counted under the KPIs. Typed records from before 10-12 (`CutPlanLine.cutPcs`, `PartRecord`) are kept and no longer read.
- **Orders:** each order's item — planned, **complete** (from every part of the item on this plan's lines; the scarcest part decides) and the **Plan Tracker Fab** of that item to date (every paper of the order, the same figure as the Plan Tracker; it opens the order there).
- **Send cuts to Planning:** none — Planning reads each plan's complete units live (`planUnitsDone`), and each order's item's complete units across all its open plans, every paper for the MO since the earliest one began, which it shares out oldest plan first (ADR 0032). A plan built mid-week takes as backlog only what a plan still running owes for its past days; the running plan keeps its days to come. A replaced plan's pieces beyond the units Planning counted for it carry onto the new plan's lines (decision 13). **Remove** takes a plan off while the papers cut nothing on it, after a confirmation (UI-8).
- **Both lines:** Planning builds transformer plans only, so the Machine plan carries transformers; the LV panels and meter boxes have no cutting plan yet (their cutting papers count on the Plan Tracker's LV sheet).
