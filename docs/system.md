# System: the rules and decisions of the redo

Beside `docs/product.md`. How the engine works is `docs/engine.md`, where code lives `docs/architecture.md`, the figures' definitions `docs/kpi-dictionary.md`; this file holds what the new pages add or lean on. Examples are made up: order A is 20 transformers.

## Rules

The state's first word says how firm a rule is: `assumed` may still change; any other rule, once on `master`, needs the owner's yes to read differently. What stands after the comma may change freely.

| No. | Rule | Example | State |
|---|---|---|---|
| R001 | A component's stage counts whole units: as many as its shortest part allows | Order A, tank: walls for 14, bases for 11, so 11 cut; the next unit waits for the base | in use, Engine |
| R002 | An order's finished units = the least of its components at their finishing step | Tank 9, top cover 12, core frame 15: finished 9, left 11 | in use, Engine |
| R003 | Delivered sets = the least of the components on the MTR | Tank 6, top cover 8: delivered 6 | in use, Engine |
| R004 | The units of a line stand each at the step they need next, and the piles add up to the plan | 3 + 4 + 13 = 20 | in use, Engine |
| R005 | A TR order is late when the weekly sheet in force is short on it and its due day is past; the due day itself is not late | Due on the 10th, seen on the 13th: 3 days | in use, Engine |
| R006 | A department's achieved % = each component's made, no more than its target, over the targets of the components it works on | (20 + 10) / (20 + 20) = 75% | in use, Engine |
| R007 | Painting's achieved % leaves the core frame out on days none is painted | | assumed, not agreed yet |
| R008 | Ready at a station = components the station before has finished and this one has not, never under zero; counted in components, from all recorded so far. Cutting reads "still to cut"; fins stand under Welding as "still to make", outside the sum | 11 cut, 9 welded: 2 ready at Welding | in use, `lib/domain/stationList.ts` |
| R009 | One late list for every page: late as of the day on the page, off that day's own run. What is ready or left stays as R008 counts, and the page writes both days. A day with no papers yet reads the last day before it that has them | Delivered on the 14th: still late on the 13th's page | in use |
| R010 | An order has a reason when one from the fixed list was picked in any of its notes; the last one picked counts. Words alone are shown and are no reason | | in use |
| R011 | A photo is reviewed when the last open question on its rows is answered or fixed (a fix on a row that asked nothing reviews nothing); a changed quantity or an added row takes the mark off | | in use |
| R012 | Units beyond their orders are counted, marked extra, and can be answered "extra, right" for that row and that quantity | | in use |
| R013 | The "pieces on no order" warning counts the day the report is of, not every day since the start | 40 pieces on nothing on the 10th are no warning of the 26th | in use |
| R014 | A recorded row is voided, never deleted | | in use, Today |
| R015 | Will be late, on the pages: a transformer order still open, not late, and expected (R035) after its due day, however far that is; a panel or a meter box = due within 3 working days by the engine's own warning, and expected after it (`willBeLate`, `lib/domain/orderEnd.ts`, ADR 0141, 0148). The KPIs, the report `atRisk` and its morning alert keep the engine's projection and its 3 days for every line; the morning alert of late components reads R035 and says how many have no day | Due on the 24th, expected on the 27th: named from the day that is known | in use, agreed 27-12 |
| R016 | A month plan will not finish when what is left over the working days left is more than the average the line finished over its last 7 recorded days, any order counted (`planGap`, `lib/tracking/workRules.ts`) | 60 left in 6 days needs 10 a day; 35 made in 7 days is 5 a day: it will not finish | in use |
| R017 | A machine's usual day = the middle one of its last 10 worked days before the day shown, both shifts, none under 5 days. Under half of it is ▼, over double ▲; other work and sheets stand beside it, never in it (`lib/tracking/machineDays.ts`) | Days of 90, 100, 110, 400, 95: usual 100; 40 is ▼ | in use |
| R018 | A machine stood long = 10 hours or more over the last 7 days | 6 and 5 hours: named; 9.5 hours: not | in use |
| R019 | (left on 27-12: the machines table shows the work outside the orders beside the pieces of every machine, so none is picked out) | | left |
| R020 | (left on 27-12 with "Decide first": Today asks its four questions in one fixed order, and what is late stands in Orders) | | left |
| R021 | A row's pieces stand where the engine placed them: on orders, waiting for another part, outside the orders, a step inside welding or blasting, counted already (bending of a transformer by its cutting paper, a paper older than a floor count), on nothing. They add up to the paper; rows in sheets stand apart (`lib/tracking/rowPlaces.ts`) | 120 pieces: 80 on orders, 30 waiting, 10 outside | in use |
| R022 | By the month's end, at this pace: what is made of the month plan to date and R016's pace for each working day left, never over the plan; and the day the plan finishes: what is left over the same pace, in the plant's working days, past the month's end too. For display; no KPI reads it (`planRoad`, `lib/tracking/planRoads.ts`, `linePlans`, `lib/server/linePlans.ts`) | 180 of 270 made, 10 a day, 5 working days left: 230, and the plan ends on the 9th working day | in use |
| R023 | A station's queue in working days = its slowest component's units waiting over that component's pace there (`bottlenecks`); a component the station has papers of on fewer than 4 of the line's last 10 recorded days has no days, only its units and "too few papers", and on 4 to 6 days its figure is said to be rough (Beda 27-12); over 10 days is long, 5 to 10 growing (`lib/domain/rules/queues.ts`, `lib/tracking/factoryMap.ts`). Every page and report colours a queue by these limits (the source `bottlenecks` says `queue` short, growing or long). The units are Orders' own count there | Core 9.5 days, tank 4: the station 9.5. A door bent on 3 of 10 days: no days | in use |
| R024 | A list sent from outside is compared by the order number, with its series or its own part alone; one its own part names twice here is asked for whole. An order written twice in the list is one, its quantities added. It changes nothing (`lib/domain/planCompare.ts`) | 48311 reads PF01/MO/48311 | in use |
| R025 | A paper is owed by a machine for a shift that is over when that machine wrote one in that shift on 8 or more of the factory's last 10 working days with papers before it; an answer (did not work, coming) closes it, and so does the paper. It is a question on Today, never a figure (`lib/tracking/machinePapers.ts`) | 9 of 10 days: asked; 7 of 10: not | in use |
| R026 | On Today a department's zero is a zero only where something came in for it (a row, or "No production"); with nothing in, its paper is missing ("No paper", as the card above asks) or it did not work ("–"). The share is the Daily Report's own figure against the target (`lib/tracking/dayDepts.ts`) | Painting with no paper: "no paper", not 0% | in use |
| R027 | "Finished" is said by its kind: a transformer order made in full and not in full on the MTR is **Made, Area 2 to take**; in full on the MTR it is **Handed over**; a panel or a meter box is **Made**, no MTR stands for it. The states are the engine's (`lib/tracking/ordersNow.ts`) | 23 made, 4 on the MTR: 19 for Area 2 to take | in use |
| R028 | The delay the plant has: what the weekly sheets dated of a project, model and component is filled by what the MTR shows left of it, the oldest first; the middle unit's days late over the last 28 days, never under 0, nothing under 20 units (`delayOf`, `lib/tracking/weekReality.ts`, ADR 0144) | half the units left 6 days or less after their day: 6 | in use |
| R029 | A line of the week fits when R035 finishes its component by the last working day of the week that is running (the page's newest day counts from today); an order's units go to its oldest line first. What has no answer says why: too few papers, finished on its order already, a part its order does not list, or an order on no month plan (`weekReality`, `lib/tracking/weekReality.ts`) | 28 before painting, 2 a day, 5 days left: 10 fit | in use, changed 27-12 |
| R030 | The day beside a line of the week = its order's one expected finish (R035), the same day Orders shows; of several orders the last. The delay of R028 is said beside the week and moves no day. It changes no date on the sheet | The week's parts done on the 27th and the mono box on 4 Jan: 4 Jan | in use, changed 27-12 |
| R031 | The component that holds an order = of those still owed, the one least finished; equal ones, the one at the earlier step (a box or a panel: then the one with less through that step). Once an order has begun, a component of it not begun counts too, on the three lines; an order with nothing begun has none on Orders, and its page then speaks of the one furthest behind. The order's page speaks of the one Orders names (`rowBottleneck`, `lvRowBottleneck`, `lib/domain/trackerView.ts`; `holdsMost`, `lib/tracking/orderSays.ts`) | Main doors 40 of 100 painted, hinge covers not cut: hinge covers, cutting | in use |
| R032 | A request to a department closes by itself when the station's figure for that order and component (the one Orders shows) reaches what it was when asked and the units asked, or all the order needs now. It is missed only when its day is over, the department's papers (the box shop's are LV's and MB's together) from the day it was asked to its day (a week at most) are in (delivery: the MTR read after that day), and it is short; until they are in it waits for a paper (`standsOf`, `lib/domain/deptAsks.ts`, ADR 0146) | 8 painted, 22 asked by 28 Dec: done at 30 painted; 20 painted with the night paper in: missed, 10 short | in use |
| R033 | The three things of the day, what a person hears first: the department with the most late orders, the request most past its day, the longest queue whose days are known, the papers not in; the first three there are (Beda 27-12; `lib/tracking/threeThings.ts`, `lib/server/threeThings.ts`, report source `dayThings`) | No request past its day: the late orders, the queue, the papers | in use |
| R034 | Better or worse than before (Plans › Month against month), on the same number of the plant's working days a side, up to the last day that is over; work on a day off counts on neither. The transformers' components the MTR took, up to its last whole day: month beside month once 8 working days of it have passed, else the last 10 working days beside the 10 before. Each department's made (the Daily Report's cells; what it counts in pieces alone is a row of its own): month beside month once its papers hold the whole month before as well, else 10 beside 10. A department with papers on fewer than 8 days in 10 of either side is not compared and is named (Beda 27-12; `lib/tracking/monthCompare.ts`, `lib/server/monthCompare.ts`, report source `monthCompare`) | Welding with papers on 5 of the first 10 days: not compared, 5 and 10 of 10 | in use |
| R035 | The one expected finish of an order, on every page: its line's open work goes through the stations working day by working day, from the last day that is spent, each station at its pace (units a day over the line's last 10 recorded days; fewer than 4 with papers: the component's target if one is set, else no day). First go the orders with a paper in the line's last 3 recorded days, then those begun, then the rest; in each the least left first, then the plan's rank; a unit passes one station a day (a transformer's bending is written with its cutting: one station). The last component sets the order's day; while one is not known the day reads "Not before" the latest that is (`walk`, `lib/tracking/finishFlow.ts`; `orderEnds`, `lib/domain/orderEnd.ts`; ADR 0148) | Tank on 28 Dec, mono box on 4 Jan: 4 Jan. Two orders before painting, 2 a day: 4 left of the one in work, days 1 and 2, then the 6 of the other, days 3 to 5 | in use, agreed 27-12 |
| R036 | Where a month plan's units stand: a unit waits at the station of its least finished component; what the order counts as made stands at none. Per station over the plan's orders; with what is made they are the plan (`planStations`, `lib/domain/planStations.ts`) | Tanks 10 cut, 6 welded, 4 painted and covers 7, 7, 5 of 10: 4 made, 2 at painting, 1 at welding, 3 to cut | in use, agreed 27-12 |
| R037 | What the plan needs of a department a working day: the units of the day's month plan standing at its station or before it, over the working days of the month left. Beside the target, never in its place: the target stays what a department is measured by (`stationNeeds`, the same file; source `departments`, `needs`) | 12 to cut, 8 before painting, 4 days left: cutting needs 3 a day, painting 5 | in use, agreed 27-12 |
| R038 | A panel's project with a list of cutting programs: whole units cut = the runs of the program run least; the programs run no more than that are what the next unit waits for. It counts by them alone from the list's day; whole units a cutting paper writes for it are kept and only compared (`programsState`, `lib/domain/rules/cuttingPrograms.ts`, ADR 0150) | Ten programs run 10 times and one 3 times: 3 units, the next waits for that one | agreed 28-12 |
| R040 | An LV panel's bending is counted by its own papers alone from 2026-12-29 on; on the days before it the reports read the USS panels' bending off their cutting, and those figures stay (`lvBendingIsCutting`, `lib/domain/rules/lvBending.ts`, ADR 0151) | 29-12: 15 cut and 5 bent: cutting 15, bending 5 (it read 20) | asked for by the owner 30-12 |
| R039 | The Fast Action Meeting sheet (#1443) reads each of its 22 stations by one count (`lib/domain/fastAction.ts`): a transformer station = its tanks (fins their own), a panel station = its enclosures, meter box bending and pressing = the part made most with the glass holder aside, box welding with the CT boxes on their own row, skids and fire doors off the work outside the orders. A station whose papers are not in is empty (a dash on CT welding and panel painting, which are seldom at work), 0 only once they are. The transformers' cutting is the whole department in one figure, the Daily Report's Achieved in units a day (each component up to its own target), and their bending and channels follow it; where a row's figure is one component of several, its note names the others (#1448). Its targets are its own | 338 main doors, 290 inner top doors and 314 glass holders bent: the row says 338 and its note names the three | read off the owner's own sheets 29-12 |

The pieces waiting for a part on Today are what the Parts window says a stage was given and makes no whole unit yet. A piece cut and then bent counts once, at the stage where most of its part stand (`looseOf`, `lib/tracking/workRules.ts`), so an order the engine finished waits for nothing.

## Decisions

| No. | Decided | Why |
|---|---|---|
| D001 | The engine, the database, the API, the Excel and the reports stay; the screens are built again page by page | The rules are proven by two locks; the complaint is about the pages |
| D002 | The new pages stood at `/new/...` beside the old ones, then took their addresses; the old pages' code went (ADR 0134, 0137) | Real rows, nothing to keep in step |
| D003 | One library, `hadi-ui`, used whole: its components, stylesheet and fonts | One look and one behaviour on every page |
| D004 | Five pages on top and Setup | Beda (ADR 0130) |
| D006 | No table changes in pieces 1 to 4 | No page needs one; the way back is the release before |
| D007 | The pages' figures are held against the engine's own feeds when a page's feed changes: `npm run compare:pages`, every recorded day and three lines. A difference is on the agreed list (R009) or stops the release | |

## The parts

```mermaid
flowchart TB
  beda([Beda]) --> pages
  claude([Claude, records the papers]) --> api
  mtr[/MTR sheet/] -->|scheduled task| api
  subgraph app[Production Control]
    pages["Pages"] --> actions["Actions: who asks, may they, is it right"]
    api["API /api/v1"] --> actions
    actions --> server["Server functions, lib/server"]
    pages --> server
    server --> engine["The engine: all rules of quantity"]
    server --> reports["Reports and Excel, definitions kept as data"]
  end
  server --> db[(PostgreSQL)]
  server --> files[(Paper photos)]
```

## The way back

An old page keeps its address until the swap, and `/old/...` after it. Behind that stands the release before (Coolify's Rollback), safe because no table changes. Before anything is deleted in piece 5 a backup is brought back once and opened.
