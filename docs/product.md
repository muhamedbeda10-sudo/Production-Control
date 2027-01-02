# Product: what each page is for

The product half of the redo on Hadi (ADR 0134); the rules and decisions are in `docs/system.md`, what must not be lost in `docs/checklist.md`. This repository is public: every order, part and quantity in the three files is made up.

Who: Beda, planner and the only person in the app. Claude records the day's papers through the API when Beda sends them; Beda sends the report to the factory manager. Three lines on every page: transformers (TR), LV panels (LV), meter boxes (MB). There is no material in this application and none is planned.

## The test every page is held to

| No. | Need | Where it is answered | Piece |
|---|---|---|---|
| N1 | Production recorded right, for the right machine; a name nobody knows is asked about, the paper never stops | Today: the rows that need an answer | #1326 |
| N2 | Pieces gather: each paper says where its pieces went, and the parts add up to the paper | Records: on orders, waiting for a part, outside the orders, on nothing | 2 |
| N3 | Each order: where it reached, what holds it, what the next unit misses | One order: the sentence on top. Orders: the missing part under "Held at" | 1 |
| N4 | What is late and why; what will be late | Orders, By order: Late, Will be late, the reason | 1 |
| N5 | Follow the plans although they grow | Plans: will each month finish, what was added and cancelled and when; Every plan: its file, changed, made, left; a list that was sent beside the plan | #1325 |
| N6 | Follow the machines: little, much, the difference | Today › Machines: every machine, day and night, beside its usual day; a press opens its last days and its rows | #1326 |
| N7 | Rework, extra work, repair, scrap seen fast | Today, "Work on no order", each kind with its count; the week and the month by kind one press away. Scrap and rework have their box on every daily paper (#1327); a row's kind is changed from its menu | #1326 |
| N8 | Decide fast over all lines, by type | Orders: who to call, over the three lines; Plans: what is left by type | #1324, #1325 |
| N9 | Machine stops easy to reach | On the machine's row on Today, and its Machine stops view | #1326 |

## Pages

| Page | Opened to decide | Done when | Piece | State |
|---|---|---|---|---|
| Orders | Which order do I push, and who do I call | Opens on one sentence and the stations with their late orders (#1463); the picked station's orders stand under it, those over a week late first, each with the one thing to ask for in words, and copied as a message; an order stands at one station only; one reason for a whole station; the same as a table one press away and on paper. Then what will be late, what Area 2 has to take, what is finished and not closed, and the rest by station (ADR 0141). **Worked on** (what the papers of the day worked on: by which machine or station, what is left, the next station) and **Finished** (by which finished: made and still here, handed over, made) stand beside it. Each opens on a drawing, the table one press behind it (#1400); All orders holds By station, Late leads to Asked for and Delay record | #1324 | Built, not live |
| Plans | How far has each BoM and order of the plan got, will the month finish, and what do I move for it | Opens on one month plan of a line as one grid (#1459): a row a BoM with its orders inside, needed, finished, then how many whole units passed each stage of each component; a full cell is green, the one an order waits at stands out, an empty one is not needed; late first, the whole plan at the foot. Beside it: a card a line: where its month ends at this pace, what it needs a day and makes, what was added and cancelled. What is left by type, a line at a time; the map of the stations with the days of work waiting at each (#1346); the late orders day by day; the week, what it carried and the days that passed open. The day each plan finishes at its pace, and in Every plan where its units stand by station, a station opening on its orders (#1395, #1396). Every plan, the week day by day, and a pasted list beside the plan one press away (ADR 0141) | #1325 | Built, not live |
| Plans: the machines | What does each machine and station work on, today and the next days, and is it late | A card a machine by work centre with how full each of its next 5 working days is and its days of work; one picked opens its jobs in their turn: the BoM, the work with its parts, what is left, how much on each day. The person moves a job up, down, first or to another machine of its route, types the crew and approves the day; an approved day is read beside its papers (#1465, ADR 0153) |
| One order | What is it made of, where does each part stand, and what is left | Its sentence, its figures with its one expected finish (R035, the same on every page), for a panel's project cut by programs a bar a program with what the next unit waits for (R038), then the order as a tree (#1398): the BoM, its components stage by stage, the parts of the one pressed with their pieces a unit, their papers and machines. A part its papers write and its map lacks stands out and is put on the map there. The same figures as a table, papers, plan rows, parts map, closing rows and reasons from its buttons | 1, #1398 | Live |
| Records (inside Today) | Is what was recorded right | The rows that need an answer first; what can be right as written has a "right" answer, the rest its mending; the last answer or fix closes the photo, and the button always can. The photo beside the row; at least 13 rows at 1890 x 930 and 7 at 1280 x 720, with no sideways scroll | 2, #1326 | Live; inside Today built, not live |
| Records by BoM (inside Today) | What did the day's papers come to, and what is still missing | A choice beside the rows (#1398): each BoM worked on as a tree, the pieces of each stage and the whole units they came to, the parts made, and what its next unit waits for; from it the BoM's whole tree. All rows opens on it (#1400); under a component, who made it: the station, the machine and the shift, and its paper beside it | #1398, #1400 | Live |
| Attendance and Machine stops (inside Today) | Is every department in | Attendance and stops, worked as the rows are | 2, #1326 | Live; inside Today built, not live |
| Today: the factory | Is each line on its plan, and what to do now | One sentence, then a card a line: what it finished on its last working days against its target, its late orders, the plan of the month with what it needs a day; the three things to do now (R033); small beside them what the day's record still asks for. No day off is drawn, no units of two lines are added together, red is for late alone | #1462 | Built |
| Today: Machines | What did each machine do, and what is still owed to the day | `?view=machines`. Four questions with their answers in place: which paper has not come in (by machine and shift, R025), which rows need an answer, which shift has no attendance, what was made on no order. Under them every machine, day and night, beside its usual day, with its stops and its work outside; then what the day added up to by department. The rows and the people one press away (ADR 0141) | #1326 | Built, not live |
| Orders, the handover (was a page) | What do I ask the next area to receive | What is painted and still here, the late first, with Copy, in a group of Orders; To log, the closing log whole, what was closed and the MTR's rows one press away | 3 | Live |
| Report, Data quality | Send it; what to correct at the source | The sheet and its Excel identical; only the frame round it is new | 4 | Live |
| Report, Fast Action Meeting | What to hand to the daily meeting: each station against its target; the pen on a row writes a figure or a remark | The meeting's own Excel form | 1 | Live |
| Setup | Correct what the figures read | Same functions with the library's parts | 4 | Live |
| API, Excel | Claude's work, the manager's file | Untouched: same answers, the file identical by cells | | Kept |

**Where a chart stands (#1333):** only where a person would have to work the answer out of a table, over figures the page already has; it says its finding as its title, and the rows are one press away. One order and Setup's parts map: what each part is enough for. Plans: how each plan grew, the week by day. Today: a department's components against their target. Orders to push: each order's components, the one that holds it marked. Stops: hours by machine and cause. None on the Production report, the order's progress table, recording, attendance, the handover, the delay record or Setup's tables.

Orders opened by station once, because one order can have components ready at several stations at once. What it was opened for is a call to one department, so it opens on the orders to push and each group leads to all that waits at its station, late or not.

## How it was built

Four pieces, each at `/new` beside the old pages (releases 81 and 83), then the swap (ADR 0137): 1 Orders and One order; 2 Records; 3 Today and Handover; 4 the Report's frame and Setup; 5 today's addresses, the old pages' code out. The rule R007 still waits for a yes of its own from Beda; R013 was agreed on 27-12.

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
| Views saved in the browser; page filters inside a saved view | Views kept on the account hold the table's columns, sort and column filters |
| Colour limits and table views through the API | `propose_table_look`; the limits are fixed |
| Export on a chart | The table under the chart, and the report's Excel |
| Recent searches; Ctrl+Enter in the search | Enter opens it in Orders, its page one press away |
| Links to a recording (`?rec=`) and to one department shift (`?sec=`) | Links to the day and the paper |
| The account's photo | None was set |
