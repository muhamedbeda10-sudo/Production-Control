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
| N5 | Follow the plans although they grow | Orders, Plans: when each came, its file, what was added, changed, cancelled, made, left | 1 |
| N6 | Follow the machines: little, much, the difference | Records, Machines: the last 7 days beside the usual day | 2 |
| N7 | Rework, extra work, repair, scrap seen fast | Records, Outside the plan, each kind alone. Scrap says "not recorded yet" until Beda says where it is written | 2 |
| N8 | Decide fast over all lines, by type | Today: "Decide first" (7 rows at most), then the types under each line | 3 |
| N9 | Machine stops easy to reach | One press from the machine's row, and on Today when a machine stood long | 2, 3 |

## Pages

| Page | Opened to decide | Done when | Piece | State |
|---|---|---|---|---|
| Orders | What must each station do now; which order do I push | Opens by station with the components ready there, the latest order first, else the nearest due day; By order, Weekly plan, Plans and Delay record one press away; one reason written on several orders | 1 | Made at `/new/orders` |
| One order | What is left, piece by piece | Its sentence, its missing parts by name, each component's expected finish beside its due day; papers, plan rows, parts map, closing rows and reasons from its buttons | 1 | Made at `/new/trace` |
| Records | Is what was recorded right | The rows to look at by machine and shift, the photo beside the row; what can be right as written has a "right" answer, the rest its mending; the last answer or fix closes the photo, and the button always can. At least 13 rows at 1890 x 930 and 7 at 1280 x 720, with no sideways scroll | 2 | Built |
| Records, Attendance and Stops | Is every department in | Today's content with the library's parts | 2 | Built |
| Today | What of the three lines to decide first; is anything stopping the report | "Decide first" opens the page: seven rows, the most harmful first, each with how much, since when, what holds it and one link to the page the figure is from; then the day's four steps, then each line by its types; the shift's attendance, stops and machines from one button | 3 | Made at `/new/today` |
| Handover | What do I ask the next area to receive | Opens on what is painted and still here, the late first, with Copy; To log, the closing log whole, what was closed and the MTR's rows one press away; the menu counts the orders to give | 3 | Made at `/new/handover` |
| Report, Data quality | Send it; what to correct at the source | The sheet and its Excel identical; only the frame round it is new | 4 | Not started |
| Setup | Correct what the figures read | Same functions with the library's parts | 4 | Not started |
| API, Excel | Claude's work, the manager's file | Untouched: same answers, the file identical by cells | | Kept |

Orders opens by station because one order can have components ready at several stations at once: listed under the one station that holds it, most of a department's work is out of its sight. By due day the orders lump on a few days, and by BoM nearly every order stands alone, so both are groupings of By order and not the first view.

## Order of the work

1 Orders and One order; 2 Records; 3 Today and Handover; 4 the Report's frame and Setup; 5 the old pages deleted. Each of the first four is released twice: at `/new` to try beside today's, then swapped onto today's addresses. **The swap, any delete, and the rules R007 and R013 each wait for a yes of their own from Beda.**
