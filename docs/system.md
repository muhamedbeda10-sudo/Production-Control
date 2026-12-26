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
| R013 | The "pieces on no order" warning counts the report's own day | | assumed, not agreed yet |
| R014 | A recorded row is voided, never deleted | | in use, Today |
| R015 | Will be late = due within 3 working days and expected after it (`lib/tracking/deliveryRisk.ts`) | Due on the 24th, expected on the 27th | in use |
| R016 | A month plan will not finish when what is left over the working days left is more than the average the line finished over its last 7 recorded days, any order counted (`planGap`, `lib/tracking/decideFirst.ts`) | 60 left in 6 days needs 10 a day; 35 made in 7 days is 5 a day: it will not finish | in use |
| R017 | A machine's usual day = the middle one of its last 10 worked days before the day shown, both shifts, none under 5 days. Under half of it is ▼, over double ▲; other work and sheets stand beside it, never in it (`lib/tracking/machineDays.ts`) | Days of 90, 100, 110, 400, 95: usual 100; 40 is ▼ | in use |
| R018 | A machine stood long = 10 hours or more over the last 7 days | 6 and 5 hours: named; 9.5 hours: not | in use |
| R019 | A machine is named for work outside the plan when what is written outside it that day is more than its pieces on the plan. Units are mixed, so it says "look here"; it is no sum | 30 on the plan, 20 pieces and 11 sheets off it: named; 10 sheets: not | in use |
| R020 | The order of "Decide first": late, will be late, a plan that will not finish (the widest gap first), pieces on nothing, pieces waiting for a part, machines that stood long, work outside the plan. Seven rows; the rest behind "Show more" | | in use |
| R021 | A row's pieces stand where the engine placed them: on orders, waiting for another part, outside the orders, a step inside welding or blasting, counted already (bending of a transformer by its cutting paper, a paper older than a floor count), on nothing. They add up to the paper; rows in sheets stand apart (`lib/tracking/rowPlaces.ts`) | 120 pieces: 80 on orders, 30 waiting, 10 outside | in use |
| R022 | The road a month's plan needs is even: the plan shared over the month's working days, days off left out. It is drawn, never a target (`planRoad`, `lib/tracking/monthDashboard.ts`) | 100 units, 20 working days: 50 by the tenth | in use, Dashboard |
| R023 | Expected at the month's end = made to date and R016's pace over the working days left, never above the plan. Under the days R016 needs, nothing is expected and the page says so | 40 made, 2 a day, 10 days left: 60 | in use, Dashboard |
| R024 | A station's days of work = the days of its slowest component, not the sum: components are made side by side. What waits is the count of Orders by station. A component with work and no pace is named apart, never 0 | Tank 9 days, Core 4: 9 | in use, Dashboard |
| R025 | On the Dashboard a department's 0 is a day it made no whole component though something of it came in (a paper, a "No production" tick, for delivery a row of the MTR that day). With nothing in, the day is a dash and counts in no sentence (`zeroIsSaid`) | No painting paper on the 22nd: a dash | in use, Dashboard |

The pieces waiting for a part on Today are what the Parts window says a stage was given and makes no whole unit yet. A piece cut and then bent counts once, at the stage where most of its part stand (`looseOf`, `lib/tracking/decideFirst.ts`), so an order the engine finished waits for nothing.

## Decisions

| No. | Decided | Why |
|---|---|---|
| D001 | The engine, the database, the API, the Excel and the reports stay; the screens are built again page by page | The rules are proven by two locks; the complaint is about the pages |
| D002 | The new pages stood at `/new/...` beside the old ones, then took their addresses; the old pages' code went (ADR 0134, 0137) | Real rows, nothing to keep in step |
| D003 | One library, `hadi-ui`, used whole: its components, stylesheet and fonts | One look and one behaviour on every page |
| D004 | Six pages at the side and Setup; the day's figures on Today, their course over days on the Dashboard | Beda (ADR 0130, 0139, 0140) |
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
