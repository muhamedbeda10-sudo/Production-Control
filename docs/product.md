# Product: what each page is for

The product half of the redo on Hadi (ADR 0134); the rules and decisions are in `docs/system.md`, what must not be lost in `docs/checklist.md`. This repository is public: every order, part and quantity in the three files is made up.

Who: Beda, planner and the only person in the app. Claude records the day's papers through the API when Beda sends them; Beda sends the report to the factory manager. Three lines on every page: transformers (TR), LV panels (LV), meter boxes (MB). There is no material in this application and none is planned.

## The test every page is held to

| No. | Need | Where it is answered | Piece |
|---|---|---|---|
| N1 | Production recorded right, for the right machine; a name nobody knows is asked about, the paper never stops | Records: the name question | 2 |
| N2 | Pieces gather: each paper says where its pieces went, and the parts add up to the paper | Records: on orders, waiting for a part, outside the orders, on nothing | 2 |
| N3 | Each order: where it reached, what holds it, what the next unit misses | One order: the sentence on top. Orders: the missing part under "Held at" | 1 |
| N4 | What is late and why; what will be late | Orders, By order: Late, Will be late, the reason | 1 |
| N5 | Follow the plans although they grow | Plans: will each month finish, what was added and cancelled and when; Every plan: its file, changed, made, left; a list that was sent beside the plan | #1325 |
| N6 | Follow the machines: little, much, the difference | Records, Machines: the last 7 days beside the usual day | 2 |
| N7 | Rework, extra work, repair, scrap seen fast | Records, Outside the plan, each kind alone. Scrap says "not recorded yet" until Beda says where it is written | 2 |
| N8 | Decide fast over all lines, by type | Today: "Decide first" (7 rows at most), then the types under each line | 3 |
| N9 | Machine stops easy to reach | One press from the machine's row, and on Today when a machine stood long | 2, 3 |

## Pages

| Page | Opened to decide | Done when | Piece | State |
|---|---|---|---|---|
| Orders | Which order do I push, and who do I call | Opens on the late orders of the three lines by the department to ask, an order once, with what holds it by part number and when it is expected; one reason for a whole group; then what will be late, what Area 2 has to take, what is finished and not closed, and the rest by station (ADR 0141). All orders, By station and Delay record one press away | #1324 | Built, not live |
| Plans | Will the month finish, and what do I move for it | A card a line: where its month ends at this pace, what it needs a day and makes, what was added and cancelled. What is left by type, a line at a time; the days of queue at each station; the late orders day by day; the week, what it carried and the days that passed open. Every plan, the week day by day, and a pasted list beside the plan one press away (ADR 0141) | #1325 | Built, not live |
| One order | What is left, piece by piece | Its sentence, its missing parts by name, each component's expected finish beside its due day; papers, plan rows, parts map, closing rows and reasons from its buttons | 1 | Live |
| Records | Is what was recorded right | The rows to look at by machine and shift, the photo beside the row; what can be right as written has a "right" answer, the rest its mending; the last answer or fix closes the photo, and the button always can. At least 13 rows at 1890 x 930 and 7 at 1280 x 720, with no sideways scroll | 2 | Live |
| Records, Attendance and Stops | Is every department in | Today's content with the library's parts | 2 | Live |
| Today | What of the three lines to decide first; is anything stopping the report | "Decide first" opens the page: seven rows, the most harmful first, each with how much, since when, what holds it and one link to the page the figure is from; then the day's four steps, then each line by its types; the shift's attendance, stops and machines from one button | 3 | Live |
| Orders, the handover (was a page) | What do I ask the next area to receive | What is painted and still here, the late first, with Copy, in a group of Orders; To log, the closing log whole, what was closed and the MTR's rows one press away | 3 | Live |
| Report, Data quality | Send it; what to correct at the source | The sheet and its Excel identical; only the frame round it is new | 4 | Live |
| Setup | Correct what the figures read | Same functions with the library's parts | 4 | Live |
| API, Excel | Claude's work, the manager's file | Untouched: same answers, the file identical by cells | | Kept |

Orders opened by station until ADR 0141, because one order can have components ready at several stations at once. What it was opened for is a call to one department, so it opens on the orders to push and each group leads to all that waits at its station, late or not.

## How it was built

Four pieces, each at `/new` beside the old pages (releases 81 and 83), then the swap (ADR 0137): 1 Orders and One order; 2 Records; 3 Today and Handover; 4 the Report's frame and Setup; 5 today's addresses, the old pages' code out. The rules R007 and R013 each still wait for a yes of their own from Beda.

## Left out at the swap

What the old pages did and the new ones do not, or do another way. Each is a choice that can be taken back; nothing recorded was lost.

| What | Now |
|---|---|
| The right-click menu on an order in the list (its parts, papers, map, note) | The order's own page, one press away |
| A BoM's line with its stages summed | By order, grouped by BoM; the BoM's own page |
| BoMs on the week's sheet with no open order | The Weekly plan only |
| Pieces blasted on no order, by component | One figure under the list |
| What is left of a component at a stage in the Weekly plan; the view opening as it was left | By station has what is left |
| A note's change history; "late against expected" | The history in Setup and on the order's page; the promised day beside the note |
| The delay record's reason and line as filters over the page | On the columns' heads |
| "Priority" apart from "Urgent" | One word, Urgent |
| The "not key" mark in an order's parts | The parts map says it |
| Stage, machine and part changed in the cell | The Fix form (E, or the row's menu); the quantity stays in the cell |
| The photo's width dragged | Fixed width; the photo zooms and opens on its own |
| The map's head sorted and filtered; its Confidence column | The search and the two filters over it |
| All / None for each part of the app in Users | Every right given or taken at once, or ticks one by one |
| The card that explains a figure, on Handover | The line under the table says how it is counted |
| Row density; views saved in the browser; page filters inside a saved view | One density; views kept on the account hold the table's columns, sort and column filters |
| Colour limits and table views through the API | `propose_table_look`; the limits are fixed |
| Export on a chart | The table under the chart, and the report's Excel |
| Recent searches; Ctrl+Enter in the search | Enter opens it in Orders, its page one press away |
| Links to a recording (`?rec=`) and to one department shift (`?sec=`) | Links to the day and the paper |
| The account's photo | None was set |
