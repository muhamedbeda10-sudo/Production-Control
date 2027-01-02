# Changelog

What reached production (`master`), newest first. Each merge of `dev` into `master` moves the **Unreleased** items into a dated section with its commit; the PRs, issues and ADRs say more. Older history: `git log`.

## Unreleased (on `dev`)

## 2027-01-02 evening 146, Riyadh (the plan of the machines #1465)

- Deploy note: one migration, two new tables and nothing else in the database touched (`20270205090000_machine_plan`); no figure or rule of the other pages changed; one new right, an admin's (`plans.machines`); the relay is not touched. Way back: release 145, master `bea37ecd`, which runs on the new tables as it does without them.
- **Plans, Machines** (#1465, ADR 0153): what each machine and station works on today and on the next 5 working days, for the three lines. A card a machine says how full each day is and how many days of work wait; one pressed opens its jobs in their turn with the parts, what is left and how much on each day. A job goes up, down, first, or to another machine of its route; the crew is a number by day and by night. The app proposes, a person approves the day, and an approved day stays as it was; once its papers are in it is read beside them, and what was not finished is planned again. Print, Excel, the assistant, the API and a report read the same.
- Two new tables (`MachineQueue`, `MachineDayPlan`); no figure, rule or right of the other pages changed.

## 2027-01-02 afternoon 145, Riyadh (Today and Orders in plain words #1462, #1463)

- Deploy note: no migration, figure, rule or right changed; the relay is not touched. Way back: release 144, master `2bb82d91`.
- **Today opens on the factory** (#1462): one sentence says whether the lines keep to their plan, then a card a line: what it finished on its last working days against its target, its late orders, and the month's plan with what it needs a day. Under them the three things to do now and, small, what the day's record still asks for. A day off is not drawn, and no line's units are added to another's.
- The machines of the day are **Machines** (`/today?view=machines`), as they were; the rows, the papers, the work on no order, the attendance and the stops stand together in **What was recorded**. An old link to a machine still opens it.
- **Orders opens on who to ask first** (#1463): "17 of the 34 late orders wait for cutting", the stations as wide as their late orders, and the picked station's orders, those over a week late first: what to cut, weld or paint in words, how many are finished, the days late and the expected day. One press copies the list for the station. The letters of the components (CF, TC, TN) left this page; the table with everything is one press away and is what Print takes.
- The views of Orders read Late, Worked on, Finished, All orders, To hand over. What moved since the last look is a quiet line, and green no longer means "moved".
- Where every panel or box is past its due day, the line under it no longer says that the plan finishes at this pace.

## 2027-01-02 midday 144, Riyadh (Plans opens on the month plan as one grid #1459)

- Deploy note: no migration, figure, rule or right changed; the relay is not touched. Way back: release 143, master `20d4178f`.
- **Plans opens on the month plan as one grid** (#1459): for the transformers, the panels and the meter boxes, a row a BoM with its orders inside: needed, finished, the fins, then the whole units that passed each stage of each component. A full cell is green, the cell an order waits at stands out, an empty one is not needed; the late ones come first, the whole plan is at the foot; search, Excel (a row an order) and Print. The figures are the Orders page's own. "Will it finish" is its own tab (`/plans?view=month`) and Every plan stands inside The plan. The assistant reads it (`planGrid`), and so can a report.
- Under "Where it stands" a BoM of several orders says how many of its units are not cut yet beside where its begun orders wait.
- The tests whose words hold a day of 2026 stand on a fixed day (#1460); no page changes.

## 2026-12-30 morning 143, Riyadh ("No production" for one line #1457)

- Deploy note: no migration, figure or right changed; the relay is not touched. Way back: release 142, master `d827f805`.
- **"No production" can be said for the panels or the meter boxes alone** (R042, #1457): a department that hands in a paper of each (welding, painting, punching) is marked for one of them while the other has its rows: on Today, in Records, by the assistant and through the API (`propose_no_production`, `line`). Its paper is then missing nowhere. A mark with no line still means every line; no figure moves.

## 2026-12-30 morning 142, Riyadh (Pressing counts what the press machine made #1454)

- Deploy note: no migration, right or relay change; the engine's version moves (B32), so each day's facts are built again. Way back: release 141, master `9d2d6d47`.
- **Pressing counts what the press machine made** (R041, ADR 0152, #1454): a meter box part bent on a press brake (top plates, bottom width members) is no longer under Pressing: 29-12 reads 683 Box, not 933 pcs. It holds on every recorded day; in the Machine Logs those rows stand under Bending. No order's units move. On the days from 10-12 on the Pressing figure or its Achieved falls on 10, 12, 13, 16, 17, 19, 20, 21, 23, 27 and 29-12: bottom width members on most, top plates on 27 and 29-12.

## 2026-12-30 morning 141, Riyadh (LV bending counted by its own papers #1452)

- Deploy note: no migration, right or relay change; the engine's version moves (B31), so each day's facts are built again. After it the Production report's note on LV bending is changed by its card (the definition before it is in Change history). Way back: release 140, master `e8231931`.
- **An LV panel's bending is counted by its own papers** (R040, ADR 0151): from 29-12 on the reports no longer read the USS panels' bending off their cutting: 29-12 reads 15 cut and 5 bent. The days before keep their figures, and no order's stage moves. The Production report, its Excel, Today, the figures' cards and the Fast Action Meeting sheet follow the one rule; the channels row of that sheet still follows the cutting.
- A panel's recorded row whose FG code has an unfamiliar shape reads as LV, no longer as a transformer's, on every day: on Records and Today, and where a line's recorded days are looked at (stopped work, the lines' last days, a station of the Fast Action Meeting sheet with its papers in). No engine figure moves.

## 2026-12-30 morning 140, Riyadh (the Excel of a day with no papers yet #1450)

- Deploy note: no migration, no figure, rule or right changed; the relay is not touched. Way back: release 139, master `c9e98d79`.
- **A report's Excel downloads on a day with no papers yet** (#1450): the page and its file both stand on the last day with production papers, and the page says so (rows of that day that are no production, such as its MTR, show in Records and in a period that holds the day). Before it the button answered "The file could not be made" from the Production report on such a day.

## 2026-12-29 midday 139, Riyadh (transformer cutting counted on the Fast Action Meeting sheet #1448)

- Deploy note: no migration, right or engine rule changed; the relay is not touched. Way back: release 138, master `0e618b68`.
- **Transformer cutting on the Fast Action Meeting sheet is counted as the Daily Report counts it** (#1448, R039): the department's Achieved in units a day (40% of 30 = 12), with every component in the note; bending and channels follow it, and nothing on the sheet is typed by hand any more unless wanted. Where a row's figure is one component of several (transformer welding, blasting and painting; meter box welding and painting) its note names the others. No other page's figure moves.

## 2026-12-29 morning 138, Riyadh (a figure's panel compares like with like #1445)

- Deploy note: no migration, no figure, rule or right changed; the relay is not touched. Way back: release 137, master `fdb03f7a`.
- **The panel of a figure compares like with like** (#1445): a figure in pieces is held against its target by the whole units those pieces make, as the report's own Achieved is; the meter box Pressing figure lists the pressed boxes alone and says how many pieces of other parts it left out; where the report's units and the recorded pieces differ, both are said; the part of a bar that was pressed is ringed, and the photo no longer marks another item's row; an order list opens and folds.
- **The dashed line on the cards that open over a figure steps with the day** (#1445): each day's own target, in the report's card and in a line's plan, as in the panel.

## 2026-12-29 morning 137, Riyadh (the daily Fast Action Meeting sheet as a report #1443)

- Deploy note: a migration that only adds (`FastActionCell`); no figure of another page, right or rule of the engine moves; the relay is not touched. After it the report `fast-action` is added by its card. Way back: release 136, master `dd76b859`.
- **The daily Fast Action Meeting sheet is a report** (#1443, R039): every station against its target off the recorded papers, its note worded as the sheet's owner words it, and its Excel is the meeting's own form. The pen on a row types over any cell; a target or a remark stays for the days after until it is changed. A new table (`FastActionCell`) that only adds; no figure of another page moves. A report's definition takes `form` (its Excel file is a form of its own look) and the row action `fastAction`. The assistant reads the sheet and prepares what is typed on it (`propose_fast_action`).

## 2026-12-29 morning 136, Riyadh (a figure's side panel names its items #1441)

- Deploy note: no migration, no figure, rule or right changed; the relay is not touched. Way back: release 135, master `5c082661`.
- **A figure's side panel names what it is made of** (#1441): each item by its name (Double meter box, CT meter box, USS panel; a transformer by its BoM) with one bar for the day and the night, its order small under it; a press on a part of the bar opens the paper it came on, and the recorded rows stand behind a button. The days' chart draws each day's own target, on the station's panel too. Put right with it: an LV panel whose paper reads as a transformer's stands as a panel, and a stage with two departments (a meter box bent and pressed) is one bar a day, no longer two. No figure, rule or right changed.

## 2026-12-29 morning 135, Riyadh (the plan sheets show what is left first, the source sheets are hidden #1440)

- Deploy note: no migration, no figure, rule or right changed; the relay is not touched. After it the Production report's definition is changed by its card. Way back: release 134, master `309635d9`; the definition before it is in Change history.
- **An order's quantity and what is left stand before its stages** (#1440): on the four plan sheets of the Production report Qty, Done, Remaining and Achievement are visible right after the order's own columns, on the screen and in the file. A report's pivot takes `before`, the fields it shows ahead of its value columns.
- **The sheets the figures are read from are out of sight** (#1440): the Production report's Sources sheet has its tab hidden (Excel's Unhide shows it) and the Search sheet no longer lists it; Figure rows stands last, still shown because Excel opens no link into a hidden sheet. A page's `sheet` takes `hidden`. The app's own pages did not change.

## 2026-12-28 evening 134, Riyadh (the Report's Excel file opens simpler #1438)

- Deploy note: no migration, no figure, rule or right changed; the relay is not touched. After it the Production report's definition is changed by its card. Way back: release 133, master `8401da70`; the definition before it is in Change history.
- **The Report's Excel file opens simpler** (#1438): on the plan sheets Qty, Done, Remaining and Achievement start folded, and the + over the columns shows them; the line saying when the file was made and by whom is gone, and a filter that narrows the file stands in its title; on Figure rows every block stands alone with its title whole, naming the day and shift it is for, and the sheet stands beside Daily Report. The Production report's own definition (a card after the release): the file opens on Daily Report, its sheets run from the day to the orders to what was supplied, and Between departments and Plan Tracker leave it (they stay in the app). No figure, rule or right changed.

## 2026-12-28 afternoon 133, Riyadh (the assistant opens calm #1436)

- Deploy note: no migration, no figure moves, the relay is not touched. Way back: release 132, master `de751da9`.
- **The assistant opens calm** (#1436): what needs a look in three equal tiles, what moved in one line, and three questions as wide as each other; while it is out, one short line under the box with its link, and only the questions the app answers itself, the others one press away. The same beside the pages and on the phone.

## 2026-12-28 midday 132, Riyadh (a panel's cut units from its cutting programs #1432, #1433)

- Deploy note: a migration that only adds (`CutProgram`); the rule R038 is agreed 28-12 and counts for a project only once its list is typed, so no figure moves at the release; the stored figures are built again behind the pages (engine B30). The relay is not touched. Way back: release 131, master `d82e88bf`.
- **A panel's cut units come from its cutting programs** (#1432, ADR 0150, R038): Setup › Factory settings › Cutting programs holds a project's list; its papers write how many times each program ran, the app says the whole units and which program the next one waits for, on the order's page, beside the page and in the assistant. From the list's day a whole-unit cutting row of that project is only compared, and a difference is said. A run is mended by its program's name, and a change of the list says what the units become. A project with no list, the transformers and the meter boxes do not change.
- **The card of a new day's first paper says what it moves** (#1433): it was read on the last day that had papers, and showed no change.

## 2026-12-28 midday 131, Riyadh (notices on the phone and the morning's summary #1429, #1430)

- Deploy note: a migration that only adds (`PushDevice`, two columns of `AppState`); the relay is not touched. Way back: release 130, master `cc6a365a`. The server sends to the browsers' push services (fcm.googleapis.com for Android).
- **Notices on the phone** (#1429, ADR 0149): turned on in the phone's menu, Notices on this phone. An answer that took a while or had papers with it is ready; at 10:00 the last working day's papers that are missing. A press opens the thing itself. Each can be turned off or moved to another hour there, or by asking the assistant.
- **The morning's summary** (#1430): at 07:00 on working days, one notice, and behind it one drawing: each line's finished units beside its target, the late orders, the papers still missing. Also by asking for "ملخص الصبح", with or without the assistant.
- **The papers a day still owes** (#1419, a part of it): a press or "إيه الورق الناقص؟" shows each department by its two shifts, from the app itself.

## 2026-12-28 morning 130, Riyadh (the last day's answer says what each department made #1425)

- Deploy note: no migration, no figure, rule or right changed; the relay is not touched. Way back: release 129, master `b9c658d6`.
- **The app's own answer on the last day says what each department made** (#1425): under the whole units of each line stand its departments with what each component came to against the target, the Daily Report's own figures; a line with nothing painted says why (the paper is missing, its rows were taken off, nothing recorded) instead of a bare 0. No figure, rule or right changed.

## 2026-12-28 morning 129, Riyadh (no waiting after a paper is recorded #1423)

- Deploy note: no migration, no rule and no calculation changed. Way back: release 128, master `54a0cea5`.
- **Fast right after a paper is recorded** (#1423): a page no longer waits for older days that the new paper cannot have changed; they are read as they stand while the server goes over them behind the page. Beside release 126 on a copy, straight after recording: Plans 3.3 s (was 16.4), one order 2.6 (was 17.5), Orders 2.6 (was 17.1), Today 1.6 (was 4.9), the Production report 1.8 (was 4.2), and over a whole month 2.5 (was 22). Its Excel file is ready in 15 s the first time and 6 s after it (was 51 and 26), cell by cell the same file, and it is written on a thread of its own: another page waits 1.4 s at most meanwhile (was 5.8). A file over the whole month is ready in 51 s (was 180), and holds the "Units" tables that the old one left out when the database had no connection free. An Excel file has the stored days it reads worked out exactly first, so one asked for in the minute after a paper still takes up to 48 s. In a Production report over a period, "Needs a day" is the last recorded day's own. No rule and no calculation changed.
- **What moved since the last look** (#1423) compares the newest recorded day; it was reading the oldest one, so nothing ever moved. The first look after this release starts the count anew.
- **Styles that nothing uses are out** (#1423).

## 2026-12-28 morning 128, Riyadh (the app answers when the assistant cannot #1420)

- Deploy note: no migration, no figure changed. The relay (`atc-assistant`) is redeployed by hand after it, so that it tells the limit from the balance. Way back: release 127, master `85fad5c1`.
- **When the assistant's account refuses, the app still answers** (#1420): the last day's production, the late orders and the production report's Excel come from the app itself, on the phone and beside the pages, also to a question typed for just that; why it stopped and what to do is said in Arabic, and a used up balance is told from the limit set at the provider. No figure, rule, right or cost changed.

## 2026-12-28 morning 127, Riyadh (code that nothing uses is out #1418)

- Deploy note: no migration, no figure changed. Way back: release 126, master `cbef3963`.
- **Code that nothing uses is out** (#1418): some 2,000 lines no page, report, API tool or script reached, the figures worked out on Today, on an order's page and on the closing log that nothing showed (and the database reads behind them), four pictures, and the notes that named files long gone. The API's `get_tracker_summary` no longer takes `usePageFilters`, which was refused whenever it was asked for. No figure, rule, look or stored row changed.

## 2026-12-28 night 126, Riyadh (long tables and long reports move faster #1414, #1415)

- Deploy note: no migration, no figure changed. Way back: release 125, master `1564cb82`.
- **Hadi 0.26.3** (#1415): its repairs for speed (table heads, cells kept while scrolling), a smaller sign for the newest answer, the microphone's first language. What the app did for these by itself is out. The Excel writers of To push and of the reports come with their press. No figure changed. Measured beside release 124: Machine performance opens in 0.5 s (was 0.8), Missing parts 0.45 (was 0.6), and scrolling the recorded rows asks half the work of the browser.
- **Plans and Today** (#1414): what follows the page (the weeks, the late orders by day, the month) comes with it when it is ready in time.

## 2026-12-27 night 125, Riyadh (the pages open and move faster #1414)

- Deploy note: no migration, no figure changed. Way back: release 124, master `fe8cccd1`.
- **Faster pages** (#1414): a move between pages no longer waits 300 ms behind a skeleton; what a link opens is read while the mouse rests on it, and no page asks the server for every link in view; the side panel and the cards are read again after every write; Plans opens before the queues of its stations are worked out; style rules that were worked out again for every cell are gone. No figure, rule or look changed.

## 2026-12-27 night 124, Riyadh (the assistant's memory #1410)

- Deploy note: no migration, no figure changed. Way back: release 123, master `e853003f`.
- **Speaking, four small things** (#1411): the chosen language is kept, the box has the keyboard once the words stand in it, an answer being read aloud stops when the microphone opens, and the documents say who turns the sound into words.
- **The assistant's memory** (#1410): it remembers by itself how the person likes an answer, what they come back to, put right and follow now; one line under the answer says so, with an undo; the new goes over the old, in the one list that was there.

## 2026-12-27 night 123, Riyadh (the assistant listens beside the pages #1411)

- Deploy note: no migration, no figure changed. Way back: release 122, master `83d27b07`.
- **Voice on the computer** (#1411): the assistant beside the pages has the phone's microphone, whose words land in the box to be read before they are sent, and reads an answer aloud; it listens in Arabic first, on the phone too; a browser that cannot turn speech into words says so.

## 2026-12-27 night 122, Riyadh (icons on the assistant's pictures #1408)

- Deploy note: no migration, no figure changed. Way back: release 121, master `16c212b8`.
- **Pictures and files in the assistant** (#1408): Download and Send are icons, once each, in the row over an opened picture; a paper's card holds them beside its day, its photo fills the frame from its top, also one kept turned; an opened picture takes a phone's width. "Latest" is a round sign on a phone.

## 2026-12-27 night 121, Riyadh (Hadi 0.25.3 #1402)

- Deploy note: no migration, no figure changed. Way back: release 120, master `20a87151`.
- **Hadi 0.25.3** (#1402): the last of what the app held by itself around the side panel is the library's: a hidden panel's keys, the handle of its edge, room for the way back, the second press of a double one. No figure changed.
- The pages are lighter again (#1402): the round menu's button comes with the menu, and what a hover card holds is worked out where the page is made.

## 2026-12-27 night 120, Riyadh (drawings first, fewer views, one chain #1400)

- Deploy note: no migration, no figure changed. Way back: release 119, master `e4dfe1ff`. Right after it the report `production` shows four pages on the screen (through the API); its definition before it is kept beside the project's files.
- **A drawing first, the table behind it** (#1400): the lists of Orders, the handover and the attendance open on cards by station, department or reason that are read at once; Drawing / Table at the end of the question, the choice kept.
- **What was recorded, and who made it** (#1400): All rows opens on the day by BoM; under a component each station's machine and shift, a press opens the paper beside it at the row's place.
- **Fewer views, nothing lost** (#1400): 32 are 17. By station is inside All orders, Asked for and Delay record inside To push, To answer and By paper inside All rows, Compare is a button of Every plan; every address opens what it did. The Production report shows four pages on the screen, its Excel file is as it was (the report is changed through the API right after the release).
- **One chain, no dead end** (#1400): from a plan to a station, an order, its tree, a part, its paper, the machine's day, and back; an order names its plan and all that waits with it. A figure's orders in the side panel stand by their BoM, of several lines too (they read "On no order" where the rows were of more than one line).
- The day's drawing says the work outside the plans too, and its rows are a press away; a department pressed in the attendance is marked among the others, and its paper opens beside them.

## 2026-12-27 evening 119, Riyadh (the assistant #1328, on a phone #1375)

- Deploy note: three migrations (the files of a question, what it keeps of the person, the views it reads and their role), none changes or drops data; the relay `atc-assistant` is redeployed from the same image, then `ASSISTANT_URL` and `ASSISTANT_SECRET` on `atc-app` make the assistant show. Way back: take the two away (the pages stay as they are); the whole release: 118, master `3dcc4115`.
- **The assistant is there** (#1328, #1384): beside every page, for Beda's account, at most 50 dollars a month. It asks back with choices, keeps how he works, answers any question over the records, prepares any change of the app that has a card (he saves it by his press), makes an Excel file of any shape with formulas, lists, colours and charts or one like a file he sends, and draws in the chat. It knows which model it runs on.
- **It hands things over in the chat** (#1376): a paper's photo, an order's picture, a report's Excel. Each of them, a drawing and a file it made opens over the screen, is downloaded and, where the device can, sent on; a report's Excel is looked at sheet by sheet before it is taken.
- **On a phone the app is the assistant alone** (#1375): it opens on it and leads to no page; papers are photographed there. Its menu takes light, dark or as the phone is set.
- Charts in Excel files: a doughnut no longer carries a label position that Excel refuses. The names of a bar chart stand at its edge, so a figure below zero is not written over them (the reports' charts too).
- **The assistant records a paper** (#1372): from its photo or PDF, or from rows typed to it. The rows come as a table, the doubtful ones marked, each changed or taken out in its place; one press records them with the photo. One migration (a column for the files of a question).
- **The assistant beside what is open next to the page** (#1330): it knows the order, the machine or the figure open in the side panel, so "this one" means it; a press on an order in its answer makes room for it on a phone; what came in late for an earlier day is told as new; it names an order by its model first, and a question about a model alone is about all its open orders; a day with no papers is said to have none, never no work.

## 2026-12-27 evening 118, Riyadh (a BoM and a day as a tree #1398)

- Deploy note: no migration, no figure changed. Way back: release 117, master `8d8b00dc`.
- **A BoM is a tree** (#1398), on the three lines: an order opens on what it is made of, its components stage by stage, and the parts of the one pressed with their pieces a unit, how far each is, their papers and machines. The same tree in the side panel, in Setup's parts maps and in the round menu ("Tree"); the table is one press away.
- **The map is mended on the tree** (#1398): a part the papers write and the map lacks, or a line the map's check refuses, stands out with its pieces, and is put right there: what it changes is shown first, then an undo.
- **The day by BoM** (#1398), Records, All rows: what the papers made of each BoM, the whole units it came to, and what the next unit waits for.
- **Where loose pieces could go** (#1398), Today, outside the orders: the nearest BoM whose open orders still need them, by the parts maps and the code; "Put it there" opens the row's own fix, with an undo. A suggestion only.
- The assistant and the reports read the three (`bomTree`, `dayTree`, `looseParts`). No figure and no rule changed.

## 2026-12-27 evening 117, Riyadh (Hadi 0.25.1 #1397)

- Deploy note: no migration, no figure changed. Way back: release 116, master `d2847cad`.
- **Hadi 0.25.1** (#1397): what the app did by itself is the library's now: an open panel that stands still, a double press on a macro's bar, the open view brought into sight. New by itself: in Setup's tables a filter in a column's head opens the closed groups that hold what it found, and they go back when it goes; so does the search of Plans' week with a day that is all finished; a filter keeps in its list what is chosen though no row has it any more, so it can be taken off; Full screen is back on narrow windows. No figure changed.
- A report's "Before you send it" keeps a long title inside its card ("late orders with no recovery plan").

## 2026-12-27 evening 116, Riyadh (one expected finish #1393, one queue limit #1394, the plan's need #1395, where each plan stands #1396)

- Deploy note: no migration; no recorded figure and no engine figure changed. Way back: release 115, master `85dc134d`. Right after it the reports `production` and `flow` take their new column and colours through the API; their definitions before it are kept beside the project's files.
- **A second quick press saves nothing by mistake** (#1392): a macro's bar stays half a second after its last Done, and on a narrow window a table has no Full screen, so no button that saves lies under the finger.
- **One expected finish for an order** (#1393, R035, ADR 0148; a calculation changed, by Beda's yes of 27-12): Orders, an order's page and its panel, Plans' week, the cards and the assistant read one day from one calculation. Before, Orders and The week each had their own, and one order could have two. What is worked on now goes first, then what is begun, then the rest. A station with too few papers gives no day: "Not before" the latest known, or "Not known yet". The KPIs and the at-risk warning keep the engine's; the morning alert of late components follows the new day and says how many have none. A line of the week with no answer says why: too few papers, finished on its order already, a part its order does not list, or an order on no month plan.
- **One limit for a queue's colour** (#1394, R023): the source `bottlenecks` says `queue` short, growing or long, and the two reports' tables between departments take their colour from it, as the map of the factory does: amber from 5 working days, red over 10. (The two reports are changed through the API right after the release.)
- **What the plan needs, beside the target** (#1395, R022, R037): the Daily Report's department tables show on the screen what the month's plan still needs of each department a working day (the Excel file is as it was; the report is changed through the API right after the release), and Plans says the day each plan finishes at its pace.
- **Where each plan stands** (#1396, R036): Every plan shows its units by station in one bar; a plan pressed opens its stations, a station its orders, BoM first, an order its own page. New report source `planStations`, which the assistant reads too.

## 2026-12-27 evening 115, Riyadh (Hadi 0.24.0 #1388)

- Deploy note: no migration, no figure changed. Way back: release 114, master `1ee52da2`.
- **Hadi 0.24.0** (#1388): in the side panel the way back names what it goes to, and the list's arrows are there again after it; Alt with the up or down arrow goes to the row before or after in every side panel; a panel stands at once with quiet lines while it is read. Each page's first load is about 4 kB lighter (the round menu's button comes after it). No figure changed. With one panel open over another, the keys step the one on screen.

## 2026-12-27 evening 114, Riyadh (Setup's tables in drawings #1343)

- Deploy note: no migration, no figure changed. Way back: release 113, master `8f199ced`.
- **Setup's tables in drawings (#1343):** a component, a machine, a station and a line have their drawing before their name; routes stand one line a component with their stations in order, its steps under it; MTR names under what they count as, form codes under their form, components and forms under their line; yes with a tick; the Change history says at a look what was added, changed or deleted, and a long text in it opens on a press.
- The two Bodor lasers are drawn as lasers everywhere (their asset code read like a press's), and the punching department has its drawing.

## 2026-12-27 evening 113, Riyadh (an open side panel stands still #1379)

- Deploy note: no migration, no figure changed. Way back: release 112, master `d0211d78`.
- **An open side panel stands still** (#1379): on a computer it keeps its place at the window's full height while the page beside it scrolls by itself, and the wheel over the panel never moves the page. A machine on Today, one order's own panels, work on no order and a parts map line's history went up with the page before. The panel stands beside the page from 901 px (was 1000), under a narrow window's bar. A phone is as it was.
- Opening a panel no longer sends the page to its top (since 109: the views' row moved the page to show its chosen tab).
- A line's history on one order's parts map opens in the order's own panel.

## 2026-12-27 evening 112, Riyadh (the map of the factory #1346, month against month #1348, the three things of the day #1347)

- Deploy note: no migration, no recorded figure changed. Way back: release 111, master `b1d97c06`.
- **The map of the factory** (#1346, R023): Plans opens on where work piles up: each line's stations in the order of the work, a pile a station as high as the working days waiting there, red over 10, and how sure that is. A press opens the station beside the page. It takes the place of the queue bars.
- **A calculation changed, by Beda's word of 27-12** (R023): a component a station has papers of on fewer than 4 of the line's last 10 recorded days gives no days to clear any more, only its units and "too few papers". So on Plans, a station's panel, the `bottlenecks` report source (with a new column Days with papers) and `get_bottlenecks`. A station's panel colours its days by the same limits (over 10 red, was over 5).
- **The three things of the day** (#1347, R033): one read says what to hear first, for the assistant: who holds the most late orders, a request past its day, the longest queue, the papers not in. No page shows it by itself.
- **Month against month** (#1348, R034): a view of Plans says whether the factory does better than before, on the same number of working days: each transformer component handed over beside the month before, and each department's change off one line. Work on a day off counts on neither side, and a department with papers on fewer than 8 days in 10 is named, not compared. Excel, and the report source `monthCompare` for reports and the assistant.

## 2026-12-27 evening 111, Riyadh (the BoM first everywhere and Plans in drawings #1373, a switch for the cards #1380)

- Deploy note: no migration, no recorded figure changed. Way back: release 110.
- **An order is named by its BoM** (#1373): in every table, the search, an order's own page and the report's tables on the screen the BoM stands first and large, its order number small under it; a panel or a box shows its FG there, as its plan has no BoM. Search and sort find both, and an order says how many others have its BoM, a press opens them together. The Excel files are the same.
- **Plans in drawings** (#1373, #1343 step 3): The week opens on four cards (how much is finished, what fits by the week's end, the stations full first, how earlier weeks ended) in place of the lines of words; each component's cell draws its stations with the one it waits at marked. Will it finish, Every plan and Compare with a list have their lines' drawings and colours, a bar under what is left and beside what is late, and where most of a type stands. No figure, rule or calculation changes.
- Through the API: a report column's `sign` says what its words are drawn as (component, line, machine or none).
- Working now, Finished, Asked for and Work on no order fill the window and open to the full screen as the other lists do; The week keeps its own views.
- **A switch for the cards** (#1380): "Explain what I point at" in the account's menu, "Cards off" in the round menu; kept on the account, on until it is turned off. With it off no card opens over what the mouse rests on, on any page or report; a press opens the side panel as before. By asking too: `propose_cards_shown`; `get_card_pieces` says how it stands. No migration, no figure changed.
- **All the Production report's pages in sight on the strip** (#1369): its thirteen views stand closer, the last ones no longer cut off at a wide window.

## 2026-12-27 evening 110, Riyadh (a report over a period opens again)

- Deploy note: no migration, no figure changed. Way back: release 108, master `614f792a` (109 has the fault).
- **A report over a period opens again**: since 109 the Production report and every report read over a period showed "This page did not load"; its period's part, fetched on its own, waited without a place of its own and took the frame down with it.

## 2026-12-27 evening 109, Riyadh (one strip on top of every page #1369)

- Deploy note: no migration, no recorded figure changed. Way back: release 108, master `614f792a`.
- **One strip on top of every page and view** (#1369, ADR 0147): the day, the views, the buttons and Excel last always stand in one place, and under them only what narrows the page, in one order: the line, the shift, the BoM, the page's filters, Clear, the search. All views of Orders and of Today stand in one row. Every filter has one look, takes several choices where they make sense and says when it narrows; one press clears them all. New: a BoM filter on the lists of Orders, a line filter on the delay record, Excel in the same corner everywhere. The BoM comes before the order in the search and its results. No figure changed, older links open as before.

## 2026-12-27 evening 108, Riyadh (clearer words and figures #1365, and what each card shows is a saved list #1370)

- Deploy note: one migration, a new table (`CardList`) and nothing dropped; no recorded figure changed. Way back: release 107, master `e66a8a2d` (the new table can stay).
- **What each card shows is a saved list** (#1370): the card over an order, a BoM, a recorded row, a machine, a line, a plan, a type, a department and a report's figure or link draws the pieces of its list, in its order. The list is changed by asking (`propose_card_pieces`), with no release; Change history keeps each one, and a card goes back to an older list or to how it came. Six pieces wait to be asked for: what is finished of each component and where an order was worked, a machine's orders, a row's note, a line's types, a type's late orders. A new table `CardList`; nothing is dropped.
- **An order's card is headed by its BoM** (#1370), its number small under it; the lists on the cards name orders the same way.
- **Clearer words and figures, and the library's own charcoal** (#1365, Hadi 0.23.0): words, table figures and small notes are a size larger on every page, light and dark, and the quiet words darker (lighter in the dark); in the dark the edge of a card and a table is seen. The app's own dark greys are out. What is printed keeps its sizes. No figure changes.
- **The side panel and a report figure's card name an order by its BoM first** too (#1370). The tables follow with the next release.

## 2026-12-27 evening 107, Riyadh (macros in the round menu #1367)

- Deploy note: no migration, no figure changed. Way back: release 106, master `2532d1c9`.
- **Macros in the round menu** (#1367): one press that does several steps. Three ready ones on each page (the late orders line by line, the day's Excel, closing the day), and one's own: go from page to page, add each as it is set up, give it a name. A step's day moves with the days, a report's Excel file comes with its step, and several pages go one after the other under a bar. Renamed, changed and removed under My macros; all of them are in the search too. A macro saves no record.
- The assistant can do it too: one list for both, `get_macros` and `propose_macro`.
- **One strip on top of every page and view** (#1369, ADR 0147): the day, the views, the buttons and Excel last always stand in one place, and under them only what narrows the page, in one order: the line, the shift, the BoM, the page's filters, Clear, the search. All views of Orders and of Today stand in one row. Every filter has one look, takes several choices where they make sense and says when it narrows; one press clears them all. New: a BoM filter on the lists of Orders, a line filter on the delay record, Excel in the same corner everywhere. The BoM comes before the order in the search and its results. No figure changed, older links open as before.

## 2026-12-27 afternoon 106, Riyadh (ask a department for it, and see whether it came #1345)

- Deploy note: one additive migration (`dept_ask`, a new table), no recorded figure changed. Way back: release 105, master `1820e6fe`; the new table stays and that release does not read it.
- **Ask a department for it** (#1345, ADR 0146, R032): on a row of By station, or beside an order, ask for so many of a component by a day; copy the words or a picture to send. Orders has a new list, Asked for: what came since, what is missed, what waits for a paper. A request closes by itself once the papers show it, and is missed only when the department's papers since are in. A plain sentence with a day can be kept too, and is closed by hand. Through the API too (`get_asks`, `propose_ask`, `propose_ask_end`). New table `DeptAsk`, additive; no figure changes.
- A reason typed with a change is kept in Change history where the write is a single one (it was lost for an accepted finding and for a request's end).

## 2026-12-27 afternoon 105, Riyadh (Today, Orders and Records with life, and the pieces behind a report's figure #1343)

- Deploy note: no migration, no recorded figure changed. Way back: release 104, master `5ef482df`.
- **Today, Orders and Records with life** (#1343, step 2 of 3). No figure, rule or calculation changes, no migration, the Excel files are the same.
  - Today opens on cards of different sizes, a drawing each: the late orders by type and whom to ask, the month of each line as a gauge, the papers as slots with the missing ones to answer, the machine to look at with its last 7 days, then the stops, the rows to answer, attendance and work on no order. The machines stand under their work centre, a column for each of the last 7 days, each cell full at the machine's usual day.
  - Orders: the line, the component that holds an order and each machine have their drawing; what is left stands over a bar of what is made, and days late beside a bar.
  - Records: a part's drawing before its name, a paper's pieces as bars coloured by where they went, people as dots, stops as bars of hours.
- **The pieces behind a report's figure** (#1343): the card over "23 units + 173 pcs" names the parts the 173 are, with the count of each, the most first; they add up to the figure.

## 2026-12-27 afternoon 104, Riyadh (the assistant prepares a change #1359 and follows the orders by itself #1362; both hidden until it is connected)

- Deploy note: no migration, no recorded figure changed; the panel does not show before the relay is set. Way back: release 103, master `a2665bc0`.
- Through the API a stop over midnight counts on each of its two days, as on the page.
- Every new thing hands over what the assistant needs to do it and to explain it: `docs/assistant-ready.md`.
- **The assistant prepares a change, the person saves it** (#1359, not connected yet): why an order is late, a shift with no production, a machine stop. It stands under the answer with all that will be saved, and one press saves it as the page does. No rule or calculation changes. Through the API too: a machine stop's card shows its note, the day it ends on and the quarter hours that will be saved, and refuses an end that has not come yet; a stop over midnight counts on each of its two days, as one typed on the page; a delay note leaves the older recovery plan and expected day as they are unless they are sent, and is out of date once the order's notes changed.
- **The assistant follows the orders by itself** (#1362, not connected yet): it opens on what moved since you asked it last (worked on, finished, stopped, will be late), and "what is new in the orders" needs no order and no day. The counts are the Orders page's own and ask nothing of the model.

## 2026-12-27 afternoon 103, Riyadh (what is pressed opens beside the page first #1349; what holds a meter box order #1357)

- Deploy note: no migration, no recorded figure changed. Way back: release 102, master `68a9ed17`.
- **What is pressed opens beside the page first** (#1349, ADR 0145): an order, a BoM, a station, a type, a machine, a figure of the report or its rows opens in a side panel over the list, drawn: what to push now and whom to call, how much is whole, late or expected, every part at every station as filled cells with the one that holds it in red, when each part is expected, what happened last. It becomes the page only by Open full page. The arrows go to the next one of the list, a press on the red cell opens the recording form filled in (saving stays your press), Picture to send copies a clean picture, Day by day plays the order's days. Back closes it, and what is typed is asked about first.
- **What moved since you last looked** (#1349): in Orders only the orders that moved light up, the old figure beside the new one, with a button for those alone.
- In Records the photo has under it which orders its pieces went to and what it made. Today's machine opens the same panel as everywhere.
- **A component not begun is named as what holds an order** (#1357, R031): a meter box or a panel already begun is held by the part nobody has cut yet, as a transformer already was, so such an order may stand under another department on Orders. An order's page speaks of the same component Orders names, on the three lines. Only which component is named changes: no quantity, late day or stored row.

## 2026-12-27 afternoon 102, Riyadh (the card over a thing brings what is not in view, drawn #1355)

- Deploy note: no migration, no figure changed. Way back: release 101, master `206e04b7`.
- **The card over a thing brings what is not in view, drawn** (#1355): stand on an order (its number anywhere, a report too, or any cell of its row) and see how much is finished, its components' way through the stations with the one that holds it, its last ten days, when it is due and expected, its last paper and why it is late. On a recorded row: its machine's days against the usual one with this row marked, its paper's photo on the row, where it went, who recorded it. On a machine, a line's plan, a month plan, a type and a department of the day: the last days against the usual day or the target, what is left and where it stands. What a word means moved to the column's head, a state and one line at the foot; a cell with nothing new has no card. No figure or rule changes.

## 2026-12-27 afternoon 101, Riyadh (the Report's tables and the tabs with life #1343)

- Deploy note: no migration, no recorded figure changed. Way back: release 100, master `9d18b825`; the Production report's older definition is put back first (Change history), since release 100 refuses the new keys.
- **The Report's tables and the tabs have life** (#1343, step 1 of 3): a department's figure fills its cell up to its target, in its line's colour; Achieved is a figure with a bar and its last days; each component has its drawing over its column and beside its name; a list with nothing in it is one sentence. The figures are larger and no word is under 14 px. The chosen tab of every page is a filled button, and a count stands only where something waits.
- **A card over every figure and link of a report** (#1343): the figure's last recorded days against its target and the orders it went on, or where it stands in its list; a link says what a press opens.
- A definition may ask for a dot a person (`dots`), a bar on the screen alone (`show: "screen"`) and shares standing side by side for each line (`each`); the Excel file does not change. No figure or rule changes, no migration.
- Hadi 0.21.0: figures bolder than dashes, whole heads on narrow columns, lines between many columns.

## 2026-12-27 afternoon 100, Riyadh (the logo in motion, the 3D way in and new models in the menu #1350)

- Deploy note: no migration, no figure changed. Way back: release 99, master `73894c26`.
- **The logo in motion and new models in the menu** (#1350): the menu's signs are rendered models now (a calendar, a transformer with its fins and bushings, a plan board, a gauge, gears) in painted steel, copper and porcelain, larger, the page on screen's one lit. The company's logo stands over the menu in its own drawing and moves calmly; on the first page of a visit its letters come out of the depth to their place, for about a second, over a page that loads under them. The sign-in shows a transformer being made. No motion where the device asks for less. No migration, no figure changed.

## 2026-12-27 afternoon 99, Riyadh (charts where a table made you work it out #1333; tables read easier, Hadi 0.20.0; the assistant's sets for work, finished and plans #1332)

- Deploy note: no migration, no recorded figure changed. Way back: release 98, master `b875b0f7`.
- **Charts where a table made you work it out** (#1333). No figure, rule or calculation changes; every bar is a figure the app already had.
  - One order, and Setup › Parts maps (**Enough for**): the whole units each key part's pieces make beside the units ordered, the shortest first, station by station.
  - Plans: how each month's plan came to what it asks for, from the first plan to the plan now, a step a day; the week by its days, asked and finished, and how much of what is left came from earlier weeks.
  - Today: a department's share opens its components against their target; its rows are one press further.
  - Orders, To push: each order's components as small bars, the one that holds it marked; the names and figures under the mouse or a press. The type stands under the order's number.
  - Records, stops: the hours by machine and cause over the table.
  - Reports: within a line, a component and a shift keep one colour on every chart, on the screen and in the Excel file, whichever came first; a stack keeps one order; a chart draws up to eight series (a machine that made seven components showed six), and a stack of more sums the smallest as Other, so its bar is the whole (painting and welding left them out).
- **Tables read easier down their columns** (Hadi 0.20.0): a table of ten columns or more, or with heads in two lines, has a thin line between its columns, darker heads and bolder figures; a cell with only a dash is pale.
- **What is worked on, what finished, how the plan stands** (#1332): six more sets for the assistant and the reports, read off the Orders and Plans pages' own feeds: the orders worked on and by which machine, the finished orders and which finished, the month plans with their pace, what changed in them, the week plan by order and component. Three lines; the week plan is the transformers' alone. No migration, no figure changed. The week's rows carry the day each is likely to go out and how many fit by the week's end, as the page shows them (#1338).

## 2026-12-27 afternoon 98, Riyadh (scrap and rework have a name #1327)

- Deploy note: no migration, no recorded figure changed. Way back: release 97, master `04b28cef`.
- **Scrap and rework have a name** (#1327): extra work takes two more kinds, Rework (a step done again: studs, grinding) and Scrap (pieces thrown away, never taken off the good ones). They stand beside the machine on Today and in Work on no order, each with its count. The kind of an extra work row is changed from its menu on All rows, one row or several, or by Claude; its quantity and its day stay, the old kind is kept in Change history. No figure changes.

## 2026-12-27 afternoon 97, Riyadh (the day each line of the week is likely to leave #1338; an older day shows only its own work #1334; the assistant's panel, not connected yet #1330)

- Deploy note: no migration, nothing recorded changes. The engine's version moves to B29, so the stored days are written again in the background for some minutes. Way back: release 96, master `dfffc5d9`.
- **The week says when each line is likely to leave, and what fits** (#1338, ADR 0144, R028 to R030): Plans, The week has a column Likely out beside the sheet: the day the plant is likely to reach (the sheet's day and the delay of the last four weeks, learned from the MTR) and whether the stations reach it by that week's end at their pace; the head says how many components fit and which stations are full. In the Excel too, and for the assistant's tools (`get_week_reality`). Nothing on the sheet or the orders changes. Transformers alone: the other lines' plans carry no week.
- **An older day shows only what was recorded up to it** (#1334, ADR 0143): its stage cells, parts and plan status no longer hold work made after it, so the forecast accuracy and the on-time delivery by the oven day are checked against what was really made by then (both go down). The weeks that are over ("week 50 ended at") go down to what was finished by their end. Every other figure of today's pages, every order's Done and the production of every day are the same. The pace of a station counts the day a component finishes once, not twice, so some queue days and finish days in the Production flow report move. The engine's version moves to B29, so the stored days are written again by themselves.
- **The assistant's panel** (#1330, ADR 0142): beside every page once the assistant is connected, and not there before. Questions and answers with their figures, links and sources, the rest of an answer on a press, the kept conversations (find, pin, name, remove), three questions ready for the page, the rows ticked on it; Setup, Factory settings has what it cost this month and its limit. No migration, no figure changed.

## 2026-12-27 afternoon 96, Riyadh (the dark look is a charcoal #1342)

- Deploy note: no migration, no figure changed. Way back: release 95, master `762b5690`.
- **The dark look is a soft charcoal** (#1342): ground, tables, heads, lines and grey words have no green in them any more, the reds and ambers are calmer, and the grey words are lighter than before. Green stands only for a press, what is chosen and "good". The light look and what is printed do not change.

## 2026-12-27 afternoon 95, Riyadh (Orders, Plans and Today as pages that end in a decision #1324 #1325 #1326; the round menu #1331; the assistant's knowledge #1337; a double press #1339)

- Deploy note: no migration, no recorded figure changed. Way back: release 94, master `1add93ad`.
- **Orders opens on which orders to push and who to call** (#1324, ADR 0141): the late orders of the three lines under the department to ask, with the part numbers that hold each and the day it is expected; one reason for a whole group. Under them what will be late, what Area 2 has to take, what is finished and not closed, and the rest. Handover is no page of its own: its lists are inside Orders, and the old addresses open them.
- **Plans, a page of its own** (#1325, ADR 0141): where each line's month ends at this pace, what it needs a working day and what it makes; what was added and cancelled and on which day; what is left by type, a line at a time; the working days of queue at each station; the late orders day by day; how the week goes. Every plan and the week plan moved here from Orders, the old addresses open them. **Compare with a list**: paste a list you were sent and see what is only there, only here and different; it changes nothing. No figure or rule changes. **The week reads in 8 columns, not 27**: a component is one cell, "13 left, welding", and a press opens its stations; All stations keeps the whole table. The page's question is for screen readers alone and the picks stand in the top bar, on Orders and Plans.
- **Orders: Working now and Finished** (#1324): two views beside the orders to push. The first lists the orders the papers of the day worked on, by which machine or station and how many pieces, what is left and the next station. The second lists what is finished and says which finished: made and waiting for Area 2, handed over, or made.
- **Today opens on the machines of the day, and Records is inside it** (#1326, ADR 0141): each machine, day and night, beside its usual day, its stops and what it made on no order. Above them four questions answered in their place: the papers that have not come in, the rows that need an answer, the shifts with no attendance, the work on no order. All rows, and People and stops, are its other two views; the old addresses open them.
- **The round menu** (#1331): the mouse's wheel, Ctrl and ".", or a finger resting on a row. On an order's row what is done to an order, on a machine's or a recorded row what its page offers, elsewhere the pages, the search and the size. Nothing stands in it alone, and typed work is asked about before it leads away.
- **A paper is asked for by machine and shift** (R025): one that wrote in that shift on 8 of the last 10 working days. No figure changes; "Did not work" or "Coming" closes the question.
- **The report's "pieces on no order" warning counts its own day** (R013), not every day since the start.
- **"Will be late" names a transformer order as soon as it is expected after its due day** (R015), not only in the last 3 working days. Panels and meter boxes, the reports, the KPIs and the morning alert are as they were. No production figure changes.
- **One order can be read as a map** of its components, their stations and what each waits for (from #1318).
- **A double press lands on nothing** (#1339, Hadi 0.19.1): after "Keep editing" the second press of a double one no longer ticks a box or presses a button that moved under the hand, nor opens another cell after a cell's own question.
- **The assistant knows the app and the page** (#1337, ADR 0142), still behind the pages: it explains every word, rule, page, figure, report and paper form out of the app's own documents and the cards over its words; a question carries the page, its filters and the rows picked; three questions stand ready for each page. No migration, no figure changed.

## 2026-12-27 afternoon 94, Riyadh (a card says what a word means #1317)

- Deploy note: no migration, no figure changed. Way back: release 93, master `29513d8f`.
- **A card says what a word means** (#1317): rest the mouse on a worked out column or a state (a finger: tap it; the keys: ?) and a small card says how it is counted, its rule and where it comes from, on Today, Orders, one order, Records, Handover and the checks. A word that says itself has none.

## 2026-12-27 afternoon 93, Riyadh (the menu at the side #1316; the assistant's part behind the pages #1329)

- Deploy note: one add-only migration (four empty tables), nothing dropped or rewritten; no figure changed. Way back: release 92, master `f71af2d0`.
- **The menu stands at the side** (#1316, ADR 0140): the five pages at the side with 3D signs, each with what waits there, Setup and the account under them; no bar on top, so a page begins higher. On a phone the pages stay at its foot with the same signs.
- **Quicker work in the tables** (#1316): an open panel goes to the next and the row before with its arrows and keeps the width it was given; ticked rows show their sums; a table opens over the whole screen; the size of the words and rows is chosen in the account's menu and kept on the account. States are a sign and a word.
- **Hadi 0.19.0** (#1316): "Keep editing" never sends a form. The heavy views load when they are opened. No figure, rule, right or stored row changes.
- **The assistant, the part behind the pages** (#1329, ADR 0142): nothing on the screens yet. It reads the reports' sets, writes no figure and no name of its own, keeps its talks and counts its cost against a month's limit. Not connected until the relay's container is made (DEPLOY.md). One add-only migration (four new tables).

## 2026-12-27 morning 92, Riyadh (a model made before its order counts in its day #1321)

- Deploy note: one add-only migration (`FactDept.noOrder`), nothing dropped or rewritten; the engine's version moves to B28, so the stored days are written again by themselves in the first minutes. Way back: release 91, master `9fe19d52`.
- **A transformer model made before its order is on the plan counts in its day** (#1321, ADR 0139): a paper that names only such a BoM is in the department figures and their Achieved, on no order ("no order for <BoM> yet"; the rows "No order yet" behind a figure), and counts on its order, once, when the plan holds it. Records and the Data checks ask for the order. Two recorded days change: 13-12 (painting: tank 24 -> 27, top cover 24 -> 27) and 26-12 (welding: core 31 -> 33, fins 28 -> 37; shot blasting: core 36 -> 38; the cut pieces of the model). The cutting units and percentage stay as they were.

## 2026-12-26 evening 91, Riyadh (the speed #1314; the old check before `master` out #1312)

- Deploy note: no migration, no figure changed. Way back: release 90, master `ab96330b`.
- **Pages open two to three times faster, most of them more** (#1314, ADR 0138): the calculations run beside the server and no longer hold the other pages; the Log, the MTR, the checks and an order's expected finish are worked out once per change. On the trial copy: one order 2.4 s -> 0.1 s, Today 0.5 -> 0.1, Records 0.3 -> 0.1, the checks 0.55 -> 0.16; the first opening of Today right after a write 9.7 -> 5.4 s. No figure, rule or screen changes.
- **The old check before `master` is taken out** (#1312): `hadi-gate` no longer waits for a yes written on GitHub. The tests, the build and the review by another reader stay before every release. Nothing in the app changes.

## 2026-12-24 evening 90, Riyadh (Hadi 0.17.5 #1310)

- Deploy note: no migration, no figure changed. Way back: release 89, master `809fb26b`.
- **Hadi 0.17.5** (#1310): with a finger and with a mouse, the second press of a double one no longer falls on what lay under the window that closed (the menu at the foot, or a button). The library's bar for saving now stands above that menu; no page of the app has that bar. Two presses on a records row still open its fix form, also where the photo opens over the row.

## 2026-12-24 evening 89, Riyadh (master `809fb26b`: the meter box press figure's word #1305)

- Deploy note: no migration, no figure changed; the engine's version moves to B27, so the stored days are written again by themselves in the first minutes. Way back: release 88, master `03927b11`.
- **The meter box press figure says what was pressed** (#1305): the Daily Report reads "N Box" only for the box itself; a day of top plates reads "740 pcs", not "740 Box". The figures and Achieved are the same.

## 2026-12-24 evening 88, Riyadh (master `03927b11`: Hadi 0.17.3 #1306)

- Deploy note: no migration, no figure changed. Way back: release 87, master `f2059700`.
- **Hadi 0.17.3** (#1306): on a phone, a press on the message at the foot no longer presses the button under it; a question starts on Cancel, and a double press answers one question only; after Cancel the keyboard stands where it was (not yet after the right-click menu).
- **Machine stops: Cancel keeps the ticks** (#1306): asking to delete ticked stops and pressing Cancel no longer clears what was ticked.
- **The shift buttons are 44 px high on a phone** (#1306).

## 2026-12-24 evening 87, Riyadh (master `f2059700`: the phone, a small laptop, and what was left of the old pages #1298)

- Deploy note: no migration, no figure changed. Way back: release 86, master `fea7e19c`.
- **Orders and Records are cards on a phone** (#1298): the quantity, the due day, how late and why stand in the card, in place of a table that moved sideways; the picks above are one line; pressing Details opens the row.
- **Nothing cut on a small laptop (1280 px)** (#1298): Orders, the delay record, Records, the MTR's rows, the data checks and the change history fit their columns. By order on the meter boxes, with its eight components, and the stops over 30 days still move sideways.
- **A BoM pasted from Excel with no heads is read as a BoM**, no longer as an FG (#1298).
- **An old link to one order** (`/tracker?mo=`) opens that order (#1298).
- **The API's guides and tools name the pages as they are now**, and code nothing used any more is out (#1298).

## 2026-12-24 afternoon 86, Riyadh (three things of the old Orders pages back #1301)

- Deploy note: no migration. Way back: release 85, master `279ee2ca`.
- **Several departments at once in the Weekly plan** (#1301): the columns, the heads, the print and the Excel follow them; all of them is the whole plan.
- **The orders on the week plan in the list** (#1301): By order has "On week N's plan", says it on a BoM's group and in the Excel; the same orders as the Weekly plan in work that day.
- **A reason written in the Delay record** (#1301): for the ticked late orders or for the one open beside them, on the newest recorded day.
- **All the checking comes before a release** (Beda 24-12): `CLAUDE.md`, `docs/release.md`.

## 2026-12-24 afternoon 85, Riyadh (master `279ee2ca`: the new pages take the old ones' addresses #1296)

- Deploy note: no migration; no table, row or photo is touched. Way back: release 84, master `8aaa6617`.
- **The new pages are the app, and the old ones are gone** (#1296, Beda 24-12, ADR 0137): Today, Orders, one order, Records, Handover, Report, Setup and the sign-in open at today's addresses, all on Hadi's own components (0.15.1, one copy); an old address, and `/new/...`, opens its new place with the same day, line and search. The old pages' code, their kit and Tailwind left; no table, recorded row, photo, report or figure changed. What the old pages did and the new ones do another way or not at all is listed in `docs/product.md`, "Left out at the swap".
- **Built before the old pages went** (#1296): the closed orders in By order; "No parts map" opens the map; the recovery plan and the promised day in the Orders file; one order opens at once after a save and its expected finish follows; the LV panels' and meter boxes' plan rows in one order; a SOI on the closing log opens its orders; the sum of the ticked attendance rows and stops; E on several ticked rows; Install the app, and Sign out on every device, in the Setup menu.
- **A table's look through the API** (ADR 0137): `get_table_looks` and `propose_table_look` read and set the same layout the page keeps; the older tools for saved views, colour limits and layouts are gone (nothing was stored through them).
- **The late orders on each station** (#1296): By station says beside each station how many late orders wait there, as the old list did.
- **Found by the readers and mended** (#1296): a double press in Records is about the row pressed first, wherever the second one lands; the Production report opens on the day picked on the page before; an answer given on a row can be taken back; a SOI on the closing log opens its own line.

## 2026-12-24 afternoon 84, Riyadh (master `8aaa6617`: the app's own errors kept #1292, a check before `master` #1295)

- Deploy note: one add-only migration (`ErrorLog`), nothing dropped or rewritten; the release before runs beside it. Its one read right (`ai_reader` on `ErrorLog`) has Beda's yes of 24-12. To go back: release 83, master `6c0c1722`.
- **A check before `master`** (#1295, Beda 24-12, Hadi 0.17.0): a release passes only when each of its pieces was tested and reviewed (`.github/hadi-gate.mjs`, `docs/hadi.md`). No page, figure or data changed; commits to `dev` stay as they were.
- **The app's own errors are kept where Claude reads them** (#1292, Beda 24-12, ADR 0136): a server error is one counted row per version in `ErrorLog`, cleaned of addresses, keys and rows' values; read with `query_database` after a release. No page changed.

## 2026-12-24 afternoon 83, Riyadh (master `6c0c1722`: the new pages to try beside today's #1287-#1289, two people on one row #1291)

- Deploy note: no migration, no engine or data change; today's pages keep their addresses. To go back: release 82, master `e0806fb`.
- **Records in the new pages** (#1287, Beda 23 and 24-12; `/new/records`, today's page did not change): seven views. To look at (the rows that ask, by machine and shift, the photo beside the row, the answer in it; a photo is marked reviewed after its last answer; "Extra, right"), All rows (typed, pasted, fixed, voided as before), Papers (where each paper's pieces went, no piece lost), Machines (the last 7 days against each one's usual day), Outside the plan (each kind alone, by machine), Attendance and Stops (7 and 30 days too).
- **Today and Handover in the new pages** (#1288, Beda 23 and 24-12; `/new/today`, `/new/handover`, today's pages did not change): Today opens on "Decide first", the three lines together, the most harmful first (late, will be late, a month plan that will not finish, pieces on nothing or waiting for a part, machines that stood long, work outside the plan), each with one link to the page its figure is from; then the four steps and each line by its types. Handover opens on what is painted and still here, the late first, with Copy; To log, the closing log, what was closed and the MTR's rows are its other views; marking a row closed can be undone, and one closed on the ERP by mistake opens again. A piece waiting for a part counts once, at the stage where most of its part stand. Every view of Handover prints. Orders, By order: filter by type and by reason with counts, and closest to finished first. The menu counts the orders to give to Area 2.
- **The Report in the new pages** (#1289, Beda 24-12; `/new/reports`, today's page, the definitions, the Excel files and the figures did not change): each report with its pages on top, its filters, the sheet and "Before you send it" beside it; the data checks with their own views (to correct, accepted with who and why, do the totals agree); why an order is late takes its recovery plan and expected day on One order too. **A repair that counts on today's page too:** the figures written on the bars of a stacked chart (Machine performance) stood on another day's bar once a day had an empty part; each now stands on its own bar with the day's whole on top, and the days read "22 Dec". The bars themselves, the tables and Excel were right.
- **Setup and the sign-in page in the new pages** (#1289, Beda 24-12; `/new/admin/library`, `/new/admin/history`, `/new/admin/users`, `/new/login`; today's pages did not change): the parts maps as a tree (component, line, its single parts), searched, and changed line by line with what each change moves shown before it is saved; the same map stands inside one order; the factory settings, the forms with their codes, PDF and Excel beside the list, the change history and the accounts. In Records, a part missing from its map is added from the row that names it. A parts map's change is said in its own words in the history ("Voided a line of the parts map").
- **The Report and Setup pages after their review** (#1289, Beda 24-12): an order's parts map is the one its papers count by (its own, its design's, its FG's or its line's), never another product's; the whole report prints; a period steps back and on; a table says Total and how many rows a filter leaves; a row of Setup shows its changes, and a parts map's change says each figure before and after; a new API token is not lost by closing its account; Setup's lists are cards on a phone.
- **How the app is tried, released and taken back, on one page** (#1290, Beda 24-12; `docs/release.md`, no code): what stands ready, how each of Hadi's 24 lines did on the new pages, and what is missing before it may release by itself.
- **Two people on one recorded row** (#1291, 24-12; Records, today's pages and the new ones, the three lines): a page read before someone else's change no longer puts their figure back. The save is refused and says what the row holds now; a fix, several rows together, attendance and their undo.
- **The map a paper counts by** opens from a row of Records on the LV panels and the meter boxes too (#1289), today's pages and the new ones.
- **Security updates of what the app stands on** (Beda 24-12): Next.js 16.5.3 (the makers' release of 15-12) with its image library, and two small packages. No page, figure or right changed. The automatic check of the packages had said nothing of it, so before a release the versions are held against their makers' own security pages too.

## 2026-12-24 morning 82, Riyadh (master `e0806fb`: a transformer unit waits for its core frame's blasting #1282)

- Deploy note: no migration. The rule's day, 2026-12-23, was written on the core frame's Shot Blasting step right after the deploy; the 20 recorded days up to 22-12 kept their figures. To go back: blank that cell; or release 81, master `1e82c72`.
- **A transformer unit waits for its core frame's blasting, from 23-12** (#1282, Beda 23-12, ADR 0135): an order's units done are held to its core frames blasted from the day written on that step (Setup › Factory settings › Routing). No figure of a day before it moves. An order that waits only for it shows the core frame at Shot Blasting in the Missing parts report and the kit readiness.
- **The final report's total decides a meter box main door** (#1282, Beda 23-12; guide text, no code): from 23-12, when it differs from the grinding on the step sheet.

## 2026-12-23 night 81, Riyadh (master `1e82c72`: the new Orders pages to try at `/new` #1279-#1281)

- Deploy note: no migration, no facts rebuild, no engine change; today's pages, addresses and figures stay. To go back: release 80, master `1748f37`.
- **The new pages have their place** (#1279, Beda 23-12, ADR 0134): `/new`, opened from Setup › New Orders page (trial), in Hadi's newest version, on the same data and rights. Today's pages, addresses and figures did not change.
- **One late list and what is ready at each station** (#1280, Beda 23-12): the reads the new Orders page stands on; the late orders are the Report's own, on every recorded day. No page shows them yet and no figure changed.
- **The new Orders page opens by station** (#1281, Beda 23-12; at `/new/orders`, today's Orders page did not change): what is ready in front of each station on the three lines, the late first, with search, print, Excel, and columns, widths and saved views kept on the account. Tick several late orders and give them one reason from the list; an action or expected day written before stays. Hadi 0.15.0 for the new pages.
- **The delay record in the new Orders page** (#1281, Beda 23-12; `/new/orders?view=delays`): an order a row on the three lines (still late, back on time, finished), its every note beside it; the search looks in all the notes. Guide for recording papers: units beyond a planned model's orders are production, an unclear figure is recorded and marked hard to read (text only).
- **Orders, an order a row, in the new pages** (#1281, Beda 23-12; `/new/orders?view=order`): late, will be late (due within 3 working days and expected after it), no reason yet; groups by station, BoM, week or due day; filters by where it is held, status, plan month and week; under "Held at" the parts the held component waits for and its larger pile further on; one reason for the ticked late orders; print and Excel. No figure changed.
- **One order in the new pages** (#1281, Beda 23-12; `/new/trace`), on the three lines, for an order or a BoM: one sentence on top (what is left, how late, the parts that hold it, when it is expected), its figures, each component's stages with the missing parts named and its expected finish against its due day, the parts under it, the handover and every reason written on it; its papers, orders, plan rows, closing rows and history open from the buttons, the reason is picked from the list. Its parts map still opens in Setup.
- **The redo's three documents** (#1281; docs only): `docs/product.md`, `docs/system.md`, `docs/checklist.md`, every example made up.
- **A note never clears an older one** (#1281): the delay note form opens on the reason, plan and expected day that stand now, after one reason was given to several orders too.
- **The new pages compared with today's** (#1281): `npm run compare:new` holds every figure of the new Orders pages against today's, on every recorded day and the three lines.
- **The weekly plan in the new pages** (#1281, Beda 23-12; `/new/orders?view=week`): one week by oven day with one search box, the rows a day has finished folded with their count, how much of the week is finished and what the weeks before ended at, each component's total over its columns; it fits a 1280 screen with no sideways scroll. The rows and figures are today's page's; Left is the order's whole units, as By order says, and an older day shows the week as it stood that day.
- **The plans in the new Orders page** (#1281, Beda 23-12; `/new/orders?view=plans`): each month plan of the three lines with its file and the day it came, its orders, planned, made, left, late, and what was added, changed and cancelled since; press one for all that happened to it, day by day and row by row. Under them the transformers' week plans: when each came, its lines, and how much of it was finished by its own last day. Print and Excel. Complete from 9 Dec, the first day the app keeps a file for an order. Hadi 0.15.1 for the new pages: the Total row and lists inside a dialog mended.
- **The MTR sheet comes in through Claude's scheduled task** (Beda 23-12; docs only, no code): four times a day except Friday, through the API; n8n's hourly call is being switched off, not deleted (`docs/features/23-mtr-sync.md`).

## 2026-12-23 evening 80, Riyadh (master `1748f37`: attendance and stops recorded once #1277)

- Deploy note: no migration, no facts rebuild. To go back: release 79, master `6628442`.
- **Attendance and machine stops are recorded once** (#1277, Beda 23-12, ADR 0133), on the three lines, from the pages and through the API: an attendance row that looks recorded already (the same machine in both notes, or the same figures for that shift and department) and a stop with no clock time on a machine that already has one in that day and shift are asked about before they go in; tick "Record anyway" when it is another crew or another stop. The same when a row is corrected, a stop ended or a voided attendance row put back. What was recorded before, every figure's rule and every right stay as they were.
- The tests that need a database now run before each release, and stop it when they cannot run.

## 2026-12-23 midday 79, Riyadh (master `6628442`: the top bar's gaps #1275)

- Deploy note: no migration, no facts rebuild. To go back: release 78, master `2577835`.
- **The top bar's gaps are even** (#1275, Beda 23-12): the line under a page ends with its count, and the names stay put when a count comes or the page changes. A page with nothing waiting says so quietly ("0 missing") in place of an empty hole.

## 2026-12-23 midday 78, Riyadh (master `2577835`: Hadi 0.5.2, figures that say how they are worked out #1273)

- Deploy note: no migration, no facts rebuild. To go back: release 77, master `3f64b67`.
- **Hadi 0.5.2** (#1273, Beda 23-12): rounder corners, softer shadows, a blurred page behind a dialog, and menus that rise a little as they open, on every page in both themes. No figure, filter, right or address changed.
- **A main figure says how it is worked out**: rest the mouse on it, or tap its sign, on Today, one order's page and Handover: what it counts, its sum, the rule and where it comes from. Report, its Excel file and "Actual against plan" are left as they were.

## 2026-12-23 morning 77, Riyadh (master `3f64b67`: one Orders page, the review of the five pages #1270 #1271)

- Deploy note: no migration, no facts rebuild. To go back: release 76, master `aff0a11`.
- **One Orders page** (#1271, Beda 23-12, ADR 0132): the weekly plan, the delay notes and the BoMs are views and a grouping of Orders. A late order's reason is a column, written from its row beside the list; the stations with late orders come first, an order nothing is made of is one low line; the filters stay in sight while the page scrolls. Old addresses open the new places.
- **The review of the five pages** (#1270, Beda 23-12), on the three lines:
  - **Records**: a fix opens beside its paper, the part and its Parts # on top and the cursor on the quantity; **Reading is right** beside Quantity is right (kept in Change history, the row's other reasons stay); a button beside each reason, a reason repeated for one BoM written once, the papers of the day folded on one button, every number says what it counts, no sideways scroll at 1280. On a phone the missing papers and the rows to check come first. Attendance names each row's paper and leaves out a column nobody has a figure in.
  - **Handover**: Log all says how many rows, orders and pieces before it logs, one tick picks all or none, and Undo takes back what was just logged. The four steps are one low strip.
  - **Delay notes** and Today judge lateness on the same day; an order's page says up to which day its papers and its deliveries are counted. An order past its day that is not late says why ("off the weekly sheet"), one made in full says what is still to deliver.
  - The weekly plan names its components and stages in full, with no sideways scroll at 1440. One line switch in words. The top bar keeps the counts' place, and the search keeps what is typed before it opens.
  - Fixed: the lines of the part blocks inside the LV and MB plan sheets ("Required, Now at", "2000, Painting · 457 to paint") were listed as open orders. Orders and Today count the real orders only.

## 2026-12-23 morning 76, Riyadh (master `aff0a11`: the pages arranged by Hadi's guide, `hadi-ui` 0.3.1 #1267)

- Deploy note: no migration, no facts rebuild. To go back: release 75, master `b733cfb`.
- **The pages follow the guide of `hadi-ui` 0.3.1** (#1267, Beda 23-12; the library's look itself did not change), on the three lines:
  - **Orders**: one table with a row per group, so the columns line up; the column heads and the open group's name stay in sight while the page scrolls. On a phone the lesser filters stand behind Filters.
  - **Handover**: every painted order not on the MTR is in the table, down to the window's foot (a phone keeps the first six and "Show the other").
  - **Records**: Excel and PDF beside the filters, the MO on one line with what became of it under it, tighter paper rows: more rows on a screen.
  - **One order**: its name, marks and buttons are one row. One-line messages are sentences, not cards. Delay notes show the note itself where no reason was given, not a dash over it.
  - Fixed: Back from an order opened after a press on the list at the side stayed on the order; a print of the orders used a third of the paper.

## 2026-12-22 night 75, Riyadh (master `b733cfb`: the report uses the window, tables keep their height #1265)

- Deploy note: no migration, no facts rebuild.
- **A table beside a longer column jumped between two heights (Records) or stopped short of the window's foot (Report)** (#1265, Beda 22-12): what stands beside a table is no longer measured as under it (`TableFill`). The checks beside a report, the papers of the day and the lists beside the orders stay in the window and scroll on their own, so no empty space is left under the table.
- Report: a narrower left column, less room lost round the sheet, its tabs one bar at the window's foot; a cell's second line stands on its column's edge and a date or a code keeps to one line.

## 2026-12-22 night 74, Riyadh (master `6128190`: one look with the other applications: Hadi, the modern look #1263)

- Deploy note: no migration, no facts rebuild. To go back: release 73, master `1e69364`.
- **One look with Beda's other applications: Hadi, the modern look (#1263, Beda 22-12, ADR 0131)**, on every page and the three lines, light and dark, laptop and phone:
  - Tables, groups and figures stand on white sheets with soft corners on a quiet ground; buttons, switches, tabs, badges, fields, lists, the calendar, menus and dialogs are drawn by the shared library `hadi-ui` 0.3.0 (`vendor/`). What waits on each page of the top bar is a badge.
  - No figure, filter, address, right, Excel file or stored row changed; column orders and widths, keys and right-click menus work as before.
  - A print from the dark theme now takes every light colour (the station bars printed dark).

## 2026-12-22 night 73, Riyadh (master `1e69364`: the five pages, part 3: Report, the top bar, the old screens gone #1258)

- Deploy note: no migration, no facts rebuild.
- The app in five pages, part 3 of 3 (#1258, Beda 22-12, ADR 0130), on the three lines:
  - **The menu** is Today, Orders, Records, Handover, Report across the top, with what waits on each, the day and the shift, the search, and one Setup button (parts maps, factory settings, forms, users, change history, the account). A phone has the five pages at its foot. No sidebar.
  - **Report**: the export and what to check before sending it on the left (each check with the link that fixes it), the report as its Excel file opens it on the right, its sheets as tabs at the foot. The Excel file did not change, but for its links, which open the new pages.
  - **Orders** holds the weekly plan, the delay notes and the BoMs as its views; the data checks of every day are Report's.
  - **Gone:** the Dashboard, Plan Tracker, Log, Shifts, Closing and Closed dashboard screens and the code only they used. Every old address opens its new place with the same day, line and search. No recorded row, right or figure changed.
  - Setup's pages have the same look; how they work did not change. The rights on Users are named by the new pages.

## 2026-12-22 evening 72, Riyadh (master `c1ef612`: the five pages, part 2: Records and Handover #1257, one look #1260)

- Deploy note: no migration, no facts rebuild.
- The app in five pages, part 2 of 3 (#1257, Beda 22-12, ADR 0130): two more pages in the menu, on the three lines; the old screens stay until part 3.
  - **Records**: the papers of the day by department and shift (in, missing, "1 of 2"), the rows that need a look counted by reason, each with the one button that answers it (Add to the map, Quantity is right, Fix the row), the rest folded; the paper's photo beside them. Attendance and Stops are its tabs. Everything the Log did on its rows works here: typing, pasting, fixing, voiding, the menu, the keys, a period, Excel, Day reviewed.
  - **Quantity is right**: an unusual quantity read again and right as written leaves the list, until the row's quantity changes (kept with the accepted findings).
  - **Handover**: the four steps out (painted and not on the MTR, on the MTR and not logged, logged and waiting for its ERP number, closed), the painted pieces still in our area to copy as a list, the finished rows ticked and logged together; the Closing log, what was closed and the MTR's rows behind the steps.
  - No figure changed. The Closing log's own period is `?log=` in the address now (was `?day=`, the page's day).
- **One look on every page (#1260):** one ground with no framed cards, rules in place of boxes, two text sizes, ink for a choice and green for what is made, light and dark. An order's parts and a row's history open in a panel beside the list, which stays usable (`components/SidePanel.tsx`); on a phone it takes the page. A question before something final names its two answers and starts on the safe one.

## 2026-12-22 evening 71, Riyadh (master `43c5e5f`: the five pages, part 1: Today, Orders, one order #1256)

- Deploy note: no migration, no facts rebuild.
- The app in five pages, part 1 of 3 (#1256, Beda 22-12, ADR 0130): the menu opens with two new pages, on the three lines; the old screens stay until part 3.
  - **Today** (where the app opens): the day's four steps (papers in, rows to check, the report, the handover), where the work is waiting on each line with the last 7 days against the target, the late orders by what holds them, why they are late, and the shift.
  - **Orders**: every open order under the station it waits at (or its week, or its due day), each component a bar of its stages, the stage that holds the order amber; search, late only, status, plan month, saved filters, Excel with every stage.
  - **One order** (Trace's address): the orders waiting where it waits beside it, its figures, what each component needs next, its delay notes (a note that says done while units are open is said) and its handover; its papers, plan rows, parts map and closing rows behind buttons.
  - One day and shift for these pages, in the address and on every link; the app's colours and font are the new look's (Archivo, a white page).
  - No figure changed. A known difference: an order due on the day itself is not late here, while the Plan Tracker calls it Delayed.

## 2026-12-22 afternoon 70, Riyadh (master `4a7d255`: screens tidied after the review #1254)

- Deploy note: migration `quality_accepted` adds a table only (no backup needed); no facts rebuild; the Production report's Search page goes last on the screen by the API after the deploy.
- Screens tidied after the 22-12 review (#1254, Beda "كل تعديلات الشاشات"):
  - The bar's filters are never cut: a bar that does not fit goes whole to the second row, on a laptop and on a phone; the search box's icon no longer lies over PDF, the sidebar shows down to its last page on a short window, a table's enlarge button stays off its last column's head, and "21 units + 54 pcs" lines up as a figure.
  - Reports has no Catalog page any more (`/reports/catalog` opens Reports). A report's page may be last on the screen while its sheet keeps its place in the Excel file (`screenLast`): the Production report opens on Daily Report, its Search last.
  - Plan Tracker Summary: a column that says nothing on the rows shown (no customer, no delivery, one same status) is left out.
  - Log › Delays: one row per MO, its latest note; the older ones unfold under it.
  - Log › Data quality: findings alike are one row that unfolds; a finding may be accepted with a reason (it leaves the list and its counts until one more like it comes, Show › Accepted lists it and puts it back; API card `propose_quality_accept`). Migration `quality_accepted`: a new table only.
  - One name for a meter box's and a panel's part on every screen, report and Excel file: Box assy, Main doors, Hinge cover… (was BODY, M. D., HNG COV in some places). One rule `lib/domain/componentName.ts`; what is stored, typed and given by the API keeps the plans' keys.

## 2026-12-22 morning 69, Riyadh (master `2e60155`: Requests left the app #1252)

- Deploy note: no migration, no facts rebuild.
- Requests left the app (#1252, Beda 22-12): the screen and its menu entry, the API tools `get_requests` / `propose_request`, the `requests-due` part of `get_alerts` and the report source `requests`. The requests already kept stay in the database, unused; no migration.

## 2026-12-22 morning 68, Riyadh (master `02fb6a0`: Daily Report, a meter box cell reads one total again #1249; its click-through by BoM #1250)

- Deploy note: no migration, no facts rebuild; the definition (tables by BoM, the cells' second colour rule out) goes in by the API after the deploy.
- Production report, Daily Report: a meter box Cutting / Pressing / Bending cell shows its one total again ("1,500 pcs"), on the screen and in the Excel file; #1247's parts in the cell are taken out (Beda 22-12). The click still opens the parts by name with their Day / Night columns, and the CT meter boxes table stays (#1249).
- Production report, a figure's rows (Sources, Figure rows): Units made and Pieces of the day are a row a BoM (an LV / MB one its FG), never a row an MO; done, qty and left over all the BoM's MOs. Pieces of the day says each shift's share on every line (it was empty for TR and LV). Sources `moStages` `design`, `designPlan` / `designDone` / `designLeft` (`designStages`, `lib/tracking/facts.ts`), `deptPieces` `design` (#1250).

## 2026-12-22 morning 67, Riyadh (master `1146afe`: Daily Report, a meter box cell of several parts names them #1247)

- Deploy note: no migration, no facts rebuild; the cells' colour rule goes in by the API after the deploy.
- Production report, Daily Report: a meter box Cutting / Pressing / Bending cell of several parts shows each part and its pieces, a line each, in the cell itself ("Incoming TB mounting plate: 462", "Box: 284"), in place of one sum ("1,500 pcs"); a cell of many parts writes them shorter, and past what an Excel link shows (250 characters: a week of BODY cutting) ends with "Others". On the screen and in the Excel file, for the day and shift picked and over a period; a cell of one part keeps its figure, the click still opens its rows. Source `departments` `parts`, one rule `partsCell` in `lib/domain/reports/days.ts` (#1247).

## 2026-12-22 morning 66, Riyadh (master `4052607`: Pieces of the day, one row a part by name #1245)

- Deploy note: no migration, no facts rebuild; the definition's Day shift / Night shift columns go in by the API after the deploy.
- Production report, Pieces of the day (Sources, Figure rows): one row a part, its name from the parts map beside its number, with what the day and the night shift made (a row a paper read as the same part twice: Part 12, 330 night and 132 day); source `deptPieces` `day` / `night`, a period adds up per part (#1245).
- Definition only (API, no code): Daily Report has the table CT meter boxes · extra work under the meter boxes' departments (extra work rows whose item says CT meter), for the day and shift picked; not counted.

## 2026-12-22 morning 65, Riyadh (master `6202407`: an LV Bending figure opens its rows #1243)

- Deploy note: no migration, no facts rebuild.
- Production report: the LV Bending figure of a USS MO (its bending = its cutting, ADR 0104) opens the MO's rows: the units table's Bending row carries what the cutting added on the day, on the screen and in the Excel file (it read 10 over an empty table on 21-12) (#1243).

## 2026-12-22 morning 64, Riyadh (master `42b4890`, dev `8ce3900`: MB cutting / bending in the day's pieces, every Excel sheet follows its Day cell #1241)

- Deploy note: no migration; engine B26 rebuilds the facts.
- Production report (Daily Report): the meter box Cutting and Bending cells show the day's own pieces ("3,046 pcs"), never units completed with earlier days' pieces; Achieved reads the units those pieces make by themselves, a click opens the pieces. TR and LV unchanged. Engine version B26, number and screen locks re-taken (ADR 0129). (#1241)
- Reports, Excel file: every sheet follows its Day cell. A picked day shows its own rows only, from the top, its first column, groups and colours too (Extra work, Breakdowns and the other tables kept the other days' rows as near-empty lines); Delayed MOs, Between departments and the plans get the Day cell (as they stood that day); the sheet's title says the day picked; a line that made nothing on the file's own day keeps its table for the other days (#1241).

## 2026-12-22 morning 63, Riyadh (master `79ec64f`, dev `fc63ec6`: main door output = its grinding from 21-12 #1239)

- Deploy note: migration `routing_closes_from` adds a column and marks the main door's Grinding step (2 routing notes and a form note reworded); engine B25 rebuilds the facts.
- Meter box main door: its final welding output is its grinding from 21-12, its stud bolts a step (the days before keep their stud figures); a Routing step has the day it closes the welding from, on Factory settings › Routing; engine B25 (#1239, ADR 0128, migration `routing_closes_from`, expand only).

## 2026-12-21 morning 62, Riyadh (master `a9557a0`, dev `4421340`: a figure opens its own units + pieces tables #1237)

- Deploy note: migration `fact_dept_loose` adds a column only (no backup needed); engine B24 rebuilds the facts.
- Production report Excel: a Daily Report figure's link leads to its own block on the sheet Figure rows, its units table on top and its pieces short of a whole unit under it, in the Day / Shift pick the sheet shows (a CHOOSE over the pick); the engine keeps each cell's pieces by MO and part (FactDept.loose, migration expand only, engine B24), source `deptPieces` (#1237).

## 2026-12-21 morning 61, Riyadh (master `068c62a`, dev `2cbcffb`: MB press box = the BODY's key part, ADR 0127)

- Production report (Daily Report): the MB Pressing BODY cell counts only the box itself (the BODY's key part, "751 Box" on 20-12), not the brackets and members other presses made (it read 1,260); engine version B23 so stored facts rebuild (ADR 0127).

## 2026-12-21 morning 60, Riyadh (master `f1b1260`, dev `4d2d383`: engine version B22, report facts rebuilt)

- Engine version B22: the stored report facts are built again on the next read, so a report cell whose rule changed (ADR 0127's MB Pressing) shows the new rule on past days too.

## 2026-12-21 morning 59, Riyadh (master `d985f37`, dev `f220c09`: MB press cell = the day's pressed pieces, ADR 0127)

- Production report (Daily Report): the meter box Pressing cell shows the pieces the day's papers pressed, a BODY one box each ("751 Box"), and its Achieved reads them; no more units built with earlier days' pieces there (ADR 0127). Number and screen locks re-taken: only the MB Pressing report cells moved.

## 2026-12-21 morning 58, Riyadh (master `0b246ae`, dev `e827b79`: a drill's range spans rows empty in the file's own pick #1225)

- Report Excel: a figure's link keeps its whole range when the rows between its own are empty in the file's Day / Shift pick (another day's rows), so a Shot Blasting figure selects all its papers (#1225).

## 2026-12-21 morning 57, Riyadh (master `c90cfd6`, dev `e5995fa`: Shot Blasting figures drill to their papers #1225)

- Report source `records`: each row also carries `component` (its part's component), so the report's Part slicer and an Excel figure's link pick its paper rows; the Production report's Sources page lists TR shot blasting papers, where a Daily Report Shot Blasting figure now lands (#1225).

## 2026-12-21 morning 56, Riyadh (master `2cbddfe`, dev `c02ce7d`: report Excel pcs colour + pieces-only drill #1225)

- Report Excel: a `when` colouring rule over a cell's own value (contains, =, <>, a number compare, empty) is written as Excel's own conditional format, so the colour follows the sheet's Day / Shift pick; the Production report's Daily Report shows its pieces figures (`pcs`) in their own colour (definition card #6006). A figure's link whose table has no matching row lands on the page's next table that holds its words (a meter box pieces-only figure on its rows of "Pieces short of a whole unit", not the units table's top) (#1225).

## 2026-12-21 morning 55, Riyadh (master `048f2ac`, dev `bc33242`: LV panel rows fill the USS expected paper #1222)

- Missing papers: a row of an LV panel product the department's expected list does not name (PSS, LSS, SLP) fills the panel paper it does name (USS), so a PSS-only day no longer shows the USS cutting / bending / welding paper as not received (Beda 21-12, #1222; `paperLine` in the engine's `report/gaps.ts`).

## 2026-12-20 afternoon 54, Riyadh (master `a1d5fde`, dev `347bec5`: a chart's own average line, a measure's own format #1220)

- Reports: a chart target `{ avg: true }` draws each chart's own average line (each small chart of `each` its own), and a measure may carry its own `format` (a pieces-a-day ratio as a number). For the new report Machine performance (#1220).

## 2026-12-20 morning 53, Riyadh (master `02bd04b`, dev `1bf30b2`: Day cell group subtotals #1212)

- A report file's Day cell: a group's subtotals (Machine Logs' stations) follow the day picked, also for a group the day asked does not hold (#1212).

## 2026-12-20 morning 52, Riyadh (master `a557984`, dev `6f861b3`: Day cell in a one-day file, groups of other days, drills keep one range #1212)

- A report file of one day carries the 6 recorded days before it too: its Day cell lists them and opens on the day asked (Beda 20-12: he could not find the Day pick in the one-day file). A row of another day stands beside its siblings and keeps its filter words, so a Daily Report figure's link selects all its rows on the Sources sheet (#1212).

- A report file's Day cell: a group only another day holds (a BoM's loose pieces on the Sources page) joins its table too, its heading and rows empty on the other days (#1212).

## 2026-12-20 morning 51, Riyadh (master `7020a47`, dev `63831f7`: Day cell rows of other days, one-to-one pairing, notes #1212)

- A report file's Day / Shift cells: a row only another day holds (a week's MO, a BoM's loose pieces, an order finished since) joins its table, empty on the other days; rows of the same words pair one to one (a day's row is never read twice, so each day's total is its own); a note follows too (#1212).

## 2026-12-20 morning 50, Riyadh (master `bb2fd34`, dev `76399fd`: the Day / Shift cells: tiles, cards, groups, split tables #1212)

- A report file's Day / Shift cells: tiles, cards and a group's heading (its row count) follow them too; a line's split table is matched by its line (a day without one line's table no longer shifts the others), a row by its leading words (a status that changes by day no longer loses it). Found checking the live Production report file of 14-19 Dec (#1212).

## 2026-12-20 morning 49, Riyadh (master `93cb96f`, dev `7ba1aba`: a period report keeps its Shift cell #1212)

- A report's Shift cell (`excelNav.shift`) works with a period too, beside its Day cell (the check refused it on a period report; #1212).

## 2026-12-20 morning 48, Riyadh (master `94a3d7b`, dev `9f52b73`: Production report by period, a Day pick in its Excel file #1212; Trace Progress switch gone #1211)

- Reports by period (all three lines; #1212, ADR 0126): a day source over a period adds up its recorded days by its own rule (departments' units / pieces / target and Achieved again, attendance heads, Machine Logs pieces, an MO stage's made; the Log rows behind the figures one day under the other); another day source reads the period's last day. A period filter may open on the newest recorded day (`default: "newest"`). A report file over a period gets a **Day** cell (All days + each recorded day, a drop-down) beside the Shift cell on each sheet that follows the period, its tables' figures picked by day x shift. Every report file's Data sheet (and its day list) is hidden. The Production report's definition moves to the period by the API (no Index page).
- Trace Progress (all three lines): the Everything / What is left switch is gone (it changed nothing with no component done); every component and part is shown, a done one keeps its Done state (#1211).

## 2026-12-17 afternoon 47, Riyadh (master `1e97bd7`, dev `d95e6ff`: Trace bar code + chips only, no Delivery stage on LV / MB orders #1198)

- Trace: a traced BoM / MO's bar shows only the code and its chips on all three lines: the BOM / MO search, the Trace button, refresh and back left it (Trace's landing and the not-found page keep their search). An LV / MB order has no Delivery stage anywhere (Trace Progress, the Parts window, Missing parts): the engine's details report skips it, as the plan cells already did; no figure moved, the number lock re-taken for the Details tab's rows and their links only (#1198).

## 2026-12-17 afternoon 46, Riyadh (master `9dd8f30`, dev `9c8ab8d`: parts map as a tree #1194; MB part rows count every MO, plain next-unit wording #1195)

- Trace Progress / Parts window: a stage an MO finished lists its parts (key parts made), and an MO done at every stage adds its parts too, so a BoM's part rows sum the same MOs as its component row (the DMB BoM's cut read below its bending); "What is left" hides the parts with nothing left. The next-unit wording is plain: "Cutting needs #1 (1 more pc) for its next unit", a part's row "Holds the next unit: 1 more pc at Cutting". Output only, the Details tab and the number lock unchanged (#1195).
- A parts map shows as a tree on all three lines (Configuration › Parts maps, Trace's Parts map tab, the Parts window): a component folds, a Part group unfolds into its single parts; a head filter that keeps a part opens its group (#1194, `mapTreeOf`).

## 2026-12-17 afternoon 45, Riyadh (master `b1bfd0a`, dev `fe24cfc`: speed, facts rebuilt once writes settle #1187; many map lines in one API card #1190)

Deploy notes: migration `20270117090000_fact_day_hash` (expand only: two nullable columns on `FactDay`).

- API (#1190): `propose_parts_map_changes` changes up to 400 lines of one line's parts maps in one card, checked in order by the same rules, saved in one write (one move of the inputs instead of one per line); the single card is the batch of one.
- Speed (#1187): the facts are rebuilt once the writes have been quiet 30 s (was 2 s after each write), a day whose facts come out the same keeps its rows (only the stamp moves), and the day figures' warm runs follow that pass. A run of writes (cards approved one after another) no longer holds the server: live 17-12 a write every 15 s had pages at 1-3.6 s and the VPS at 75% CPU; local burst test: event loop busy 54% -> 18%, p99 lag 397 ms -> 11 ms.

## 2026-12-17 afternoon 44, Riyadh (master `a623f84`, dev `afa4c66`: tables run to the window's foot #1185)

Deploy notes: screens only (CSS), no migration, no engine change.

- Every page's table runs to the window's foot however few its rows, with its own scroll (#1185, Beda 17-12): the Configuration tables' and Trace's own height caps are gone, a pinned tracker's table grows to its view.

## 2026-12-17 afternoon 43, Riyadh (master `8489cc7`, dev `d5593143`: LV / MB Plan Tracker parts on top #1181, no page titles #1182)

Deploy notes: screens only, no migration, no engine change.

- The top bar shows no page title on any page (#1182, Beda 17-12): its room goes to the page's filters; the sidebar lights the page, a screen reader still hears its name.
- LV / MB Plan Tracker Detailed: the parts are back as column groups on top, each part with its stages under it and its fold to Made % (#1181, Beda 17-12: #1175's parts as rows under an order undone).

## 2026-12-17 afternoon 42, Riyadh (master `0c4ebc0`, dev `bf060de`: Trace rebuilt simple #1172, LV / MB Plan Tracker Detailed #1175, box design maps #1165)

Deploy notes: no migration; the engine reads a box order's design map first (#1165, number lock unchanged).

- The engine time budget test reads the best of 10 runs, not 3 (#1179): the first runs after its warm-up pay the GC and read high on a slow runner.
- Trace rebuilt simple, the same on all three lines (#1172, Beda 17-12): the top bar (code, state, search, refresh, back), the figures, then ONE tab row: **Progress** (one table: a row per component, a column per stage, Waits on, State; a click unfolds its parts; `progressGrid` over the Parts window's figures), **Orders** (one row per MO; TR also its plan rows and family), **Papers** (the Ledger), **Parts map** (the BoM's map shown and edited right there), Close-out only on a TR order with closing rows. Gone: the top bar's Parts button, the details sidebar, the Map tree tab and the Parts tab. The Parts window opens its parts map inside the window (Show › Parts map) instead of leaving for the library.
- LV / MB Plan Tracker Detailed simplified (#1175, Beda 17-12): a row per order and a column per stage (where its slowest part stands), the order's parts unfold as rows under it with the same columns (as Trace's Progress); the ~40 part x stage columns and the parts' column fold are gone. Summary unchanged.
- Setup's Planning library is **Configuration** (#1172): one entry holding Parts maps (with its gaps) · Factory settings · Forms · Users; Change history stays its own entry.
- The one-off `migrate resolve` of `lss_panel` left the container start (#1171): release 41 applied it on the server.
- **A box order's design has its own parts map** (#1165, Beda 17-12: the two Triple MB orders share one FG, FG-LV-PROTO, but are Type 1 and Type 2): where one FG's orders on the LV / MB plan carry two or more designs (the plan's design column), each design is a map on Parts maps (`planDesigns`), and the engine reads an order's design map before its FG's (`BOX_DESIGN`; Log rows, Parts window, Closed without papers). No map named by a design before: number lock unchanged. The per-FG LV maps (USS, PSS, SLP) and the CT MB map from Beda's design folder come in as data through the API.

## 2026-12-17 midday 41, Riyadh (master `591bb57`, dev `01ee50d`: deploy fix #1164, Target line check #1166, carries releases 36-40)

Deploy notes: the first deploy since release 35 that goes live: it carries releases 36-40 (none of them ran: release 37's `lss_panel` broke a line check, #1164). Migrations on start: `panel_lines_check` (line checks widened), then `lss_panel` again (marked rolled back by the start), `slp_panel`, `target_panel_lines`; `count_mb_opening_17_12` already applied on the server.

- Targets a day for LSS / SLP (#1166): the database's `Target` line check still held the four lines of before, so saving an LSS or SLP target was refused; migration `target_panel_lines` adds both (check only, no data moved). No constraint naming the panel lines is left without them.
- Deploy fix (#1164): the LSS panel migration broke the library tables' line check, so no deploy since release 37 went live; migration `panel_lines_check` lets LSS and SLP into the line checks and the container start re-runs the failed migration.

## 2026-12-17 midday 40, Riyadh (master `eec1ed2`, dev `f081f58`: Trace + Parts window clear, SLP panel #1156)

Deploy notes: migration `slp_panel` (add only: SLP components and route copied from PSS; moves the inputs' stamp). Number lock re-taken: only the Sources block titles read "USS / PSS / LSS / SLP", no figure moved.

- **Trace and Parts window of a BoM, clear on every line** (#1156, Beda 17-12: "the page is confusing"): an LV / MB Trace shows the Plan Tracker's stages (Weld now shown; Press where pressed); its Progress lists each part (Case, Skid…) under the whole, which stands where its slowest part does; the Ledger (TR, LV, MB) lists the papers first, then the lines no paper made marked "No paper" (opening, a later stage done, the MTR), then the orders' extra work marked "Extra" (not counted). The Parts window of a BoM / MO with no part lines reads in whole units: Units left, no Pieces left / Missing / Pcs per unit / Next unit tiles or columns; a Parts map button on the BoM's window too.
- **SLP**, a fourth LV panel product, made as PSS (#1156, Beda 17-12): Enclosure + Skid base, Cutting -> Bending -> Welding -> Painting -> Delivery; on every place `LV_PANELS` reaches (plan file, one order by hand, Plan Tracker, Reports, KPIs, routing, settings). Migration `slp_panel` (add only: SLP components and route copied from PSS). Number lock re-taken: only the Sources block titles read "USS / PSS / LSS / SLP", no figure moved.

## 2026-12-17 midday 39, Riyadh (master `b972354`, dev `466c7c2`: frames and dividing lines #1158)

Deploy notes: no migration. CSS and screens only, no figure changed.

- Frames and dividing lines across the app (#1158, Beda 17-12: "everything floats"): firmer row lines and edges in both themes, a frame (`--frame`) on every card, framed table and panel, a hairline between every list table's columns, report group rows (Machine Logs' stations) as a darker band over a firm rule with their rows stepped in, a rule under each report section's heading; LV / MB Trace: the stage progress is the orders table's foot ("All orders") under the stage columns it sums, a part's rows sit on a band under their MO.

## 2026-12-17 midday 38, Riyadh (master `5adb1f9`, dev `1f7f530`: CT / Triple / Modular MB by hand #1154)

Deploy notes: no migration. No figure changed (number lock green).

- Meter Box plan: a CT / Triple / Modular MB order can be added one by hand, tracked with the DMB parts (pieces a box as a DMB); the Meter Box file still brings DMB / SMB only (#1154).

## 2026-12-17 morning 37, Riyadh (master `6eb4ad0`, dev `ef8715c`: LSS panel #1150, MB opening from the check sheet #1149)

Deploy notes: two data migrations, add / update only: `count_mb_opening_17_12` (12 MB count rows of 09-12 raised, each in Change history) and `lss_panel` (LSS components and route copied from PSS). Both move the inputs' stamp, so the facts rebuild in the background. Number lock re-taken for Sources block titles only (no figure moved by code); MB DMB figures move by the count rows. After the deploy: the Sub-Station Rev 2.0 file's LSS order SF01/MO/24375 (2) is brought in through the API.

- **LSS**, a third LV panel product, made as PSS (#1150, Beda 17-12): a Sub-Station plan file's LSS orders load (was refused), and LSS is on the LV Plan Tracker, Reports, KPIs, Closing, routing and settings like PSS; one list of the panels `LV_PANELS` (`lib/domain/rules/routing.ts`) read everywhere that named USS / PSS. Migration `lss_panel` (add only: LSS components and route copied from PSS). Number lock re-taken: only the Sources block titles now read "USS / PSS / LSS", no figure moved. The Dashboard summary lists LSS only in a month that plans it.
- MB opening from the MB check sheet of 17-12 (#1149; someone else's record Beda checks the app against): what it has more than the app on 12 DMB part x stage cells (mostly painting: M. D. +377, Glass +380 boxes, BOTT +208; also BOTT bending +630, IN. D. B welding +465, M. D. cutting +396 ...) goes on the 09-12 count (ADR 0055) as opening, no day's production, every paper kept. Migration `count_mb_opening_17_12` (data only: 12 count rows + their Change history, moves the inputs' stamp).

## 2026-12-17 morning 36, Riyadh (master `4bc8a75`, dev `469850c`: Excel drill to its own rows #1146)

Deploy notes: no migration. No figure changed.

- Production report Excel (#1146, Beda 17-12): a figure's link (Daily Report) lands on only its rows on the Sources sheet (the report's Part / Stage slicers read in the file as on the screen; was the whole table), and the Sources rows no longer mix when the Shift cell changes.

## 2026-12-17 morning 35, Riyadh (master `f8da940`, dev `bce086c`: Daily Report units = its per-MO drill #1141)

Deploy notes: migration `fact_dept_over` (add-only: two columns on FactDept, the stored facts marked stale and rebuilt in the background, a few minutes of extra engine load). No engine figure changed (number lock green).

- Production report: the Daily Report's units = its drill "Units made · per MO" (#1141, Beda 17-12): an MO whose component was already done at every stage shows its day's units under the stage (was hidden in "All stages"), and units made over an MO's plan are counted and shown as one "Over plan" row (Beda's card). Engine: `DeptCell.overDay` / `overNight` (output only, number lock unchanged), the Parts window's done-everywhere entry keeps `madeAt` per stage. Migration `fact_dept_over` (add-only, marks the facts stale so they rebuild). LV Bending (USS reads its cutting, ADR 0104) still drills to the Bending rows.

## 2026-12-17 morning 34, Riyadh (master `347460b`, dev `26aed15`: Log paper panel Back button #1138)

Deploy notes: no migration. No figure changed.

- Log paper panel: a Back button beside Next, the paper before the one shown (as ←) (#1138, Beda 17-12).

## 2026-12-17 morning 33, Riyadh (master `22fee7f`, dev `31a0ce9`: void an MTR row #1135)

Deploy notes: no migration. No engine rule changed. After the deploy: the 5 "August Plan 2026" MTR rows of SOI S01211-13 are voided through the API (older batch, Beda 17-12).

- **Void an MTR row** (#1135, Beda 17-12): an MTR row of an older batch that its SOI would count on a newer MO is voided (or put back) like a Log row, with its reason, through `propose_log_change` (ids from `get_log_rows`, which now lists the period's MTR rows); kept struck through on Log › MTR with a Voided badge, left out of every figure (the engine reads it blank) and of the MTR totals, reconciliation, data quality and report rows (`mtrLive`); the hourly sync keeps the mark. No migration.

## 2026-12-17 morning 32, Riyadh (master `1b731c3`, dev `d65afb6`: Missing parts source #1130, kitComponents Missing #1126)

Deploy notes: no migration. No engine figure changed. After the deploy: the report "Missing parts" is added through the API.

- Report **Missing parts** (#1130, Beda 17-12): every MO started and not finished (TR, LV, MB) with what each component's stages still lack to finish the order, up to its finish step: units left per stage, and per Parts # the pieces left and short for the next unit (TR / MB cutting and bending; LV by component). New source `missingParts` (`lib/tracking/missingParts.ts`, no figure of its own); the report is added through the API after the deploy.
- Reports source `kitComponents` (#1126): its Missing column (planned less ready) is filled on the screen too (was empty; Excel had it by formula).

## 2026-12-16 evening 31, Riyadh (master `6d8c787`, dev `eb32fba`: Machine Logs per machine #1121, report tables scroll sideways #1123)

Deploy notes: no migration. No figure changed. After the deploy: Production report definition v17 by API (Machine Logs a table per line, a group per machine).

- Reports (#1123, Beda 16-12): a wide report table scrolls sideways inside its card (it was cut at the screen edge) and its first column stays pinned.
- Production report Machine Logs (#1121, Beda 16-12): source `machineLog` gets `station` (stage · machine) and its `item` drops the drawing codes, so the page reads a group per machine and a row per item.

## 2026-12-16 evening 30, Riyadh (master `b82e344`, dev `f9cbd6a`: Closed without papers report #1115, component flow #1109, production report tool from the facts #1118)

Deploy notes: no migration. No engine figure changed (number lock green); the report "Closed without papers" is added through the API after the deploy.

- `get_production_report` (the API, Hermes) reads the shift's figures from the facts (#1118, follow-up of #1104): no engine run per shift any more; the plan to date and the Delayed MOs from the whole day's run. Its machines and departments now come as named rows (stage, machine, line, FG / BOM, MO, component, parts, day, night, total; line, dept, component, made, units, pieces, target, achieved) and the attendance as a list per department; under one shift the machines' title names that shift's pieces only. Every figure equal before / after on the 09-12 fixture (3 days x 3 shifts x 4 kinds of reader); screen lock re-taken for the tool's shape only. No migration.
- Report **Closed without papers** (#1115, Beda 16-12): what welding, painting or the MTR closed while the stages before it have no or short papers, all three lines: each MO component x stage (units), TR shot blasting under painting (units) and each not-key part (pieces), with the department that owes the paper, on papers, counted, missing since tracking started, new on the day, closed by and since when. Engine: the closed list in the run's details (`closedNoPaperOf`, `report/closedNoPaper.ts`; output only, number lock unchanged), plan lines' `shotPapers`; report source `closedNoPaper`; the report itself is a definition added through the API. No migration, no figure changed.
- Component flow per component, all three lines (#1109, ADR 0125, Beda 16-12): where work waits between departments (units done at a stage and not the next, days to clear at the floor's own pace, last move; TR's last step Painting → MTR), each open MO's component finish day at the pace of the line's last 10 recorded days against its due day (TR: its oven day on the weekly in force), and the forecasts checked against the real finish (3 and 7 working days before). Kit readiness fixed: a component is ready at its Routing finish step, never Delivery (LV / MB were never ready). Report sources `bottlenecks`, `componentFinish`, `kitComponents`, `forecastChecks`; tools `get_bottlenecks`, `get_component_finish`, `get_forecast_accuracy`; the 07:00 alerts add the components finishing after their due day. No engine figure changes.

## 2026-12-16 evening 29, Riyadh (master `f60c933`, dev `33b9f630`: shift figures from the facts #1104, dead code and old links #1105)

Deploy notes: migration `facts_shift` (add-only; marks the stored FactDay rows stale so the background pass rebuilds them, a few minutes of extra engine load). VPS snapshot before the merge. The planner image changes too (connected mode removed): it stays locked while PLANNING_SHARED_KEY is set.

- Dead code and old links removed (#1105, Beda 16-12): the day's checks' "Delay notes" link opens Log › Delays (where the note is typed); `next.config.ts` keeps only `/dashboard`, `/report` and `/log/machines` of the old addresses; app exports nothing read (and `lib/domain/waitTone.ts`, the dialogs' `useAsk`) deleted. Planner: the connected mode is gone (`core/main_app.py`: library sync, Plant setup machines, the weekly plan from Production Control, live actual cuts, Free nesting from orders and its filler, `/api/cut_time/pieces`); its actual cuts are typed, its machines are `machines.csv`; `PLANNING_SHARED_KEY` stays as a lock only (`core/access_key.py`, a locked screen answers 401) until Authelia in front of planner.bedaaps.tech is verified. No migration, no figure changed.
- Shift figures from the facts (#1104, ADR 0119): each recorded day's facts now hold its shifts too (`FactShift`, `FactShiftStage`, `FactDept`, `FactMachine`, `FactRecord`, `FactAttendance`; shift '' = Day + Night with the day's run, Day / Night a run of each, the newest 7 days kept current, an older day built when asked; `FactDay.shiftVer`), and every report source reads a shift's figures from them: Daily Report departments, Machine Logs, their records, the attendance, the day block (`shiftStages`, `shiftRun`), and `moStages` / `moParts` / `planLines`' Today off `FactStage` / `FactPart`; the to-date sources read the whole day's run. No report source runs the engine for one shift any more. No figure changed (15 sources x 3 days x 3 shifts x 2 plan months, 154,524 rows, equal before and after on the 09-12 inputs). Deploy note: migration `facts_shift` (add-only, 6 tables + 1 column, granted to `ai_reader`).

## 2026-12-16 evening 28, Riyadh (master `f4c441c`, dev `f700796c`: one Excel theme for every app file #1103)

Deploy notes: no migration. No figure changed (look only).

- One Excel theme for every file the app writes (#1103, Beda's reference file): hairlines under rows instead of grey boxes, light green heads, dark section bands with a bright underline, light green Total row, "–" for a zero, tiles as cards in their line's colour, Poppins; all `look.excel` keys (changeable by API). The report screens' tables follow it (light heads, row lines only, "–" for zero, light green Total). `/shifts` bundle exception re-taken at 250.8 kB (ADR 0124).

## 2026-12-16 afternoon 27, Riyadh (master `e23c229`, dev `7bd1d4b1`: Excel Shift cell, no filter arrows, Delayed MOs look #1099)

Deploy notes: no migration. No figure changed. After the deploy: Production report definition v16 by API (excelNav.shift, Delayed MOs colours).

- Production report Excel (#1099, Beda 16-12): a Shift cell (`excelNav.shift`: Day + Night / Day / Night) under the title of each sheet whose tables read a shift, every figure that differs by shift a formula over it; filter arrows only on a table with column filters; a pivot value's own badge / width / rules / Excel look and an empty nested value left empty (Delayed MOs: Late coloured by days late, Waiting on a chip).

## 2026-12-16 afternoon 26, Riyadh (master `7dffb50`, dev `f407ae46`: Machine Logs as tables, MTR items sent per row #1094, the page's own filters + one Excel / PDF #1097)

Deploy notes: no migration. No figure changed. After the deploy: Production report definition by API (Machine Logs a pivot per stage, MTR item cards).

- Reports: the bar shows only the filters a page uses (a slicer of the Machine Logs no longer on the plan pages), and Excel / PDF once: a report table's own filters no longer add the screen-export icons (#1097).
- Production report (#1094, Beda 16-12): a pivot's `rowTotal` (a Total column per row, in Excel a SUM over the row: Machine Logs as tables, a machine's pieces over its items) and `mtrWeek.sentItems` (the items the MTR sent on the day for the plan row, with their pieces).

## 2026-12-16 afternoon 25, Riyadh (master `da31728`, dev `9e7d0ac`: paper files save under their own name #1088)

Deploy notes: no migration. No figure changed.

- Paper files save under their own name (#1088, Beda 16-12): the papers' file route takes `?as=` for its Content-Disposition (`savedName`, the stored extension kept) and the paper panel's Download and PDF frame ask with the file's name (`namedFileUrl`), so a form saves as "MB painting rev 3.pdf", not its stored hash (Chrome takes the header's name over the link's `download`).

## 2026-12-16 afternoon 24, Riyadh (master `0ca1fa2`, dev `95da1a4`: Delayed MOs in Beda's layout #1083, MTR sent today + plan colours #1086)

Deploy notes: no migration. No figure changed (the engine keeps a side detail outside the locks; new report source). After the deploy: Production report definition by API (Delayed MOs a row per BoM, components side by side).

- Delayed MOs in Beda's layout (#1083, Beda 16-12): report source `delayedBoms` (`lib/tracking/delayedBoms.ts`, no figure of its own): per line x status x BoM, each component (a transformer's TN / TC / CB / CF, LV / MB their own) with its earliest due day, most days late, units left and the stage it waits at (a transformer's Delivery = MTR), the BoM's delay notes; the engine keeps each transformer order's components as the weekly sheet in force dates them beside its result (`weekCompsOf`, outside the locks); a pivot's `nest` puts each column value's values side by side (a component's Due / Late / QTY / Waiting on), each in its own format.
- Production report sources (#1086, Beda 16-12): `mtrWeek.suppliedDay` (pieces the MTR sent on the day itself per MO, else per SOI + BoM: the plan rows to light) and `planLines.cellState` (Done / Started / Not started / Mark: the Plan Tracker's cell colour for the plan pages).

## 2026-12-16 afternoon 23, Riyadh (master `b8cb137`, dev `f083a30`: Delayed MOs a row per BoM with what holds it #1078)

Deploy notes: no migration. No figure changed (new report source fields only).

- Report source `orders` (#1078, Beda 16-12): `waitingOn` = what holds the MO, each component not done at its first stage with units left, grouped by stage ("Painting: Mono Box 0/18 · Cable Box 10/18"), one rule `moWaitsOn` in `lib/domain/rules/stageWaits.ts`; `bom` and `bomWaitingOn` (the same over the BoM's MOs of the same status, pooled) so the Delayed MOs page can be a row per BoM.

## 2026-12-16 afternoon 22, Riyadh (master `064a951`, dev `82e202b`: Setup › Forms opened inside the app #1076)

Deploy notes: no migration. No figure changed. After the deploy: the forms' Excel copies uploaded again (the app's sheet viewer reads them).

- Setup › Forms (#1076, Beda 16-12): the list is Form | Line | Rev | Files; a click opens the form in the panel beside it (as the Log's papers): its Content (codes, read only), Details, then its PDF and Excel inside the app, downloaded under the form's name ("MB painting rev 3.xlsx"). Library spec keys `shown`, `content`, `fileName`. A form changes by asking Claude, who makes it again (no in-app editing). The forms' Excel copies were re-made so the app's sheet viewer reads them.

## 2026-12-16 afternoon 21, Riyadh (master `7461413`, dev `55a4ac1`: Machine Logs charts upright, names wrapped #1072)

Deploy notes: no migration. No figure changed.

- Charts: an upright bar chart whose names do not fit across their bars wraps each name under its bar (up to 4 lines, every name shown) instead of skipping or overlapping them (#1072, Beda 16-12: Machine Logs by part name).

## 2026-12-16 afternoon 20, Riyadh (master `d92de5f`, dev `2b124a8`: Setup › Forms, paper forms + their code maps #1059, Excel copies + daily papers checklist #1069)

Deploy notes: two migrations, expand only (`20270112230000_paper_forms`: tables `PaperForm` + `PaperFormCode`, seeded with 21 forms and 208 codes; `20270112233000_paper_form_excel`: column `excel`, line `All`, the checklist row). No figure changed. After the deploy: each form's PDF and Excel copy uploaded with `propose_form_file`.

- Setup › **Forms** (#1059, Beda 16-12): every printed daily-output paper is a row (line, attendance department, stage, machines, rev, what its qty columns mean, its PDF to print / download) and its **Form codes** say what each code or legend number on it counts as (plan line, component, Parts #, stage, FG): the one map Hermes and Claude read papers by (`get_library_table forms` / `formCodes`, changed with `propose_library_change`, a form's PDF kept with the new card `propose_form_file`). Tables `PaperForm` + `PaperFormCode` (migration `20270112230000_paper_forms`, seeded with the 21 forms in use and their 208 codes; expand only). New forms (rev 1) for the shops that sent Excel / hand sheets: TX full welding, TX fin folding, TX angle line, USS / PSS panel welding, USS / PSS painting, LV busbar (`/mnt/project-files/forms/new-forms-1059/`). After the deploy: upload each form's PDF with `propose_form_file`.
- Setup › Forms keeps each form's **Excel copy** beside its PDF (the Files column opens either; `propose_form_file` takes a PDF or an .xlsx, `get_library_table forms` gives `pdf` / `excel`), and the **Daily papers checklist** (line All): every paper to hand in each day, one per machine where the form is per machine, DAY + NIGHT ✓ and who handed it in (32 papers; `/mnt/project-files/forms/daily-checklist/`) (#1069, Beda 16-12). Migration `20270112233000_paper_form_excel` (column `excel`, line `All`, the checklist row; expand only). After the deploy: upload each form's PDF and Excel copy.

## 2026-12-16 afternoon 19, Riyadh (master `04a0196`, dev `840cc02`: Delayed MOs where each waits #1064, Machine Logs by part name #1061, Sources left-over pieces #1051)

Deploy notes: no migration. No figure changed.

- Reports `moStages`: `doneOf` (a stage's units done / plan) and `stuckAt` (the component's first stage with units left) for the Delayed MOs page's where-each-MO-waits grid (#1064, Beda 16-12).
- Reports `machineLog`: `partNames` (the Parts # by their names on the parts map, as the Log names them) and `item` (component · parts) so Machine Logs show what each machine made by name (#1061, Beda 16-12).
- Reports `bomParts`: a part's pieces in whole units = units made x pieces a unit (up to the pieces done) and the rest left over, also for the parts that do not make the unit; the missing-for-next-unit words in whole pieces (#1051).

## 2026-12-16 afternoon 18, Riyadh (master `33d5e9f`, dev `1d51608`: Map gaps the one list of BoMs with no parts map #1054)

Deploy notes: no migration. No figure changed.

- Planning library: the BoMs with no parts map are listed once, on Gaps › Map gaps (active BoMs only); the "BOMs with no parts map" block under Parts maps left (it listed closed orders' BoMs too), and `get_parts_map missing: true` reads the Map gaps check. The Parts maps BoM pick lists the BoM codes only, searched as typed (#1054, Beda 16-12).

## 2026-12-16 afternoon 17, Riyadh (master `acffda7`, dev `426fc82`: Sources page per BoM #1051, Delayed MOs' Expected as typed #1047)

Deploy notes: no migration. No figure changed.

- Reports: source `bomParts`, the pieces beyond whole units per BoM (its MOs pooled): per part its pieces in whole units already, loose, short for the next unit, and per stage the units those pieces make together and the parts still missing (#1051, Beda 16-12); a table's `groupRows.band` tints every other group (screen and Excel).
- Reports: source `orders` gives `expectedTyped`, the expected day only when typed on the delay note (#1047, Beda 16-12: the Delayed MOs page's Expected is manual).

## 2026-12-16 afternoon 16, Riyadh (master `3cb289d`, dev `c65a783`: Log › Stops typed in one grid row #1045)

Deploy notes: no migration. No figure changed.

- Log › Stops: a stop typed or edited in one plain grid row as Production (Beda 16-12): columns Shift · Machine · Centre · Start · End · Hours · Why · By, one cell each (the Why cell holds its note), no buttons: Enter saves, Escape cancels, a missing field named above the table; Hours from Start and End, or typed with the Shift when the paper has no clock time; an End before the Start is the next day.

## 2026-12-16 afternoon 15, Riyadh (master `aa5d7b2`, dev `b84cc06`: Requests, no generated reply, BoM numbers #1043 #1037)

Deploy notes: one migration, an added column `Request.reply` (expand only; VPS snapshot before). No figure changed.

- Requests: the app writes no reply any more (#1043, #1037, Beda 16-12): when Beda asks, Claude prepares the reply from the API's figures and keeps it on the request (`propose_request` `reply`, one migration: an added column `Request.reply`); the request's Reply page shows it (Copy) only when there is one. A BoM number (44003E19M14) now names its MOs on every plan, and `get_requests` gives an open order's BoM and each component's whole sets made.

## 2026-12-16 afternoon 14, Riyadh (master `0a2f3e0`, dev `83a3aa1`: the Log, a paper's empty tab and the tables to the foot #1034)

Deploy notes: no migration. No figure changed.

- The Log (#1034, Beda 16-12): a paper with no row on a tab shows none there (never the whole day under it), and the Log's tables run to the window's foot however few their rows.

## 2026-12-16 afternoon 13, Riyadh (master `ca759ad`, dev `20ed41d`: the Log, every tab as Production #1034, stops with no clock time)

Deploy notes: one migration, an added nullable column `MachineDowntime.shift` (expand only; VPS snapshot taken before). No figure changed.

- The Log, every tab worked as Production (#1034, Beda 16-12): a paper open shows only its rows (Production, Attendance, Stops; the Total row's Show all gives every row back); the tables reach the window's foot; Production has no Paper or Counted? column (a row the figures do not count is greyed with a red edge, its hover says why); Attendance's heads sort, filter and size, a figure double-clicked changes in its cell, rows typed at the foot (New row, Enter, Ctrl + D, a paste from Excel) join the open paper; Stops are added (New row) and edited (double click) in their own row, no form above the table.
- Machine stops with no clock time (#1034, rule #1031): a stop is its hours and shift when the paper gives no time (`MachineDowntime.shift`, one migration: an added column); the API's `propose_machine_stop` takes `hours` + `shift` with no `start`, new cards `propose_stop_fix` and `propose_stop_delete`, `get_machine_stops` gives the shift.
- Every page's first load ~10 kB lighter: the error pages carry only their message, not the table kit (#1034).
- Rule (#1031, Beda 16-12): a machine stop read from a paper with no clock time gets no time window, only its hours and reason; CLAUDE.md **How work is done**.

## 2026-12-16 afternoon 12, Riyadh (master `9d6600b`, dev `e0940c7`: Requests one line a request #1023, #1026)

Deploy notes: no migration. No figure changed.

- Requests one line each (#1023, Beda 16-12): priority, due (today / late stand out), from, subject on one line, the orders as coloured counts, status; a click opens the request beside the table in the paper panel (Request: the ask, the numbers as chips by their orders' state, the orders; Reply: the draft + Copy; the email). An order named by two numbers (its SOI and its MO) counts once and is said once in the draft reply. Through the API, `propose_request` `remove_files` takes a kept screenshot off (by its place in `get_requests`' files) to replace a re-shot one.
- Rule (#1026, Beda 16-12): a note written on a Log row (production, attendance, extra work, a fix / void reason) is one short line; CLAUDE.md **How work is done**.

## 2026-12-16 afternoon 11, Riyadh (master `4ec1600`, dev `d5be4c4`: the Log's paper #1019)

Deploy notes: no migration. No figure changed (extra work is no longer a "needs a look" reason; it was never counted).

- API: `propose_record_papers` takes `into_recording`: rows missed on a paper already recorded join that paper's recording (#1019), so an attendance row summed over several papers can be split back into each paper's own.
- The Log's paper (#1019, Beda 16-12): with a paper open, each tab (Production | Attendance | Stops) counts and shows that paper's own rows, its rows above every other colour and scrolled to, and adds what the reader missed to it (Attendance: "Add attendance to this paper"; Stops: "Add stop to this paper"); the attendance block above the production rows is gone; extra work is no longer tinted yellow (its Extra mark says it); the paper's words read as a head and one item per change, what it was struck and what it became marked; the Attendance and Stops heads stay on top; switching tabs is instant (each tab fetched once for the day).
- The Log's rows (#1019, Beda 16-12): voided rows are hidden on Production and Attendance until Show › Voided asks for them; Attendance and Stops have no Paper or Note column any more (a click opens the row's paper beside it, the note sits on the row's hover and in the paper's words).

## 2026-12-16 afternoon 10, Riyadh (master `4c22a00`, dev `db4a9ec`: dated targets #1011)

Deploy notes: one migration (`20270112200000_dated_targets`: new table `Target`, the four line targets copied undated, `LineTarget` dropped), VPS snapshot taken before the merge. No figure changed.

- Dated targets (#1011, ADR 0123, Beda 16-12): Factory settings › Targets (was Line targets) holds a target a day for a line, or narrower (a stage, a component, a machine), valid from a day to a day; each day is judged by the target valid on it, the most specific winning. The Daily Report's department cells use a component's own target at its stage, the KPIs sum each working day's own target, the 7-day trend judges each day by its own, machine output shows the machine's target and pieces a day vs it, and the new report source `targets` lists the history (in force / ended / future). Set by the API (`propose_library_change`, table `targets`), no release.

## 2026-12-16 afternoon 9, Riyadh (master `8f16e37`, dev `8c7389b`: one Log #1003)

Deploy notes: no migration. No figure changed (the Log's tabs, review marks and columns read the engine's rows as they are).

- One Log (#1003, ADR 0122, Beda 16-12): one menu entry, the tabs Production | Attendance | Stops (the extra work among the production rows, marked "Extra"), each with its count (a paper's own when one is open, an empty tab dimmed); Ctrl + ← → between the tabs, Shift + ← → the day before / after; the day, search, line, shift and open paper go along. A "No paper yet" line names the departments' shifts the day still misses (click = that shift). Production gains a Counted? column (counted / over plan / extra / not counted / voided, why on hover) and a Paper column; the Show filter "Paper not reviewed" and the row menu's "Mark its paper reviewed"; one search over every column on each tab; the Excel icon exports the rows shown; a stop's History. Rows far above their machine's usual for the part are flagged "Unusual quantity" (lib/tracking/logReview.ts `unusualQtyOf`); a TR row whose MO is not on the week's plan says "off the week plan". "Day reviewed" marks every paper of the day reviewed; a later change on a reviewed paper needs its reason (checked by the server, kept in Change history).

## 2026-12-16 afternoon 8, Riyadh (master `1226dd9`, dev `a0bf274`: delays as a record #1006, drawing in the Excel file #999)

Deploy notes: no migration. No figure changed.

- Delays as a record (#1006, Beda 16-12): Log › Delays lists every delay note ever typed, each with its MO as it stands now (Open / Recovered / Closed), its due day, the day it finished and days late against the due day and the note's expected day; a delayed MO with no note yet is a row too. A right click types a new note (the same write as the report's Delayed MOs page). Trace shows an MO's delay history; report source `delays`.
- Drawing in the Excel file (#999, Beda 16-12): a report definition can draw Excel's own shapes and text boxes (banners, KPI cards, buttons that open a sheet, arrows), give a column its own fill / font / border, colour a column's Top / Bottom N, add a Trend column of Excel sparklines to a pivot and size a chart; all by the API, no release. Charts now also land on a sheet whose name holds an apostrophe.

## 2026-12-16 afternoon 7, Riyadh (master `6dc1325`, dev `2e2b134`: Requests #998)

Deploy notes: one migration (`20270112190000_requests`: a new table `Request`, nothing dropped). No figure changed.

- Requests (#998, Beda 16-12): a new screen, `/requests` (sidebar after Log), for what management asks of Beda: one row per request (from, received, subject, ask, kind, priority, due, status, lines, the numbers it names, answer, the email's screenshots / words opened beside the row). Each number (SOI, MO, FG …) shows its orders on the plans now (done, left, status, due, expected, the delay note's reason and recovery plan, all three lines) and a draft reply in English is written from them, for Beda to copy and send. Added and changed through the API (`get_requests`, card `propose_request`), status / due / answer on the screen; in the 07:00 alerts when due; report source `requests`.

## 2026-12-16 afternoon 6, Riyadh (master `44943a8`, dev `e2aa6c0`: attendance per paper and the Log as plain rows #977, no Dashboard #993, #996)

Deploy notes: one migration (`20270112180000_stop_papers`: links the six stops recorded before #969 to their papers by file name, data only), VPS snapshot taken before the merge. No figure changed.

- No Dashboard (#993, Beda 16-12): the Dashboard menu entry and screen (#960) and its report are gone; the app opens on Reports, `/dashboard` opens Reports.
- Attendance per paper (#977, ADR 0120, Beda 16-12): each paper keeps its own attendance rows, a department shift is their sum; a second paper adds up (only a figure typed on Shifts is replaced); the paper's attendance on the Log shows all its columns and is edited in place (double click, menu Edit / Void / Put back / History; `propose_log_fix` takes attendance rows too).
- The Log = plain record rows (#977, Beda's rule 16-12): Log › Attendance lists every attendance row of the day (no department summary, 30-day strip or Day + Night summary); the Recorded strip became a "Show" filter (needs a look / fixed / voided); Machine stops without the lost-time line and cause badges, each stop with a Paper column and a click opens its paper; MTR without the Allocation / Reconciliation views (still the report source `mtrAlloc`); Data quality without Overview. Summaries live in Reports.
- Log colours (#977): picked rows blue with a bar, the paper's rows green, edited violet, needs a look amber, voided red; the open paper's blocks framed apart from the Log's rows.
- The Dashboard's Needs attention no longer gathers Data quality again every minute (#996): the reports' checks read it once per change of the data, kept up to 5 minutes; the Data quality screen stays fresh.

## 2026-12-16 afternoon 5, Riyadh (master `0bf769c`, dev `db8ff45`: the new-version card clear of the side strip #984)

Deploy notes: no migration, the app only. No figure changed.

- The "new version of the app" card no longer hides under the side strip (#984): the bottom-left card starts after the strip.

## 2026-12-16 afternoon 4, Riyadh (master `4fc2a19`, dev `72f8961`: one engine run per recorded day after a change #982)

Deploy notes: no migration, the app only. No figure changed.

- One engine run per recorded day after a change (#982): the facts' pass (2 s after the writes settle) also fills the Dashboard's day figures (made per line, finished per TR MO) from the run it flattens; the Dashboard's own warm-up runs only the oven days with no paper.

## 2026-12-16 afternoon 3, Riyadh (master `d9de4a3`, dev `e256389`: the Dashboard and the Reports fast after a change of the data #976)

Deploy notes: no migration, the app only. No figure changed.

- The Dashboard and the Production report's first page open at once after a change of the data (#976): the trend's made per line and the delivery KPIs' finished per MO come from one run of each past day (they ran the same day twice), made in the background right after every change, newest days first. No figure changed.

## 2026-12-16 afternoon 2, Riyadh (master `bb79bca`, dev `10fb1a7`: the facts, the engine's figures stored per day #974)

Deploy notes: one migration (`20270112170000_facts`: four new tables, add-only, granted to `ai_reader`); the facts of the recorded days are built in the background about 15 s after the start. No figure changed.

- The facts (#974, ADR 0119): each recorded day's engine figures are stored as rows (`FactStage`, `FactPart`, `FactPaper`, `FactDay`), rebuilt in the background after every write and before a report reads a stale day; report sources `factStages`, `factParts`, `factPapers` (a period in one read) and `query_database` read them, so a new breakdown is a definition or a query with no release and the same numbers as the app. Migration `20270112170000_facts` is add-only.

## 2026-12-16 afternoon, Riyadh (master `5c9c3ee`, dev `54aee14`: machine stops shown with their paper on the Log #969, Reports' Excel preview removed #966)

Deploy notes: one migration (`20270112160000_stop_recording`: MachineDowntime gains `recordingId`, add-only, back-filled for the stops already recorded), VPS snapshot taken before the merge. No figure changed.

- Log › Recorded: the paper open shows its machine stops too, beside its attendance and extra work (#969, Beda 16-12): a stop keeps the paper it was read from (`MachineDowntime.recordingId`; `propose_machine_stop` takes `paper`); the stops recorded before were matched to the same person's paper recorded within 15 minutes with rows of the stop's day. Double click = edit on Machine stops.
- Reports: the Excel preview is gone (#966, Beda 16-12: it made the file again on every opening): no Preview button on a report or the catalog's cards, its page, file routes and kept files removed; the Excel button downloads straight away as before.

## 2026-12-16 midday 3, Riyadh (dev `9974962`: the Dashboard as its own menu entry #960, Attendance in the side strip #963)

Deploy notes: no migration, no figure changed; the Dashboard's definition goes in through the API after the deploy (until then /dashboard sends on to Reports).

- Attendance in the side strip no longer jumps to Machine stops (#963): each Shifts view names itself in its link and keeps its own last visit.
- **Dashboard** back as a menu entry of its own, first, beside Reports (#960, Beda 16-12): today at a glance (each line against its daily target, the shift's production, the Now readings, the most late MOs and those at risk, the work that stopped, the day's machine stops, the papers missing, the last 7 days, the month's plan status), the report `dashboard` changed through the API with no release, no Excel file; the app opens on it. Reports keeps the period reports, their Excel, preview and Catalog.

## 2026-12-16 midday 2, Riyadh (dev `7e14498`: the Log's other pages as in Excel + the open paper's attendance #952, table fills the window again #956, Reports catalog + Excel preview #953, the Excel file's own sheets #948)

Deploy notes: no migration, no figure changed.

- The Log's other pages work as Recorded does (#952, Beda 16-12): Attendance, Machine stops, MTR and Data quality pick rows with a click (Ctrl / Shift for more), a right click opens the menu over the rows picked (Machine stops: Resolve, Edit, Delete several together; Data quality: correct it, open its MO; MTR: open its MO on Trace), a sticky Total and the picked rows' sum; a double click edits a stop, opens an issue's fix, edits a Closing row; no row buttons left (Machine stops' Edit / Delete, Closing's ⋯). Log › Recorded: the paper open beside the rows shows its attendance (edited on Attendance with a double click) and its extra work above the rows.
- The table that fills the window (the Log, every list page) measures again when a block above it grows or shrinks (a strip wrapping while a paper is docked, a tab switched, the paper closed): it ran short of the window's foot until a refresh.
- Reports: a **Catalog** (Reports › Catalog, #953, Beda 16-12): a card per report with its purpose, who it is for and how it is used (Follow on screen / Send as Excel / both: the definition's `about`, `audience`, `kind`, set through the API with no release), its pages, variants and last change, with Open, Preview Excel and Download. **Excel preview** before a download (a report's Preview button, `/reports/<slug>/excel`): the file is made once for the filters on screen, shown sheet by sheet with the day's Report readiness, and its Download hands back those very bytes (kept a day under `uploads/reports`). Beda sends the files himself: no sending from the app.
- Reports: the Excel file's own way, set per report through the API with no release (#948, Beda 16-12): each page's sheet named, ordered, coloured, frozen, or written on another page's sheet; an index sheet linking every sheet and a link back on each; the print (paper, way round, fit, header / footer with the title, date and page numbers; the print area); From / To cells on the index that every figure over a period's papers follows; the sheets locked with chosen cells open (the Data sheet's values, the search box, the period cells); variants of one report (a management summary, a detailed one), each its own pages (`?variant=`, a schedule may name one); the file's name by a pattern (Production_report_15-12-2026.xlsx).

## 2026-12-16 midday, Riyadh (dev `11610b9`: rows added on the Log as in Excel #941, Parts # name by stage #951)

Deploy notes: no migration, no figure changed (rows typed on the Log go through the API's paper intake).

- Log › Recorded: rows added as in Excel (#941): an empty row at the table's foot (Enter adds the next, Ctrl + Enter reviews), a row duplicated (Ctrl + D or the right-click menu, every field but the Qty) and rows pasted from Excel; reviewed like a paper from the API (duplicate flags ticked one by one, the MOs that move) and saved into the paper open beside them; a row with a BoM and no MO goes to the MO whose turn it is. The typing rows and the Fix popup load on first use (ADR 0118).
- Log › Recorded: a Parts # whose map name holds the part's code at each step ("402-… (blank) / 401-… (pressed)") shows only the code of the row's stage: the blank on a cutting row, the pressed part after (display only).

## 2026-12-16 late morning 2, Riyadh (dev `e2b2b76`: Reports screen-only / Excel-only parts, #943)

Deploy notes: no migration, no figure changed (report definitions read a new optional key `show`).

- Reports: a page, a section, a block or a table column can show on the screen only or in the Excel file only (`show: "screen" | "excel"`, #943, Beda 16-12), so the screen and the file can hold a different content and layout, set through the API with no release; `run_report` takes `output` to show either.

## 2026-12-16 late morning, Riyadh (dev `46004f3`: the Log's keys work again, #931 follow-up)

Deploy notes: no migration, no figure changed (one screen helper).

- Log › Recorded: the keys (↑ ↓ ← → E Delete Ctrl+Z N R) work again: a dropdown closed on the page (always kept in it, hidden) was read as one open, so every key was left to it (#931 follow-up).

## 2026-12-16 morning, 11:03 Riyadh (master `82cb21e`, dev `2178fe8`: the Log worked as in Excel #931, Reports' text format #900)

Deploy notes: one migration (`20270112150000_paper_review`: TrackRecording gains `reviewedAt`, `reviewedBy`, `places`; columns added only), VPS snapshot taken before the merge. No figure changed (screens, the API's record card, LogChange `fixes`).

- Log › Recorded works like Excel (#931, Beda 16-12): no "Recorded from" column and no row buttons; a click opens the row's paper beside the rows (zoomed onto the row when the reader said where it is written) and picks all that paper's rows, Ctrl / Shift + click pick more, a double-click edits the row (a Qty, Stage, Machine or Part cell in place), a right click opens Edit (one or several rows together), Void, Put back, History; keys ↑ ↓ ← → E Delete Ctrl+Z (undo the last change) N (next paper not reviewed) R (mark it reviewed); a Total row at the foot and the sum of the rows picked; the rows that need a look tinted yellow (fixed rows now blue) under a strip of the day's papers, attendance, papers reviewed and rows to look at (each a filter); the Parts # cell names each part off the parts map ("4 Core clamp bridge"); the FG and BoM open their BoM on Trace; the paper open stays in the address, so Back from Trace opens it again. API `propose_record_papers`: a row's `sure` (false = hard to read) and `place` on the photo.
- Reports: a column in the `text` format shows a number as written (a SEC item 908513006, not 908,513,006; #900 plan pages).

## 2026-12-16 morning, 10:51 Riyadh (master `78ffbb3`, dev `a0c4178`: paper photos open upright + the wheel zooms #930, sidebar never opens #927)

Deploy notes: no migration, no figure changed (screens, one API card `propose_paper_turn`; a photo's turn sits in the recording's files JSON).

- Paper photos open upright (#930): the viewer's Turn is kept on the paper (`RecordedFile.turn`, Change history), so a sideways photo opens upright next time on every screen; Claude / Hermes set it with the new API card `propose_paper_turn`. The mouse wheel over a photo zooms around the pointer (fit to 6×), drag pans, a click toggles fit / 2×. No migration (the turn sits in the recording's files).
- Sidebar never opens any more (#927, Beda 16-12): only the strip of named icons, divided into coloured categories (Reports + Plan Tracker green, LOG blue, SETUP amber), the page on screen lit in its colour.

## 2026-12-16 morning, 10:50 Riyadh (master `6ee43c6`, dev `b7bffd7`: Reports' Excel opens in Excel with no repair, #924)

Deploy notes: no migration, no figure changed (the report file's sheet properties only).

- Reports' Excel opens in Excel with no repair: a page with folding rows (Breakdowns, Delayed MOs, Orders map) wrote its sheet properties out of the file format's order (ExcelJS puts fit-to-page before the outline's), so Excel replaced those sheets ("Load error. Line 2, column 0"); every report file now puts them in order (`lib/excel/sheetPr.ts`). LibreOffice never showed it.

## 2026-12-16 morning, 10:31 Riyadh (master `a4bfe52`, dev `0dca499`: the Log's Papers list removed #918, the attendance's papers on Log › Attendance #914, the plan lines' day additions #900)

Deploy notes: no migration, no figure changed (screens and the report runner only).

- Log › Recorded: the Papers list above the rows is gone (Beda 16-12, #918): a paper opens from its row's "Recorded from" beside the rows; a paper's rows are voided one by one (no "Void all"). No figure changed.
- Reports: source `planLines` gains what the day (the shift picked) added to each part at each stage (`madeDay`, `madeNight`, `today`), so the Production report's MO Items reads like the old file's TODAY · DONE TO DATE in the plan's own part and stage order (#900 follow-up).
- Log › Attendance: each department shift lists the papers its attendance came from (photo / sheet and the words) and its row's note (who counted it, a copy from another day); a paper opens in the same side panel as Log › Recorded and the departments it gave are highlighted. The "Who recorded it" button is gone (#914, PR 919).

## 2026-12-16 morning, 10:25 Riyadh (master `befd200`, dev `d5803ba`: the Log's Fix form picks from full sorted lists #904, Log › Machine output removed #910, a report pivot up to 24 row fields #900, column widths as in Excel #908)

Deploy notes: no migration, no figure changed (screens and the report runner only).

- Every table's columns widen and narrow as in Excel (#908, Beda 16-12): drag a head's right edge, double-click it (or the head's menu "Fit column width") to fit the column to its content, "Reset column widths" puts them back; a resized table keeps each column at its width with the text that does not fit cut with "…" (whole on hover), kept on the account per table (`tables:width:`, `lib/domain/columnWidths.ts`, `components/columnWidthEngine.ts`). Log › Recorded's Parts # no longer takes a 10rem floor.
- Log › Machine output removed (#910, Beda 16-12: the Recorded rows hold it): its tab, page and screen; `/log/machines` opens Log › Recorded; the sums stay as the report source `machineOutput`. No figure changed.
- Reports: a pivot takes up to 24 row fields (an old plan tab's order cells; #900, PR 911).
- Log › Recorded, a row's Fix (#904): every field is the app's one dropdown, sorted with its search box (no browser list): Part lists the row's BoM's parts (its parts map) first, then the rest of its line's; MO the open orders of the row's line first, each with its FG · BOM, and picking one fills its FG and BOM; FG, BOM, machine, stage, shift alike. A row fixed in the app is highlighted whole (warn tint) instead of the pencil mark. No figure changed.

## 2026-12-16 morning, 10:10 Riyadh (master `349dc0b`, dev `5da5168`: Reports' old-file features #900, the open paper's rows highlighted #902, sidebar always open #901)

Deploy notes: no migration, no figure changed (number and screen locks green).

- Reports: what the old production file held, so the Production report's definition can match Beda's 14-12 file (#900): up to 20 pages; a query's `window: "month"` (month to date); a pivot's `group` (two-row heads) and `values` (several figures side by side); a `search` block (a box on the screen, a Search sheet in Excel that finds a word on every page by formulas and links each hit); a look's `bands` (dark title and section bands, white capitals) and the Poppins font; source `planLines` (the TX / MB / LV plan files' rows with each part's stage cells); `moStages` gains the order's done / achievement, a short stage name and today's day / night made; `moParts` the loose pieces. No figure changed (number and screen locks unchanged).
- Log: the open paper's rows are highlighted clearly (green wash, frame, bold; the other rows quieter) and scrolled into view by themselves, and the table runs down to the window's foot beside the paper panel (#902).
- Sidebar: Log's views and Setup's pages always shown (no fold arrows), in the icon strip too as small named icons; strip 78px, labels wrap (#901).

## 2026-12-16 morning, Riyadh (master `7342247`, dev `738b834`: a paper docked beside the Log's rows, #895)

Deploy notes: no migration, no figure changed (screen only). The release PR's CI first timed out on a plant-settings engine test at 5 s; it got the engine tests' 30 s (#898, test only).

- Log: a paper opens in a panel docked beside the rows on a wide screen (#895): the table stays usable, another row's paper swaps it, its edge is dragged to size it (kept on the device), the paper's rows are marked; a phone keeps the full-screen viewer.

## 2026-12-16 morning, Riyadh (master `7d5eadf`, dev `a4d63fc`: every Excel the app gives is formulas, #890)

Deploy notes: no migration, no figure changed (the engine's department cell gains `counted`; number lock green). Live 07:52 Riyadh after one re-run of the deploy job (Coolify call timed out); the live Production report file (15-12) has 7,652 formulas and a Data sheet, and LibreOffice's recalculation matched every cached figure.

- **Every Excel the app gives is formulas** (#890, ADR 0107 §12): a report's file ends with a **Data** sheet holding each source row its figures read; every tile, card, meter, grouped table, pivot (Daily Report departments and their Achieved), chart figure and tree figure is a formula over it, so an edited Data value recalculates every page. The screens' Excel icon writes its Total row and its derived columns (Closing's To add, Machine output's A day, Shifts' Man-hours) as formulas. No figure changed, no migration.

## 2026-12-15 night, 20:35 Riyadh (master `0209d8d`, dev `8c819c2`: a linked derived figure in Reports' Excel shows its formula, #883 follow-up)

Deploy notes: no migration, no figure changed.

- A linked derived figure in a report's Excel file (Machine Logs' row Total, which opens its Sources rows) keeps its link and shows its formula, so it follows an edited Day / Night (PR 887).

## 2026-12-15 night, 20:14 Riyadh (master `29bd205`, dev `7721ad4`: Reports' Excel totals and derived figures as live formulas, #883)

Deploy notes: no migration, no engine or figure changed (the number and screen locks are unchanged); the screen is unchanged.

- Reports' Excel files keep their totals and derived figures as live formulas: a table's Total and each group's subtotal are SUBTOTAL over their rows, and Output vs target, Vs target, a machine's Total, an attendance Total, Progress and Pieces a day are formulas over their row, so a figure changed in the file carries (#883, ADR 0107 §11). Deploy notes: no migration, no figure changed.

## 2026-12-15 night, 19:59 Riyadh (master `6109127`, dev `8870682`: the MB main door's welding from its stud bolts, #880)

Deploy notes: no migration. The engine reads a part's last welding step from Routing (ADR 0116); the number lock is unchanged (its fixture keeps its own routing table). The live Routing table's M. D. rows put Stud Welding last (cards 3273-3276, 15-12); M. D. welding on the open MB MOs went 2,475 -> 2,866 (with 15-12's paper), units complete unchanged.

- The meter box main door's (M. D.) welding counts from its stud bolts, not grinding (the inner doors and the rest keep grinding): a part's welding closes at the last welding step on its route (ADR 0116). Deploy notes: no migration; the live Routing table's M. D. rows put Stud Welding last (data, through the API).

## 2026-12-15 evening, 17:22 Riyadh (master `c5d9dea`, dev `29670bf`: the redesign of every screen, screens' looks as data, the Parts window fix)

Deploy notes: migration `20270112140000_view_settings` adds the table `ViewSetting` only (nothing dropped or changed). No engine, figure or right changed: the number and screen locks are unchanged.

### Changed
- **The redesign of every screen (#859), Beda 15-12:** every filter is a visible button with a search over 8 choices and several picks (no hidden Filters panel, #860); the date is a calendar beside quick picks (a day or a first and last day), the shift a filter with no pre-lit Day + Night; the filters sit in the title's own row when they fit, else as its second row; columns line up by what they hold (text left, figures right, statuses centred) and every list table sorts and filters from its heads (#861); one row of tabs per screen: Planning library and Factory settings are two Setup entries, the Log's Production / Extra work / Machine output one row, the attendance strip one thin row, explanations on hover, compact figure strips; the Plan Tracker opens on a **Summary** (one row per order: required, made, left, progress, status, delivery, where it waits, due day; `lib/domain/orderSummary.ts`) beside **Detailed** (the grid) and Weekly in one tab row, its departments one multi-pick list (#862); the Log's views: the MTR sync's state one line beside the title (never a big "Never" among the counts), Machine stops with no heading row, quiet one-line empty notes in every table (#863); Reports: the report is the bar's first dropdown so the page keeps one tab row (its pages), Excel / PDF say on hover what they hold (the scope, every page or this one), compact tiles and line cards, padded report tables, cards and charts kept whole on paper (#864); a filter's list in the title row opens below the bar again (no clipping); Setup and states (#865): Users and Change history in the same table card as the other lists, a loading screen shaped as the page (one tab row, a table); a phone (#866): the screen's name stays readable beside its actions, the page's tabs one row scrolled sideways, a pick among the actions opens under the bar. Screens' looks as data (#875, ADR 0115, Beda "ضيف"): a table's opening sort / column filters and its saved views (one **View** pick beside the page's actions), the progress colour limits and a table's column order / hidden columns change through the API's cards (`get_view_settings`, `propose_table_view`, `propose_colour_limits`, `propose_table_layout`, right `views.define`) with no release; deploy note: migration `20270112140000_view_settings` adds the table `ViewSetting` only. No figure, rule or right changed.

### Fixed
- The Parts window of a finished TR order no longer lists Mono Frame / Drain Valve as work left (#871): a TR component not made here (its route has no finish step) is one information line under the table (supplied per the MTR), out of the stages, the figures, Trace's BoM map and the assembly readiness. The window's views are underlined tabs, its "no parts yet" note shows only on an open stage without parts, its columns line up (text left, figures right).

## 2026-12-15 evening, 15:56 Riyadh (master `7210c24`, dev `26bfdff`: Plant setup leaves, one machine list)

### Removed
- **Plant setup left the app: one machine list in Factory settings**, Beda 15-12 (#850, ADR 0114): the machines were kept twice (Plant setup 17, paper names 26). Now one table, Planning library › Factory settings › **Machines**: the name papers write, its asset code, department, work centre, active; papers are checked against it and stops are recorded on it (a machine with stops is switched off, not deleted). The 12 Plant machines no paper names left (Beda: "يتشالوا"); Blanking = B4-16 keeps its 3 stops. The shift hours and days off moved to Factory settings › **Shift hours**. Gone: the Plant setup screen (`/admin/plant` opens Factory settings), places, work centres, the `plant.manage` key. The API's `propose_machine_stop` takes the machine's name (or equipment not on the list with `dept`).
  Deploy notes: migration `20270112130000_one_machine_list` drops `Site`, `WorkCenter`, `PaperMachine` and three `Machine` columns (approved-destructive, #850): a database backup before the merge into `master`.

## 2026-12-15 evening, 15:40 Riyadh (master `f085b91`, dev `bc75eb8`: Orders and Capacity removed, dead code removed, Planning library = parts maps, WhatsApp door and the old report file removed, one filter bar and a flat menu)

Deploy notes: four drop migrations (#838 `20270112090000_drop_capacity`, #837 `20270112100000_drop_removed_feature_tables`, #848 `20270112110000_drop_library_bom_tables`, #849 `20270112120000_drop_whatsapp_door`): a VPS snapshot before the merge. No engine change.

### Changed
- One page layout on every screen (#842, Beda 15-12): the top bar names the screen with its actions (Updated, Excel, PDF) on the right, the filters are its second row (in sight while scrolling), the tabs are underlined under them; the date is one `‹ Mon 14 Dec ›` control whose panel holds the quick picks and the timeline (no "Last recorded day" on the button); shift and line are switches (Reports, Log); a phone's filters open in a sheet from the bottom; the day or period picked goes with the menu's links. The sidebar is flat: Reports, Plan Tracker, Log (its six views under it), Setup at the bottom; the phone bar is Reports · Plan Tracker · Log · More.

### Removed
- **The app's WhatsApp door, the old production report file and the leftovers left the app**, Beda 15-12 after the review of what the app holds beyond recording and reports (#849, #806, ADR 0113 superseding ADR 0079): the WhatsApp webhook and relay, the waiting papers (`/api/v1/papers`, `waiting_paper_id` on `propose_record_papers`), the number on an account and the hourly clock (`/api/automations/tick`, `scripts/server-clock.mjs`); the sheet-shaped file `GET /api/v1/reports/daily.xlsx` with its template, writer and Excel lock (ask for `reports/production.xlsx?day=`); the pages kept only to send on (`/dashboard`, `/tracker/assembly`, `/tracker/quality`: now lines in `next.config.ts`). Expired sessions go at a sign-in, API files older than 14 days when a new one comes. Closing stays (Beda: he will use it).
  Deploy notes: migration `20270112120000_drop_whatsapp_door` drops `WaitingPaper`, `WhatsAppMessage`, `AppEvent` (all three empty on live), `User.whatsapp` and `AppState.lastTickAt` / `alertsDayISO` / `nudgeDayISO` (approved-destructive, #849): a database backup before the merge into `master`. After it `WHATSAPP_*`, `WHATSAPP_INBOUND_KEY` and `AUTOMATIONS_TICK_SECRET` can be removed in Coolify. Hermes: `/api/v1/papers` and `daily.xlsx` are gone.
- **The Orders Registry and Capacity screens left the app**, Beda 15-12 (#838, ADR 0111): plan files, orders (one by hand, corrected, cancelled, moved) and the TR weekly plan come in only through the API's cards and are followed on the Plan Tracker; `get_orders` with no MO lists a line's whole order list (by plan month). Capacity went whole: its screen, `get_capacity_day` / `simulate_order_load`, key `capacity.manage`, its tables and the fin rates. The menu's Planning section is gone (phone bar: Tracking · More); `/orders`, `/capacity` and `/import` open the Plan Tracker.
  Deploy notes: migration `20270112090000_drop_capacity` drops `CapItem`, `CapStep`, `CapLabour`, `CapScenario`, `LibFinRate` and five `Machine` columns (approved-destructive, #838): a database backup before the merge into `master`. Engine figures unchanged (the screen lock loses only its Orders rows).
- Dead code and unused things, Beda 15-12 (#837): the chat's leftover components (answer markdown, its tables, print, the floating dock), the inbox's page, push sender and sign-out unsubscribe, the recording slot, the old Paste production box and their tests; helpers no screen calls any more; 240 CSS rules of removed screens; the packages `react-markdown`, `remark-gfm`, `web-push` (111 packages with their dependencies). Migration `20270112100000_drop_removed_feature_tables` (approved-destructive, backup first) drops the empty tables of removed features (the Material tab's seven, drawing marks, worklists, machine board jobs and sheet cuts, old department hours, inbox and push) and ten `Settings` columns nothing reads. Shifts › History deletes a day's machine stops only (the old daily totals are gone).
- **Planning library = Parts maps + Gaps + Factory settings**, Beda 15-12 (#848, ADR 0112, supersedes ADR 0075): the Models (BOM) and Cut parts tables left the app (an Excel copy of the 65 models, 4,411 cut parts and 152 gap rows is in the project files), with the library's own gap notes; Gaps keeps Parts maps + Temporary maps. A TR BoM's map is made line by line (or pasted); a line's drawings are typed names. No seed from the library, and the API's `propose_parts_map_seed` and `propose_library_parts` are gone; `check_bom_parts` keeps "No parts map" and "Invalid map line". LV and MB had no cut parts: their maps are unchanged.
  Deploy notes: migration `20270112110000_drop_library_bom_tables` drops `LibModel` and `LibCutPart` and deletes the `LibGap` rows that are not "Temporary parts map" (approved-destructive, #848): a database backup first.

## 2026-12-15 afternoon, 15:11 Riyadh (master `abffcbb`, #832 alone: every app screen in Reports, sparklines, heat maps, cross-filtering, saved views, send times)

Deploy notes: no migration, no engine change. Only #832 (PR 843) is released: dev's Capacity / Orders removal (#838, a drop migration) waits for Beda's OK. After the deploy the production report's new pages go in through the API (`propose_report`).

### Added
- Reports read every app screen and work like a BI tool, set in the definition through the API with no release (Beda 15-12, #832): new sources = the Plan Tracker's grid and the Parts window per MO, orders at risk, work that stopped, work in progress by age, finished not on the MTR, the kits, Machine output and the MTR allocation; a tile's small line of its last days (sparkline; a line of bars in Excel); a heat map over a pivot (one Excel colour scale); tapping a chart's bar or a cell filters the whole report (cross-filtering; tap again to clear); Saved views beside the filters; send times for a report's Excel file, read by Hermes (`get_report_schedules`). The production report gets a Plan Tracker page (units left at each stage per MO, by line, and the watches) through the API after the release.

## 2026-12-15 afternoon, 14:57 Riyadh (master `705f9ea`, dev `37f1d8d`: Log without repetition)

Deploy notes: no migration, no engine change.

### Changed
- Log without repetition, Beda 15-12 (#836): Recorded lists production and extra work only (the attendance is Log › Attendance); its Day summary popup is gone (Machine output and Attendance show the same); Attendance's Recorded days popup is gone with its whole-day delete (the 30-day strip and the day picker show the recorded days; a stop is deleted on Machine stops).

## 2026-12-15 afternoon, 14:40 Riyadh (master `4a400a1`, dev `f5adb55`: the Production report's finished look, and every view by definition)

Deploy notes: no migration. After the deploy the production report's new definition goes in through the API (`propose_report`), so the look and the new views (#828) follow it.

### Added
- Reports do every view the app draws, set in the definition through the API with no release, Beda 15-12 ("any shape, very advanced, very professional", #828): tables like the Plan Tracker (heads grouped over columns, cells coloured by rules: data bars, colour scales, icons, a colour when a condition holds; rows under heads that fold with their subtotals; a filter on every column; sort by any head), a tree like the BoM map (nodes with status, figures and links, folding), a tile's change against the day or period before, tabs inside a section, slicers on any field over the whole report. In Excel: the heads merged, Excel's own conditional formats, outline groups, AutoFilter, and Excel's own doughnut, scatter, radar, funnel and waterfall charts (a pie is a doughnut, as on the screen). The production report gets an Orders map page and the Delayed MOs table by line with its rules.

### Changed
- The Production report looks finished, Beda 15-12 ("very very bad", both the screen and the Excel; #823): the day's checks are one panel (a count per level, one row per finding with its area bold and its link, the first five shown) and, in Excel, a small table with the level in its colour; Excel is all Calibri, a figure that opens its rows is dark green (no web blue underline), rows are taller and long texts wrap; a line card's counts sit on an even grid; a report's chart has no Export of its own and a narrow chart names its target in its legend; a tiles strip fills the width whatever its count. **The look is in the definition** (ADR 0107 §8): the Excel font, sizes, colours and row heights (`look.excel`), a section's frame and colour bar, tiles as cards and a tile's colour, a chart's series colours (`line` = its line's), compact tables, a column's Excel width, how many findings show: a change of look is an API edit. The Production report's own layout (the 7-day charts in their lines' colours, full-width Daily Report tables) is set through the API after the release.

## 2026-12-15 afternoon, 14:27 Riyadh (master `af7a2a4`, dev `6d6f18f`: the cutting planner is a separate application)

Deploy notes: migration `20270111090000_planner_separate` drops `CutPlan`, `CutPlanLine`, `LibLaserCutParam` and eleven `Machine` columns (approved-destructive, #818): a Hostinger VPS snapshot was taken before the merge (live DB checked after: the tables and `Machine.planCode` gone, 17 machines kept). Both images (the app redeployed after one re-run of the Coolify call that timed out on the runner) (the app and `atc-planner`). Engine figures unchanged. Server step after it: `planner.bedaaps.tech` behind Authelia and the planner keys removed (DEPLOY.md); until then the planner stays locked.

### Removed
- **The cutting planner left the app; it is a separate application**, Beda 15-12 (#818, ADR 0110, superseding ADRs 0014, 0038, 0052, 0058, 0068): no Plans / New plan / Manual / Free nesting pages, no `/planning` proxy or `/api/planning/*`, no Machine plan, laser times, plate need or week plans compared, no planner tools or cards on the API, no Laser cut parameters; Plant setup keeps a machine's code, name, place, lines and note (plan code, thickness, cutting speed, handling and rate left with the planner); the Thursday alert keeps the week so far without the lasers and plate; the BoM check keeps its map and cut-parts findings. Planning = Orders + Capacity (Capacity's fin machines = the "Fins" work); Admin › Planning library = **BoM tables** (models, cut parts, gaps, fin rates) + Factory settings. The planner runs alone on its own files (gaps and machines copied 15-12, its cut parts kept as they were: 461 of the app's had no design code; `machines.csv` now holds lines / active / speed % / handling; its SQLite migration 0012) at `planner.bedaaps.tech` behind Authelia; Beda brings data into it by Excel.
  Deploy notes: migration `20270111090000_planner_separate` drops `CutPlan`, `CutPlanLine` (0 rows on 15-12), `LibLaserCutParam` and eleven `Machine` columns (approved-destructive, #818): a Hostinger VPS snapshot before the merge. Server (owner or the ATC Server session): DNS `planner.bedaaps.tech` -> the VPS, the domain on `atc-planner` in Coolify with the Authelia forward-auth labels the panel uses, `PLANNING_SHARED_KEY` / `ATC_APP_URL` removed from `atc-planner` and `PLANNER_INTERNAL_URL` / `PLANNING_SHARED_KEY` from `atc-app`, then redeploy both. Engine figures unchanged.

## 2026-12-15 afternoon, 13:18 Riyadh (master `8371847`, dev `3fb9b90`: links to the removed Dashboard report)

Deploy notes: no migration, the app only (no planner change); engine figures unchanged.

### Changed
- The Dashboard report removed from Reports through the API, Beda 15-12 (card #2823, no release; its definition is in Change history): Reports = the Production report; `/dashboard` opens it, and `/dashboard/management`, the day's checks' "Delay notes" finding and the week summary's link open the Production report's **Delayed MOs** page (where delay notes are typed) or Reports instead of the gone tab (#819, `delayedMosHref`).

## 2026-12-15 noon, 12:46 Riyadh (master `1f1d43b`, dev `a78617a`: Reports builder and the production report, Shifts into Log, later stages close earlier ones, MTR pairs and names)

Deploy notes: five migrations: `20270108090000_report_defs` and `20270110100000_production_report` (the `ReportDef` table, the Dashboard and Production reports), `20270109090000_mtr_item_pairs` and `20270110110000_mtr_item_unclear_names` (MTR item pairs and names), and `20270110090000_drop_report_copies`, which drops the `ReportCopy` table (approved-destructive, #802); a Hostinger VPS snapshot was taken before the merge. Engine figures changed by rule: ADR 0106 (#797, the number, screen and Excel locks re-taken in #799) and ADR 0108 (MTR pairs, through the library's rows); #809 adds the production report's figures to the number lock. Before the release, #813 made the full suite green on dev (tests only) and #815 re-took the bundle baseline of /log and /shifts (ADR 0109). No planner file changed, so `atc-planner` stays as it is.

### Added
- **Reports**, Beda 15-12 (#802, ADR 0107, part 1): the Dashboard area is Reports, a tab per report. A report is a definition kept as data (`ReportDef`, migration `20270108090000_report_defs`): its filters, pages, sections and blocks (tables, tiles, cards, meters, charts, notes) over the app's report sources; Claude adds, changes, orders or removes one through the API's cards (`get_report_catalog`, `get_reports`, `run_report`, `propose_report`, `propose_report_remove`) with no release. Every report exports Excel (a sheet per page, Excel's own bar / line / area / combo / pie charts, figures linked back to the app; logged in Change history) or PDF (the page printed). The Dashboard is the first report (`/dashboard` opens it), its delay notes as before; the Management report screen and its top-5 / reason-chart code are gone. Next (part 2): the production report rebuilt as a report, the Management Excel file and the report copy preview removed.
- **Production report** on Reports, Beda 15-12 (#802 part 2, ADR 0107): the sheet-shaped production report rebuilt as a report (`production`, migration `20270110100000_production_report`): Summary (the day's checks, tiles, lines, 7 days per line, pieces by stage, top delayed), Daily Report (lines, the departments of TR / LV / MB with target and achieved, attendance), Machine Logs, Delayed MOs, MTR (week plan vs supplied with its Gap, the day's MTR rows), Extra work and Sources; Excel = one sheet per page in the house style with Excel's own charts. Any figure (a department's units or pieces, a machine row, a delayed count) opens the paper rows behind it: on the screen the Sources page filtered to that figure, in the Excel file a link to those rows of the Sources sheet. The day's **Report readiness** (Blocked / Needs review, each with its screen) is on the tab. The engine gives the figures by name (`result.production`; no figure changed: number, screen and Excel locks unchanged, `productionFigures.test.ts` holds them equal to the grids).

### Changed
- MTR items: an HV + an LV cable box are one Cable Box, every MTR name mapped, Beda 15-12 (#804, #805, ADR 0108): an MTR item may have a pair part (`LibMtrItem.setPart`, HV / LV). A pair counts once both boxes went out, on the day the second did. An HV box alone counts nothing. An item's spelling ignores case, dashes and spaces. Items marked `Accessory` (Top Cover Support, Inspection Cover, Bushing Plate …) count on no component and are kept apart from the names not mapped. One reading, `mtrCounted` in the engine's `mtr.ts`, feeds the MTR supply, the week's PLAN vs SUPPLIED, the Dashboard's Delivery row and its Sources. Log › MTR › Reconciliation adds accessories and in pairs. Migration `20270109090000_mtr_item_pairs` adds the column and 46 rows: the pairs, Mono Block Frame → Mono Frame, Drain Valve Box → Drain Valve, the arrester bracket assemblies → Arrester Bracket, and the accessories. Before it, MOs 51661 / 44399 had no CB delivery from their 14-12 HV / LV boxes. Then the old unclear names on Beda's card (#810, migration `20270110110000_mtr_item_unclear_names`): LV link boxes and Mono Block → Mono Box, Cable Box With Holes → Cable Box, Top Cover Plate, Cover Plate, Encloser / Enclosure and MB Connection → Accessory; 'Tank & Top Cover' and 'HV/LV Cable Box' on one line stay not mapped (two components on one line).
- Shifts moved into the Log, Beda 15-12 (#800): the Tracking menu is Dashboard, Plan Tracker, Log; the Log's entries are Recorded, Attendance, Machine stops, Closing, MTR, Data quality (Attendance and Machine stops = the Shifts page's two views, the day and section kept between them). Every address and screen stays.
- Welding, painting and the MTR close the earlier stages with all their parts, Beda 15-12 (#797, ADR 0106): a part that is not key (ribs, stiffeners, brackets) counts the units a later stage closed (Parts window, BoM map, Free nesting; TR, LV, MB), and TR shot blasting is never below painting on every component (Plan Tracker, Trace's carried line, the engine's `shotBlast`); a late earlier paper adds nothing on top. Data quality no longer lists an earlier stage recorded below a later one. Number, screen and Excel locks re-taken: only the Details, Pieces, Sources tabs, the shot blasting and the TR Plan Tracker's SHB moved.

### Removed
- Report copies and their preview (`/dashboard/reports` opens the Production report; ADR 0102 deleted, superseded by ADR 0107) and the Management report's Excel file (the API's `reports/management.xlsx` answers 404), Beda 15-12 (#802). **Migration `20270110090000_drop_report_copies` drops the `ReportCopy` table (approved-destructive, #802): take a backup before the merge into `master`.** The old production report file stays on the API only (`reports/daily.xlsx`) until Beda approves the new one (#806).

## 2026-12-15 morning, 09:35 Riyadh (master `e9f1a9d`, dev `1f78204`: menu trimmed, feature flags and Assembly readiness removed, production report content)

Deploy notes: migration `20270107090000_drop_feature_flags` drops the `FeatureFlag` table (approved-destructive, #794); a Hostinger VPS snapshot was taken before the merge. Engine figures unchanged; the number, screen and Excel locks were re-taken in #792 for the report file's MTR, Daily Report and Sources grids only. No planner file changed, so `atc-planner` stays as it is.

### Changed
- Menu trimmed, Beda 15-12 (#794): Tracking = Dashboard, Plan Tracker, Log, Shifts. Trace has no menu entry (it opens from the Plan Tracker's MO / BoM links, the Dashboard and Ctrl+K, and lights the Plan Tracker). The Log's views are Recorded, Closing, MTR and Data quality: Recorded switches to Machine output and Closing between Waiting and Closed on the screen itself (`ENTRY_FACES`, `components/ViewTabs.tsx`); every address stays.
- Production report file (Excel), Beda 15-12 (#792): the MTR sheet has a red **Gap · W<week>** card at the top beside Pieces supplied and MTRs (the Total gap of its WEEK PLAN vs SUPPLIED table); the Daily Report sheet shows a USS line's Bending as its Cutting (the LV departments table, the USS MOs' BEND columns and their Sources blocks; the report only, the screens keep the USS bending papers, ADR 0104); the KPIs sheet left the file (the KPIs stay on the Management report and its file). Line targets in Factory settings set to TR 30 and USS 10 a day (data, through the API's card). Number, screen (the assistant's report text) and Excel locks re-taken: only the MTR, Daily Report and Sources grids moved.

### Removed
- Assembly readiness (`/tracker/assembly`), Beda 15-12 (#794): its statuses are the Plan Tracker's; the Dashboard's "MOs waiting" / "MOs missing parts" links and the old address open the Plan Tracker.
- Feature flags, Beda 15-12 (#794, ADR 0105 superseding ADR 0031): the screen (`/admin/flags` opens Users), `get_feature_flags` / `propose_feature_flag`, `flag()` / `useFlag` and the `FeatureFlag` table (**migration `20270107090000_drop_feature_flags` drops it: approved-destructive, after the release's backup**; its history stays in Change history). WhatsApp's one gate is the number on an account (the flag stood at owner only and no account carries a number, so nothing changes).

## 2026-12-15 early morning, 01:33 Riyadh (master `b707e88`, dev `52314ba`: one Dashboard, Reports preview and export)

Deploy notes: migration `20270106090000_report_copies` adds the `ReportCopy` table (expand only); a Hostinger VPS snapshot was taken before the merge. Engine and planner unchanged (number lock as before); the screen lock was re-taken for the Dashboard's new units complete figure (#788, only its 18 Dashboard hashes moved). Bundle baseline: /log 250.6 and /shifts 253.8 kB re-taken where dev met master's #688 (ADR 0103).

### Added
- Reports: preview, check, then export (#784, ADR 0102; Beda 14-12, Excel only). Dashboard › Reports › the Management report or the production report opens a wide preview of the very file that will be downloaded (its sheets with row counts, frozen headers, find, zoom), its day, shift, lines, last paper and last MTR, and a readiness of Ready / Needs review / Blocked: a day with no papers is Blocked (never another day's figures), the day's missing papers, production without attendance, Data quality findings, delayed MOs without a reason or plan and a line without a target need review, each opening its own screen. Export gives that same file, only to the account that made it, within an hour and while no paper, plan, MTR row or note changed (else Refresh preview); the findings reviewed and the review note are kept with the export in Change history. The Dashboard's two direct Excel buttons left; the API's report files are unchanged. Migration `20270106090000_report_copies` adds the `ReportCopy` table.
- Reports › Daily Production Report: **Whole month** (as before) or **This day only** (#785): the same builder over the picked day's day, night and whole-day runs (no month view, the day's extra work), so its figures are the month file's of that day; the month file's review also names the other days of the month short of papers or attendance.

### Changed
- Dashboard: one screen with the Management report (#782). The lines are summed up once (units complete apart from component achievement), the shift's production sits beside its run and the whole day's output vs the daily target, new interactive charts show each line's last 7 days (units made, target, difference; a day with no paper is left empty, never 0; a tap opens its papers on the Log) and why orders are late (a tap filters the orders), and every MO of the three lines is in one orders table with search and line / status / reason filters and the delay notes. The Delayed MOs list and the status bars left (the table and the summary carry them); `/dashboard/management` opens the Dashboard on the same day and filters.

## 2026-12-14 late night, 23:00 Riyadh (master `a0b0263`: PR #688 merged straight into master)

### Changed
- Plans (the embedded planner) share the app's workspace look: the operations palette, table styling and KPI cards, the full width, and one top toolbar in the app's bar with plan search, source, release status, reset, CSV and actions (#688); the planner's static bundle was rebuilt. No data model or scheduling change.

## 2026-12-14 late night, 22:49 Riyadh (master `1bfcb1b`, dev `627e5e4`: Part group for split parts map lines, Planning library cleanup)

Deploy notes: migration `20270105090000_library_unused_columns` drops Sheet cut times and 21 Models (BOM) columns, and the planner's migration `0011_library_unused` drops its old copy of Sheet cut times (`atc-planner` is rebuilt); a Hostinger VPS snapshot was taken before the merge. Engine: Part group (number lock unchanged, no map has a group yet).

### Changed
- **A pooled parts map line can be split** (Beda 14-12: one line per drawing part, by its name and count, one numbering for every TR BoM): the old line stays as a **Part group** of its new single parts, its papers' pieces counted on them by their pieces a unit, so recorded papers keep their units; Parts maps shows "Group of #…", the `propose_parts_map_change` card takes `set.group`. Engine: number lock unchanged (no map has a group yet). ADR 0100, #772

### Removed
- **Planning library: Sheet cut times and the unused Models (BOM) columns left** (Beda 14-12, TR): the **Sheet cut times** tab (estimated minutes per sheet by thickness, Low / Medium-Low) is gone; laser time has one source, **Laser cut parameters** (ADR 0057). The planner's Capacity tab no longer estimates Bodor hours for a plan built before the engine kept them: it shows no Bodor load and says so. **Models (BOM)** keeps model_id, kva and status, the three the build reads; Dec qty, In W48, assemblies, sheets per unit and its 11 thickness columns, part-line counts, has fins, gap count, family and rev are dropped. No plan figure moves. Migrations `20270105090000_library_unused_columns` (app) and `0011_library_unused` (planner), #774

## 2026-12-14 night (`dd49bac`, dev `707b575` into master: the 3D view left the app)

Deploy notes: migration `20270104090000_drop_lib_shapes_3d` drops the Planning library's 3D shapes table and its rows; a Hostinger VPS snapshot was taken before the merge. `atc-planner` rebuilt for the shared colour tokens only (#771 rebuilt its web `out/`). Live 14-12 at 22:14 Riyadh (`/api/version` = `dd49bac`).

### Removed
- **The 3D view left the app** (Beda 14-12: not accurate enough): Trace's BoM map has no 3D meter box or 3D transformer any more (no Map / 3D switch, Assembly pick or full screen); the Planning library's **3D shapes** table is dropped and three.js leaves the app. The map's tree, its drawer and the parts map fixes are as before. ADR 0099 (replaces 0094, 0095, 0096, 0098), #769

## 2026-12-14 evening (`de0ba2a`, dev `8e617fe` into master: Routing for the three lines, transformers drawn in their real shapes in 3D)

Deploy notes: two migrations (`20270102090000_lib_routing`, `20270103090000_lib_shapes_3d_tank`: new tables + seeds, nothing dropped); a Hostinger VPS snapshot was taken before the merge. No planner file changed, so `atc-planner` stays as it is. Engine reads the routing table: number lock unchanged. Live 14-12 at 21:16 Riyadh (`/api/version` = `de0ba2a`).

### Changed
- TR 3D: **one drawn reference per group of alike BoMs** (family + its extra assemblies: 14 USS with a cable box, 14 USS with cable + mono box, 10 SEC pad …, 16 groups). The first reference, 14002E13M13, is now drawn complete: tank (base pan, L front wall with its holes, frame angles with their 56 holes, base channels + 10 supports, stiffeners, LV monoblock and HV chamber frames, S.S plate, HV angle support, clamping angles, lugs), cooling fins A 41 + B 14 with their rods, and the top cover (59 holes, lug, marking supports): 120 plates read off 022-14002E13D13 rev 2 + 051. The group's other BoMs borrow a part of the same assembly and name, stretched to their tank and marked ≈ (only with the same pieces); drawn parts no map line takes are drawn "Not on the map"; the tank's size comes from its drawn walls. Migration `20270103090000_lib_shapes_3d_tank` (frames `tank` / `top` + the seed). ADR 0098, #763
- **Routing** for TR, LV (USS + PSS) and MB: Planning library › Factory settings › Routing (line pick) lists each component's steps in order (and an MB part's own by Parts #: the box and bottom cover Blanking -> MB Press, brackets GF / Blanking -> B5 benders), the machines a paper may name (by name or asset code: "Bodor 1 (B4-09)" is also "B4-09") and the step it is finished at, changed with the library's editor. The engine reads a component's stages, finishing stage and press from it (no figure moved: number lock unchanged); a paper row on a stage or machine off its route is marked on the recording card and listed in Data quality as **Off route** (3 of the 1,975 rows recorded so far). Migration `20270102090000_lib_routing` (table + seed). ADR 0097, #762
- TR 3D draws a part in its real shape when the Planning library's new **3D shapes** table has it (each piece's plates: outline, holes, thickness, from the design drawings; changed in the app by card). Pilot: 14002E13M13's core frame (58 plates read off 058-14002E13D13 rev 2 sheet 2: bent beams with their holes and flange tabs, trapezoid stiffeners, rod angle ribs, channel bridges, L feet, Z tapchanger supports). ADR 0096, #758, #760
- TR 3D on Trace draws every parts map line with its map count and each piece at its library cut part's size (14002E13M13's 10 pressing beam stiffeners: 6 on the lower beams, 4 on the upper, by their cut part names; was 16 for every BoM). The tank / cable box / mono box shell keeps its outline. #756

## 2026-12-14 afternoon, third (`ade3b24`, dev `162ab46` into master: one assembly alone in 3D, a bigger 3D view with full screen)

Deploy notes: no migration, nothing dropped, so no manual backup. No planner file changed, so `atc-planner` stays as it is. The first try (PR 750, master `441be16`) never deployed: GitHub Actions stopped on the account's spending limit until the repository went public; this release carries both. Live 14-12 at 16:04 Riyadh (`/api/version` = `ade3b24`).

### Changed
- **Bigger 3D view + full screen** (#752, Beda 14-12): the 3D frame on Trace (transformer and meter box) takes the screen's height, its part list grows with it, and a Full screen button opens the whole 3D view full screen (Esc or the button closes it; hidden where the browser can't).
- **One assembly alone in 3D** (#748, Beda 14-12): the 3D view's Assembly pick (transformer: Tank, Fins, Top Cover, Core frame, Cable Box, Mono Box…; meter box: Body, Bottom cover, Main door, Inner doors, Hinges…) hides every other assembly and brings the camera close; the part list and counts follow it.

## 2026-12-14 afternoon, second (`1d75351`, dev `0f62e67` into master: transformers in 3D on Trace, the MB Production Report's reading rule, a plan file moves an earlier month's order)

Deploy notes: no migration, nothing dropped, so no manual backup. No planner file changed, so `atc-planner` stays as it is. Live 14-12 at 15:09 Riyadh (`/api/version` = `1d75351`).

### Changed
- **Transformers in 3D on Trace** (#742, ADR 0095, Beda 14-12): a TR BoM's (or MO's) Map opens on a 3D transformer drawn at its own size from the Planning library's cut parts its parts map lines link to (tank, top cover, cable box, mono box, core frame, fins), each line coloured by its live state (Done / Missing / In progress / Not started), with the meter box's part list, highlight, exploded view, stage picker and Show filter; a line the drawing does not place is marked ≈. Meter boxes unchanged; LV has no 3D yet.
- **The MB Production Report is read the same way every day** (#743, Beda 14-12): the paper-reading rules (`get_recording_lists`) map its welding rows to their steps (the automatic stud machine, the robot and the main door corner welding included) and its summary's MB WELDING per part to Welding, never the grinding rows again. 10-12 fixed to match 12-12 / 13-12 through the API (Grinding -> Welding, the four missing step lines added; no plan figure moved).
- **A month's plan file moves an order from an earlier month into its month** (#739, Beda 14-12): an order the file lists that the plan keeps under one earlier month (Dec-2026 Rev 2.0: 39835-001 on Nov) is moved, its row, key and production with it, shown on the card as "Month Nov-2026 → Dec-2026"; one order typed for a later month (`propose_plan_order`) moves the same way. An order in two months, or in a later one, stays and is listed "Kept under another month". TR, LV and MB.

## 2026-12-14 early afternoon (`0bd7ee3`, dev `3385e22` into master: meter box maps per design, a Single box's one glass holder, meter boxes in 3D on Trace)

Deploy notes: no migration, nothing dropped, so no manual backup. An engine RULE (#733, ADR 0093): number, screen and Excel locks re-taken in #735. `atc-planner` rebuilt for the shared colour tokens only (#734). The Dashboard headline test still read MB 29 % after #735; set to 30 % in the release PR (738). Live 14-12 at 14:24 Riyadh (`/api/version` = `0bd7ee3`).

### Added
- **Meter boxes in 3D on Trace** (#734, ADR 0094): an MB BoM's map opens on its **3D box** (Single or Double 2.3, drawn from the design drawings): every part coloured Done / Missing / In progress / Not started from the map's live counts (all MOs or the one picked, any stage), made parts on no map line "Not on the map", bought items faded or hidden, the part list beside it, an exploded slider, a picked part lit in both and opening the map's drawer. three.js loads only with that view.

### Changed
- **A Single meter box takes one glass holder** (#733, ADR 0093, MB; RULE, number lock re-taken): the pieces a box of a part by the box kind (plan product DMB / SMB): SMB Glass 1, DMB 2, hinge covers 3 for both. SMB Glass papers now make a box per piece (09-12 fixture: SMB 21020 + 21022 Glass 240 -> 480 boxes).
- **A meter box design's own parts map** (#731, MB, LV too): a box line's map may be named by an FG of its plan (DMB FG-LV-B-DMB-000002, SMB FG-LV-B-DMB-000001), the engine's own second look-up, so DMB and SMB each get their parts by the production Excel's codes. Parts maps lists the plan's FGs; Trace's BoM map, the Gaps check and the readiness flag read a BoM's FG maps; no figure changes until such a map has lines.

## 2026-12-14 noon (`dfe28b6`, dev `9e8368f` into master: the planner image builds in minutes)

Deploy notes: no migration, nothing dropped, so no manual backup. `atc-planner` built from the new Dockerfile (same planner code); the app image again with the docs. Live 14-12 at 11:02 Riyadh (`/api/version` = `dfe28b6`).

### Changed
- **Planner image in minutes** (#725, after ADR 0091; CI only, TR's cutting planner): the Nestbolt build step keeps only its binary, so the layer cache holds a few MB instead of the Rust build tree (that upload alone took ~8 min), and the plan_build tests run on every core of the runner.

## 2026-12-14 late morning (`c3406b4`, dev `c03f42d` into master: Gaps and Data quality one place each, the daily report's Cutting / Bending row, a BoM under two FGs counts, fewer CI minutes)

Deploy notes: no migration, nothing dropped, so no manual backup. No planner file changed; #711 changed the planner image workflow, so `atc-planner` was redeployed with the same image. Live 14-12 at 10:36 Riyadh (`/api/version` = `c3406b4`). An engine RULE (#721, ADR 0092): the number lock is unchanged (the fixture has no such row); the Excel, screen and number locks were re-taken in #720 for the moved departments grid only.

### Changed
- **A paper row with only a BoM listed under two FGs counts** (#718, ADR 0092; engine rule): BoMs 44004E13M12 / 44005E11M11 are on the plan as FG-… and TX-…; a row naming only the BoM now goes to the FG of its first open order in the queue instead of counting nowhere. Number lock unchanged (the fixture has no such row).
- **One TX row "Cutting / Bending" in the Daily Report's departments table** (#717; the Excel file and `get_production_report` departments): the Bending row that repeated the Cutting figure (ADR 0018) is gone, so nothing reads as counted twice; same figures and Sources links. Excel, screen and number locks re-taken for the moved grid only.
- **Data quality: one page** (#716): Log › Data quality is the one Data quality page; Tracking › Data quality left the menu and its address opens the one page's Issues. The one feed took what only the Plan Tracker's review listed: a new **Orders** source (closed below plan, above plan, no stage detail; each with its Plan Tracker link), papers that look copied or carry an unreadable Parts # (under Production papers) and each line's Plan Tracker vs Dashboard and open Plan Tracker vs Trace totals (among the Reconciliation checks). The review's own "Stage ahead" went (the engine's Stage order is the one rule, ADR 0090), and its "Paper check" / "Unassigned" were the feed's "not counted" / Allocation already. Every issue names its line as TR, LV or MB. `get_data_quality` returns the same.
- **Gaps: one tab** (#714): Admin › Planning library › Gaps is the one place for what a parts map or the library lacks, in three sub-tabs: Parts maps (the parts check of TR, LV or MB's active BoMs, critical first, each with an Open link to the screen that fixes it), Temporary maps and Library (the kept gap rows). Log › Data quality counts the parts-map findings on its Parts maps row and links there (no issue per BoM any more); Tracking › Data quality drops its own "No parts map" / "Invalid map" list (and its second map-validity check) for a link; the Plan Tracker's no-map note opens the Gaps. `get_library_table gaps` and `check_bom_parts` unchanged.
- **Fewer GitHub Actions minutes** (#710, ADR 0091; CI only, no screen): the planner image keeps its build layers in GHCR (`atc-planner:buildcache`), so Nestbolt is not compiled again on every build (~15 min to a few), and a release PR into `master` is checked once when opened, not on every merge into `dev`; the deploy still tests a tree the PR did not, and CI can be run by hand.

## 2026-12-14 afternoon (`078b71f`, dev `178a678` into master: one filter bar, the weekly plan checked before import, executive overview, MTR allocation, Capacity in minutes, extra work, papers in the app)

Deploy notes: no migration, nothing dropped, so no manual backup. App and `atc-planner` together (#676, #697 changed the planner). Live 14-12 at 09:25 Riyadh (`/api/version` = `078b71f`).

### Changed
- **One filter bar everywhere** (#707, brief phase 9, all three lines): Closing's line (the line switch), search and status sit in the shared bar with its count, one Reset (the table heads' filters too) and export; the Dashboard and "No row matches" use the same Reset; the Planning library's tables get a search, a count and export in the bar (Add a row as its action); Capacity's simulated orders use the shared search and filter; an idle filter shows its name alone, no "All". Plan Tracker: Missing parts with Departments picked lists only orders missing a part at those departments (a welding shortage is not a cutting one), TR, LV and MB (`lib/domain/trackerFocus.ts`).
- **Weekly plan checked before it goes in** (brief phase 8, #698; TR: LV and MB have no weekly plan): the Orders dry run and the API's `propose_weekly_plan` card show what the file changes against the week as stored (components added, removed, retargeted, oven days moved; unchanged = safe to bring in again), the six daily targets and their sum, oven days on a day off, cutting due days already past (oven day less 4, a Friday back to Thursday) and the TR orders it turns Delayed or at risk; `get_week_plan_check` reads the same for a stored week. Nothing is blocked.
- **The planner runs its build scripts as they are** (#644, after #464 / ADR 0073; TR only, LV and MB have no cutting planner): the Sparrow nesting code no build could reach is gone (its rules NR16 / NR17 / NR21, its Build info rows and the `spyrrow` package), and the old `nonest.py` that rewrote the workbook and release-check scripts at run time is gone: those rules are now the scripts' own text (`nesting.no_nest`, `day_summary.py`), with the W48 tracker reader and the 22 h legacy Bodor limit no build used. W50 rebuilt before / after (Batch by model nested and not, Fit the nesting 90 not nested): the same workbook, DXF and release check, only Build info rows differ. A day built alone keeps the pieces it takes from any sheet size of a later day (NR31 pull_scope any; the 22 h limit hid it).
- **Cutting plan page: estimate and nesting side by side; plan names keep the week** (#699; TR: LV and MB have no cutting planner): a plan's tiles show the scheduler's Sheets / Plate use **(estimate)** beside **Sheets / Plate use (nesting)**, read from the real nesting when the plan is nested, else the rough nesting preview (Beda 14-12); a plan built from Production Control's weekly plan is named `WEEK-50` (it read `Production_Control_W`, the week cut off). Planner image only.
- Log: a recording's papers open inside the app, never another tab: a photo to zoom, move and turn, a PDF in a frame, an Excel / CSV paper as a table (`/uploads/papers/<name>/preview`), the words it was read from; Download beside it. The chips above the table are one folded **Papers** line and a small table (who, when, rows, what it holds, Its rows, Void all); a recording with no file says how it came (#694).
- **Papers out of stage order are recorded; work on no plan is kept** (#689, ADR 0090 superseding ADR 0041; TR, LV, MB): a production row ahead of the stage before (welding before its cutting paper) is recorded with no reason asked, marked on the card and listed by Data quality's Stage order until the earlier paper comes (the engine's floor already counted it). A paper's lines on no plan (recut, repair, repaint, a part made extra, a logo plate) go on the same card as **extra work** (`propose_record_papers` `extra`): kept with the paper, shown on the Log's new Extra work view (void / put back), the Day summary and Machine output marked Extra, `get_log_rows` / `get_day_papers`, and the last sheet of the Dashboard's Excel file; never in a plan figure (no number changes).
- **Capacity in minutes, stops counted once** (brief phase 7, #692; TR, LV, MB): every Capacity resource shows its required minutes against the available minutes and the minutes short (600 on 480 = 125 %, 120 min short; no availability = no capacity), also in `get_capacity_day`; a machine's overlapping stops count once in the stop rankings (08:00-09:00 and 08:30-09:30 = 90 min). The BND-1 overload is explained in `docs/audit/2026-12-14/README.md`: the MB target of 300 boxes a day needs 188 % of the presses on the standard times.
- **MTR: where the supply went and its balance** (brief phase 6, #690; TR: LV and MB have no MTR): Log › MTR gains **Allocation** (per project + component the engine's own fill: by model, the project pool, each order supplied / needed, excess, no order of the plan, the lines read by a fallback) and **Reconciliation** (the supply at the cutoff in parts that add up: on the rows = product not mapped + counted; counted = allocated + excess + no order + unexplained, 0 when the fill holds), the MTR products no library item maps, **Ready = dispatched** against **Done = received** (Beda 14-12), and the TR MOs whose delivered units would change if only Done rows counted (information: any MTR line still counts). The rows show the status in those words, and the report's MTR tab now writes the sheet's own status (it showed Ready as "Closed"; number and Excel locks re-taken for that text only, no figure changed).
- **Delivery KPIs in the KPI table** (#628 phase 5 with brief phase 5; TR, LV, MB): on-time delivery this month (TR by quantity against the weekly sheets' oven days; LV / MB "not available": no receipt source), overdue units and kits ready for the orders due in 3 working days join the KPIs on the Management report, its Excel and the Dashboard's Excel (`deliveryKpis.ts` through `kpiDeliveryOf`; read once a report).
- **Executive overview + top exceptions + KPI dictionary** (brief phase 5, #682; TR, LV, MB): the Dashboard opens on one row per line: on-time to plan by quantity over the month (TR: each weekly sheet's component oven day, from the first sheet that dated it, met by the units painted or delivered by that day, oldest day first, each line capped; LV / MB: Not available, no receipt source), overdue units of the Delayed orders with the oldest due day, at-risk units with the units the app cannot judge beside them, kit readiness for the orders due in the next 3 working days and each line's top blocker. The Management report starts with the five delayed MOs longest past due under its filters (cause, corrective action, deadline). `docs/kpi-dictionary.md` defines every KPI; the API's `get_executive_overview` reads the same. No engine figure changes.
- **An Excel or PDF paper kept with its recording** (#684; TR, LV, MB): `POST /api/v1/files` takes a PDF too, and a paper's Excel file or PDF is kept as the recording's paper like a photo.
### Fixed
- **Deleting a plan from the Plans list no longer opens it** (planner web; TR only, the cutting planner): the delete dialog's Delete click also reached the plan's row behind it, so the page went to the plan being deleted and its Days for the operator's nesting and Capacity cards said they could not load it (its file had just moved to 98_Backup). The dialog's clicks stay in the dialog now; the list reloads without the plan.

## 2026-12-14 midday (`f254ead`, dev `73f95dd` into master: the day's alerts and papers through Hermes, data quality, assembly readiness, a paper's balances)

Deploy notes: migrations `20261230090000_papers_nudge_claim` (expand) and `20261231090000_recording_text` (one nullable column, expand only); nothing dropped, so no manual backup (the VPS snapshot of 04:33 UTC stands). App and `atc-planner` together (#465 changed the planner). Live 14-12 at 08:29 Riyadh (`/api/version` = `f254ead`).

### Changed
- **The Dashboard's Excel file opens on the KPIs** (#628 phase 3; Beda 14-12: it is the file management gets; TR, LV, MB): the production report file (Dashboard button, `/api/report/excel`, API `reports/daily.xlsx`) now has the KPIs sheet first, the same week and month KPIs per line as the Management report (one module, ADR 0089), and opens on it; every other tab, chart and picker as before (its numbers were already the current data written into the sheet's layout; the Total row's achievement is weighted since PR 650). The Management report's own Excel keeps its KPIs sheet.
- **Data quality** (brief phase 4, #672; TR, LV, MB): Log › Data quality (`/log/quality`) and the API's `get_data_quality` list what in the data needs a person: expected papers not recorded on the last working day, recorded rows the engine could not count, rows placed on no order, shifts with production and no attendance, an earlier stage recorded below a later one, the MTR sync's freshness and rows with text quantities / dates, no MTR number or identical copies, the active BoMs' parts-map findings and the engine's consistency checks; each with its severity (critical / review / info), its source, what to do and a link to correct it. An overview per source (health, last update, effective day) and the reconciliation checks; sources the factory does not record show "Not applicable". Reads only; no figure changes.
- **The day's alerts go out through Hermes** (#628 phase 5; Beda 14-12: the inbox is gone; TR, LV, MB): the clock no longer writes the morning alerts, the 10:00 missing papers or the Thursday / Saturday reports into the retired inbox or pushes them; the API's new `get_alerts` gives the day's alerts and reports for the account's lines, and Hermes sends them to WhatsApp at 07:00 (and `get_missing_papers` at 10:00). `AppState.alertsDayISO` / `nudgeDayISO` are no longer read (drop in a later contract migration).
- **Assembly readiness** (brief phase 3, #667; TR, LV, MB): the API's new `get_assembly_readiness` gives per open order the whole kits made, the kits transferred (TR: on the MTR; LV / MB record none), the kits free, the first step holding the next kit back (the earliest stage of the component's route at the kits made, the key parts short for the next kit and the whole order, and the kits making it would release) and each component's stage balance (the Batch Balance). Read off the engine's own units and Parts window; no figure changes.
- **A paper's card shows the balances it moves** (brief phase 2, #664; TR, LV, MB): `propose_record_papers` now lists, beside the MOs that move, each component stage's whole sets before and after of its plan, what is left, each part's pieces (before → after of the need, excess, and the pieces short for the next set), the engine's own verdict on every new row (placed on which MO, or why it is not counted) and what only needs a look (machine, MO, FG or part not in the lists, counted as pieces only): kept with the row, never a refusal. Approved after other records moved those balances, the card is stale and records nothing, so the new figures are shown first. The request Hermes sends is unchanged.
- **Thursday report** (#628 phase 5; TR, LV, MB): on Thursday mornings the week so far comes (Saturday to Wednesday, the Saturday summary's own figures per line), each TR laser's availability and utilisation this week, and the plate the cutting plans on the machines still need from today on (heaviest first; Machine plan readers). No migration.
- **Work in progress age and laser use** (#628 phase 5; TR, LV, MB): every open order that has started shows how many days since its first paper (`get_wip_aging`, oldest first); the KPIs on the Management report and its Excel file add the open orders in progress and the oldest one's days per line. `get_laser_times` adds each TR laser's availability (worked minutes less stops) and utilisation (minutes busy cutting, piercing and handling at Plant setup's figures over the minutes up) on the usable days. No screen layout or number of the engine changes.
- **Two new morning checks** (#628 phase 5): at 07:00 a transformer order finished in full on the papers but not all supplied on the MTR is listed with the other morning alerts (`get_not_supplied`; TR only, LV / MB have no MTR); at 10:00 the last working day's expected papers not recorded yet go to whom sees the Log, Hermes included, with received of expected (`get_missing_papers`).
- **A paper kept on a recording made before** (#677; TR, LV, MB): card `propose_recording_paper` adds the photo and / or words to an existing recording without recording its rows again (audited, Change history "Recording's paper").
- **A day's papers with their photos and words** (#673; TR, LV, MB): `propose_record_papers` keeps the words the rows were read from (`source_text`, new column `TrackRecording.text`), and the read `get_day_papers` gives a day's recordings with their photos, words and rows, so Claude or Hermes sends "day X's production" with its papers.
- **A nesting's use per thickness beside the operator's** (#465, TR; LV and MB have no cutting planner): every nesting (a plan's Generate nesting, Free nesting) writes `nest_kpis.csv` beside `nest_blocks.csv`: per material, thickness and sheet size the drawn sheets, the use of the plate, the operator's own average for the same sheet (only a sheet he has nested; the use and the difference are then set over those sheets), the difference, the **weak sheets** (used under 40 %, NR42) and the cutting programs. The plan page's Nesting tab shows it in a Use per thickness card (a nesting made before says so), and the assistant reads it with `get_plan_nest_use`. The nesting bench (`planner/97_App/tools/nest_bench`) nests the operator's whole orders: one job per order, material, thickness and sheet size (`orders.csv`, the report's six orders first), whole or day by day (N units a day), and `report.py <out> orders` sets the operator's sheets, use, weak sheets and programs beside the engine's (`orders_report.csv` / `.md`). The planner API keeps contract 5 (one field added to the nesting's answer); no migration.

## 2026-12-14 morning (`1646127`, dev `9718a61` into master: the plant's settings in the app, one target and one due day, production KPIs, one way to nest, the retired tables dropped)

Master's own releases of 13-12 (#623 navigation, tracker filters and readiness, the inbox retired; #626 planning totals and checks), merged straight into master, are carried over and reconciled with this release: the Orders weekly registry reads the engine's weekly rows, Capacity keeps the plan-week pick over the one due day, the Plan Trackers keep no On hold pick and no recording buttons, the inbox stays retired (the morning alerts still push).

Deploy notes: migrations `20261224090000_plant_settings_from_lists` (new tables, a copy of the Lists rows; expand only, nothing dropped), `20261225090000_weekly_plan_one_store` (three cells added to the imported weekly plan's rows; the plan tables stay, unread) `20261226090000_mtr_run_by` (a column on the MTR run log) `20261227090000_drop_part_record` (drops the retired, empty `PartRecord` table, #478; 0 rows live on 14-12) and `20261228090000_drop_retired_plan_tables` (#628 phase 4: drops `Plan` / `PlanOrder` / `PlanSchedule` (W50 only, held by the weekly TrackRows since 20261225090000), `CapItem.targetPerDay`, and deletes the 170 'lists' TrackRows, copied into the settings tables by 20261224090000) and `20261229090000_drop_workers` (#628 phase 4: drops `Worker` (25 rows) and `WorkerMachine` (0)): take the manual database backup before the merge. A RULE PR for the engine (#631, ADR 0085: two always-empty order fields gone): the live number check (DEPLOY.md) will list every run's `orders` and `result` only (those two fields); to prove the rest identical, compare the two images' output with `fgTransferred` / `fgToTransfer` left out, as the ADR did on the fixture. Planner API contract 5 (#464, ADR 0073): `nest_method` (and a Free nesting's `method`) is no longer taken: none or `repeat_fill` passes, a removed name is refused; a comparison's row gives `nest` = the totals of its one rough nesting; no migration of its own. Redeploy the app and `atc-planner` together (out of step, the Planning screen warns its admins). Backup: a VPS snapshot (Hostinger) at 04:33 UTC before the merge. Live 14-12 at 07:55 Riyadh (`/api/version` = `1646127`), app and `atc-planner` together; for the minute the old image served the migrated database the figures read 0 (no settings), right after the new image took over.

### Changed
- **Screens say what their figures are** (#628 phase 4; TR, LV, MB): Orders drops the columns no plan fills (Week everywhere; Customer, Urgent, OSP Encl., Remarks, Materials on LV / MB); the Plan Trackers drop the On hold status pick (no order is held); Delivered's tip says the MTR (not PF01 typing), LV's % tip says the achievement (not painted ÷ required); the Management report's Supplied to Area 2 says pieces; Change history's Record filter lists only tables that have a change; the Saturday week's summary is kept as a report.
- **The Production workers list is gone; Shift hours moved to Plant setup** (#628 phase 4; TR, LV, MB): the hand-kept workers list, its usual shifts and the machines' crews fed no figure (Capacity counts the attendance papers since phase 2); the admin's Shift hours form (shifts, overtime, days off) now sits on Setup › Plant. The key `workers.manage` is retired.
- **Retired tables dropped** (#628 phase 4; TR, LV, MB): the old weekly plan tables, Capacity's own target a day and the sheet's Lists rows, all unread since phases 1-2. Nothing on a screen changes.
- **Production KPIs on the Management report and in its Excel file** (#628 phase 3, ADR 0089; TR, LV, MB): week and month to the report day, per line: units made, target (management's line target × working days), output vs target, plan attainment, done / planned, Delayed, at risk, man-hours, TR units per 100 man-hours, unplanned machine stops; quality shown as not tracked. One module `lib/tracking/kpis.ts`; the Excel file gets a **KPIs** sheet after Summary.
- **A kept paper opens with the API token** (#651; TR, LV, MB): `GET /api/v1/uploads/papers/<name>` gives the photo a recording kept, behind the same check as the Log, so the project's Claude checks each paper Hermes records against its rows.
- **The Excel report's Total achievement is weighted** (#628 phase 3; TR, LV, MB): the Daily Report's Total row now weighs each line's achievement by its planned quantity, as each line's own figure, instead of done ÷ planned (11 % on the template). Number lock (the Daily Report rows) and Excel lock re-taken.
- **One line target, one due day, one weekly balance** (#628 phase 2, ADR 0088; TR, LV, MB): Capacity's daily mix takes each line's management target (Factory settings › Line targets; its own "Target a day" per item is gone, shown read only), its late is judged on the engine's one due day per order (TR the weekly sheet in force, LV / MB the plan month's end, as Delayed and at risk), and the Plan Tracker's Weekly view counts a balance by the engine's rule (a dateless row whose remark is no balance is not owed). Number lock (new `dueDay` only) and screen lock (Weekly view) re-taken. Capacity no longer counts a pool's man-hours from the Workers list's head count (the attendance only).
- **More entry points on the access matrix** (#634, ADR 0034): Production workers, the Machine plan import, Users & Permissions and Feature flags, the search, the History, Planning's pass-through and its sign-in check, the assistant's shift, closing and planner reads now ask the matrix (new read actions: Trace, Orders, Closing, Shifts, Planning). The account's own things (preferences, photo, inbox), a history restore, the kept files and the assistant's SQL keep their own named gates. Two refusals now name the action (Users & Permissions, Production workers). The search and History count any line's Plan Tracker for the customers.
- **The MTR rows through the API** (#632, ADR 0086): `POST /api/v1/mtr` takes the MTR sheet's rows from an account with the new right `mtr.sync` (Hermes), by the very run n8n's hourly call makes (same checks, answer and log); Log › MTR says which account sent a run. n8n stays until Hermes's runs are seen to match. Owner step: tick `mtr.sync` for Hermes and let it see the Log.
- **No FG Transfer or Remarks input** (#631, ADR 0085): the two sheet tabs nothing writes (FG transfer stopped being a step) left the engine; an order is Completed only when the MTR has supplied it (TR) or it is made in full (LV, MB), as it already was in practice. No figure, screen or report changes (number lock re-taken for the two empty fields gone).
- **The TR weekly plan is stored once** (#630, ADR 0084): the import on Orders writes the engine's weekly rows only; the Orders registry's Weekly view, the planner's weekly feed, Trace and the plan picks read the plan back from them (orders, oven days and first day identical to before, checked on the live W50). The old plan tables are no longer written or read (dropped in a later cleanup). A week imported before the tracking data is loaded is refused instead of half saved.
- **The plant's settings live in app tables, not the frozen Lists tab** (#629, ADR 0083; TR, LV, MB): the departments with their attendance area and expected papers, the paper machine names, the daily target per line and the off days (Plant setup); the components of each line with their pieces per unit, the MTR items and the paper BoM corrections (Planning library). The engine reads them as one typed input; every figure stays as it was (number, screen and Excel locks unchanged). Recording checks parts against the components, the parts maps and the library's cut parts, and MOs / BOMs / FGs against the open orders only, never the list frozen on 09-12. They are changed on Admin › Planning library › **Factory settings** (departments, expected papers, paper machine names, line targets, components, MTR items, paper BoM corrections: form, review, Confirm, Change history; the card `propose_library_change` too) and the days off beside the shift hours (Production workers; the card `propose_shift_hours`); a change counts on the next figures.
- **The Log's fix / void / put back keep to the person's lines** (#635; TR, LV, MB): a row is changed only on a line whose Plan Tracker the person sees (a production row by its MO's plan, else its FG; an attendance row by its shop, the box shop = LV or MB; a fix needs the line before and after). A row of another line is refused by name, on the Log and on the API's `propose_log_change` card. Someone who sees the Log but no Plan Tracker can no longer fix any row.

### Removed
- **The retired PartRecord table** (#478): empty since the papers became the engine's rows (09-12); the Machine plan no longer counts its cuts (the cutting papers decide whether a plan can be taken off, as before).
- **One way to nest** (#464 part 2, ADR 0073, TR; LV and MB have no cutting planner; Beda's card 12-12). The nesting is **Repeat + fill**, the one way: the nesting methods Operator, Full hybrid and Auto are gone from New plan, Generate nesting, Free nesting and the methods compared (one "Rough nesting" column), with the nest mode and the repeat allowance in the nesting settings (they keep the cut path and the sheet limit). Repeat + fill nests as before (W50 nested before and after). The API's planner tools take no nesting method and their comparison ranks the plan methods. A preview made with a removed nesting method is nested with Repeat + fill. Eight scripts no build called are deleted with their data; two guards keep the removed switches unread and every engine script with a caller (the library's generators are run by hand until #466). The runner no longer rewrites a plan folder's copies of the build scripts (the issue date goes by the build's environment). A comparison's rough nesting keeps only its totals (what it shows), and a nested build no longer measures a cut length nothing read.
- **Record papers and Plan orders on the Plan Tracker** (#625, ADR 0082; TR, LV, MB alike): with the AI gone the papers and plan orders come in through the API only (Hermes records the WhatsApp papers, Claude brings the plan files in). The buttons, their review screens, `app/report/intakeActions.ts`, `app/tracker/planUploadActions.ts`, `/api/report/read`, `/api/report/checks` and the code only they used are gone; the recording and plan rules stay in `lib/server/paperIntake.ts` / `lib/server/planFiles.ts`. Shifts' attendance, No production, the Log's fixes and the Orders Registry's weekly import stay.

### Added
- **The floor's records through API cards** (#633, ADR 0087; TR, LV, MB): `propose_no_production`, `propose_delay_note`, `propose_machine_stop` / `propose_stop_end` (read `get_machine_stops`), `propose_closing_rows` (ERP MO, status, note) and `propose_plan_on_machines` (an accepted plan onto the Machine plan), each with the screen's own checks and write (moved to `lib/server`), the person's own keys, Change history. Hermes proposes; the person approves.
- **One plan order by hand through the API** (#625, ADR 0082; TR, LV, MB): card `propose_plan_order` (a new order, its quantity, a cancel = 0, a TR remark, its model corrected, the reason in Change history), the Plan orders form's fields over the same readers.

## 2026-12-13 night (`d16623d`, dev `1619eba` into master: the transformers' figures read as the sheet, LV and MB Plan Tracker parts on top, a light Excel report, WhatsApp papers within minutes)

Deploy notes: no migration, no planner change; the app only. #617 is a rule change (ADR 0081, number lock re-taken in its PR). Live 13-12 at 16:05 Riyadh (the Deploy run's `/api/version` check).

### Changed
- **The transformers' figures read as the sheet "Planning"** (#617, ADR 0081 supersedes ADR 0049 item 3; all three lines, only TR moves): a cancelled order (quantity 0) is no order of the engine (no paper or MTR line stops on it; its BoM no longer keeps the project's MTR lines from its other MO), and a TR order's queue is its plan row again (records with no MO fill in plan order, not oldest weekly sheet first). On the live inputs of 12-12 the December status becomes the sheet's: 614 planned / 54 MOs / 183 done / 431 left / 46 % (was 589 / 53 / 154 / 435 / 44 % before the day's data fixes on cards: 49412 back to 25, 14 papers of 12-12 "Tank pcs" -> Tank). Number, screen and Excel locks re-taken (fixture 08-12: TX done 804 -> 796, the sheet's).
- **LV and MB Plan Tracker: the parts on top, as the transformers'** (#619; LV + MB, TR already so): each part (MB: Box assy, Main doors, Inner top / bottom door, Bottom cover, Hinge cover, Door glass holder, Insulation cover; LV: Case, Skid) is a column group with its Punch, Press (the pressed parts), Bend, Weld (where the plan counts it) and Paint, folding to one Made % kept on the account; the order's row carries every part's figures and the BoM row sums them; the parts' rows under an order are gone. A PSS panel shows its case and skid too (on Trace's LV view and in the API's tracker answer as well). One cell per order is outlined, the part least painted at its first short step, as on TR. Screen lock re-taken (tracker.lv only).
- **The report's Excel file is light** (#616; TR, LV, MB alike): the same tabs, look, pickers and figures, but its formulas are short (workbook names over the hidden store; a link's text and target kept side by side in the store; the Search tab tests each cell of a row, so a text that runs across two cells is no longer found), and the store's texts are shared strings. A file of one day: 41 MB of XML inside, now 19 MB (1.75 MB zipped, now 1.26 MB); each day of the month adds about 1 MB, was 2. Checked in LibreOffice against the old file for every day x shift, month pick and a few searches: 0 differences. Excel lock re-taken.
- **WhatsApp papers recorded within minutes** (#614, ADR 0079; TR, LV, MB alike): Hermes goes over the waiting papers every 5 minutes, day and night, so the supervisor's ack now says «هتتسجل في التطبيق خلال دقايق» (was «خلال ساعة»).

## 2026-12-13 evening (`7bc7e1f`, dev `3d6bf8d` into master: Claude works the whole app through the API (plan files, the report's Excel, accounts and flags), WhatsApp papers wait for Hermes, the chat's tables dropped)

Deploy notes: migrations `20261222090000_waiting_papers` (a new table) and `20261223090000_drop_chat_tables` (destructive, approved on #593: drops the chat's tables, renames `AiSettings` to `AppState`); no manual backup (Beda 13-12: "ماتعملش باك اب مفيش وقت"; the tables hold chat history and usage only, no production data). After the deploy the owner deletes `ANTHROPIC_API_KEY` from Coolify. Live 13-12 at 14:55 Riyadh (the Deploy run's `/api/version` check); the app only.

### Added
- **A plan's Excel file through the API** (#603, ADR 0076; TR, LV, MB): `POST /api/v1/files` takes a plan's .xlsx too (`?name=`), and two cards bring it in with the screens' own checks and writes: `propose_plan_file` (the monthly plan file of TR, LV or MB, reviewed and saved as Plan orders does) and `propose_weekly_plan` (the transformers' weekly delivery plan, the Orders Registry's dry run on the card, the import on Approve). The weekly import's checks moved into `importWeekly` (`lib/server/planImport.ts`), the monthly file's reading into `lib/server/planFiles.ts`, used by both the screens and the cards; `apiPhotos.ts` is now `apiFiles.ts`.
- **The report's Excel file through the API** (#604, ADR 0076; TR, LV, MB alike): `GET /api/v1/reports/daily.xlsx?day=YYYY-MM-DD` (the production report, the sheet's own file) and `GET /api/v1/reports/management.xlsx`, for a token's account that reads the report (`report.read`), the same bytes as the screens' downloads (one module `lib/server/reportFiles.ts` for both). Hermes / Claude fetch Beda's daily file this way.

### Changed
- **WhatsApp papers wait for Hermes** (#592, ADR 0079 supersedes 0064; TR, LV, MB alike). A photo a registered number sends (the factory number or the relay of Beda's own) is kept as a waiting paper and the sender told «استلمت الورقة رقم N، هتتسجل في التطبيق خلال ساعة»; words sent to the factory number are kept the same way (on the relay of Beda's own number they are not kept); no model and no cards on WhatsApp any more. New API calls for Hermes: `GET /api/v1/papers` (100 a page), `GET /api/v1/papers/<id>/image`, `POST /api/v1/papers/<id>` (question / recorded / not a paper, which clears it), and `propose_record_papers` takes `waiting_paper_id` (the photo kept as the recording's paper, the recording linked). Migration `20261222090000_waiting_papers` (new table `WaitingPaper`, expand only). The feature flag `whatsapp` is now "Papers on WhatsApp".
- **Claude manages the accounts, the flags and the shift hours for the owner** (#605, ADR 0080 amends 0061; not per line). Through the API with the owner's token: read the accounts (keys, screens, WhatsApp, tokens in use), the feature flags and the shift hours, and change them on cards — make an account, change its admin / keys / screens / WhatsApp, close or open it, delete it, set its password, switch a flag, set the shift hours (an admin's token too). Each card shows before → after, runs on Approve as the owner, kept in Change history as made through the assistant. The owner's account keeps its standing; no card makes an owner or a token; a password is hashed as the card is made. Users & Permissions, Feature flags and Shift hours save through the same functions as before (no screen change).

### Removed
- **The chat's tables and the Anthropic SDK** (#593, ADR 0077; TR, LV, MB alike). Migration `20261223090000_drop_chat_tables` (destructive, approved on #593) drops `AiConversation`, `AiMessage`, `AiUsage`, `AiFeedback` and `AiAccess`, the chat's links on `AiAction`, `AiFile` and `WhatsAppMessage`, and turns `AiSettings` into `AppState` (the clock's minute, the morning alert's day, `ai_reader`'s password; the row kept as it is). Their past changes stay in Change history. `@anthropic-ai/sdk`, the chat's code and the model evaluations (`npm run ai:eval`) are gone; the Plan Tracker summary's 18 reference cases run in the unit suite. The chat's own files on `AiFile` go with it (the API's photos stay). Deploy: while the new container starts, the old one's clock tick and morning-alert claim fail for those seconds (the table is renamed) and are taken by the next tick; no manual backup (Beda 13-12 10:04: «ماتعملش باك اب مفيش وقت»; the nightly backup stands); after the release the owner deletes `ANTHROPIC_API_KEY` from Coolify (`atc-app`).

## 2026-12-13 late afternoon (`92dad02`, dev `6885cf1` into master: the chat assistant left the app; the plan page's folder button only where it works)

Deploy notes: no migration (the AI tables stay until #593); no manual backup (Beda 13-12). The app and `atc-planner` (its web build only). Live 13-12 at 14:31 Riyadh: the Deploy run's Coolify call timed out from the runner (curl 28, as on 12-12), one re-run of the failed job deployed it and `/api/version` answered `92dad02`.

### Changed
- **The chat assistant left the app** (#590, ADR 0077, ADR 0078 supersedes 0059 and 0066; TR, LV, MB alike). Gone: the AI assistant page (`/ai`), its window and the top bar's tile, Ask AI on right-click menus and charts, the opening splash, AI assistant settings (`/admin/ai`) and the AI column and allowance on Users (now a Channels column: WhatsApp, API). The menu is Tracking, Planning, Setup; `/` opens the first screen the person sees; the phone bar is Tracking, Planning, More. The API (`/api/v1`) is open to any account its token works as, by its screens and rights (no assistant switch, allowance or pause any more); `GET /api/v1/me` no longer answers `assistant`, and `tools` is always its counts. The inbox stays.

### Fixed
- **The plan page's Open folder button shows only where it works** (#596, TR; LV and MB have no cutting planner): it opens the plan's folder in the file manager, which only the planning PC can do; on the server it answered 403. It now shows only when the planner says it can open a folder.

## 2026-12-13 afternoon (`0d0ed8d`, dev `cde3682` into master: the app's API for Claude, papers and plan files recorded without AI, the Excel report opens in Excel with its pickers working, the assistant reads PDF / Excel files)

Deploy notes: migrations `20261221090000_api_tokens` (a new table only) and `20261221093000_no_ai_imports_flag` (removes the flag's row); no manual backup (Beda 13-12: "ماتعملش باك اب مفيش وقت"; Coolify's 02:00 UTC nightly backup stands). The planner image changes only in its web build. The in-app chat's removal (#590) is not in this release. Live 13-12 at 13:34 Riyadh (the Deploy run's `/api/version` check); the planner's tested image promoted, not rebuilt.

### Added
- **The assistant reads a PDF, Excel or CSV and saves a BoM's parts on one card** (#586, ADR 0075; TR: LV and MB have no cut parts in the Planning library). A paperclip beside the chat's camera sends a PDF (drawings, a parts list), a workbook or a CSV with the question, up to 10 MB. The assistant reads it (a PDF's pages and drawings, a workbook's sheets) with that question only, and the chat keeps it as a file. A BoM's whole cut-parts list is now one approval card (`propose_library_parts`, add or replace), checked as Admin › Planning library checks a row, numbered and saved in one go, every row in the Change history. With the seeded parts map that makes two cards for a BoM, not one per part. A standard part the drawings name but don't draw is copied from another BoM in the library that has it, or named as missing. WhatsApp still takes photos only.
- **The app's API** (#585, ADR 0076): the owner makes an account an API token on Users (its plug button; shown once, revocable, last use listed); a program carrying it (a Claude session, through its cloud environment's network secret) runs the assistant's tools as that account at `/api/v1` (`me`, `tools`, `tools/<name>`, `cards/<id>`, `files` for a paper's photo). Migration `20261221090000_api_tokens` (a new table only). How: `docs/features/api.md`.

### Changed
- **No AI reads files in the app** (#591, ADR 0077, TR, LV, MB; part of removing the in-app AI, #589). Read papers is now **Record papers**: the day's photos, PDFs or Excel files are kept and shown beside the review, the rows are typed off them (a row added while a paper is open belongs to it), Confirm as before. The weekly plan file on Orders is imported by its sheet, plan number and first oven day picked by hand; a monthly plan file (TX, LV, MB) goes in by its layout only. The flag "AI reads files" is removed (migration `20261221093000_no_ai_imports_flag`). Claude records papers through the API instead.

### Fixed
- **The report's Excel file opens in Excel with its pickers working** (#584, TR, LV, MB). Excel said the file had a problem, repaired it and removed the formulas of the Daily Report, Machine Logs, Delayed MOs, MTR, MO Items, Pieces and Sources tabs, so picking another day, shift or month changed nothing there (LibreOffice opened it fine). Each of those tabs' formula was written as one shared formula over the block; Excel refuses that for a formula that reads other tabs. It is now written in every cell, as the Dashboard's already was and as the sheet's own file does. Checked in Excel on the live 12-12 file: no repair, the Daily Report's day and the Dashboard's month recompute. No figure moved (the number lock is untouched; the Excel lock changed only in those seven tabs' sheet XML).

## 2026-12-13 midday (`e6f094e`, dev `f8e71e1` into master: the Excel report's Sources tab is the sheet's again)

Deploy notes: no migration, no planner change; the app only. Live 13-12 at 08:39 Riyadh (the Deploy run's `/api/version` check). Master also took #552 (merged into master 08:10, not on dev): this release merged it in, and this docs PR brings it to dev.

### Changed
- **The report's Sources tab is the sheet's again** (#578, TR, LV, MB; Beda 13-12: the Excel report exactly like the sheet's, the layout only): the Sources tab goes back to the sheet's own layout (the per-record table in every block, the TO MAKE WHOLE UNITS and HOW THE UNITS WERE MADE tables with the sheet's columns and its **Loose** column, the sheet's column widths); #499's easier tables are undone. Checked on the repo's 09-12 inputs: every tab of the app's file has the sheet's tabs, columns and look; the figures differ from the sheet's only by ADR 0049 (a forgotten carry-over makes an MO Delayed) and ADR 0050 (pieces with and without the MO make one unit), kept on Beda's card. No figure moved: the number lock changed only in the Daily Report's links to Sources rows; the Excel lock is #499's before-state.

## 2026-12-13 · Production reporting and navigation

### Changed
- **Production reporting and navigation.** The Dashboard groups each line’s plan figures and links daily piece counts to their contributing Log rows. Log summaries follow the filters. Machine output counts each numbered part and filters individual records before grouping. Paper review shows the calculated pieces and warns about overlapping entries. The sign-in screen, navigation, tracker and assistant use revised desktop and phone layouts.

## 2026-12-13 morning (`cb67148`, dev `1606cc4` into master: a meter box's door glass holders are bent)

Deploy notes: migration `20261220090000_mb_glass_bending` changes data only (clears the '-' in the MB orders' Glass Bending cells, adds 6 count rows), every row in the Change history; no manual backup (Beda 13-12: release at once; Coolify's 02:00 UTC nightly backup stands).

### Changed
- **A meter box's door glass holders are bent** (#574, ADR 0074, MB; LV and TR have no glass part): Glass now passes Cutting, Bending and Painting (never Welding), reversing 07-12's "cut and painted only". A Glass Bending paper is recorded like any other stage (2 pieces a box), the Plan Tracker shows the glass holders' Bend, and the Dashboard, Trace, the Log, Closing, the Management report and the assistant count it. The migration `20261220090000_mb_glass_bending` clears the '-' the old rule left in every MB order's Glass Bending cell (Change history) and adds Glass Bending to the count of 09-12: 16637 = 480 pieces counted (240 boxes), the other counted MOs 0. Glass painted before counts as bent (a later stage lifts an earlier one).

## 2026-12-13 early (`8888e05`, dev `09af4ae` into master: the BoM map on Trace, a paper's photo in the assistant's chat, the plan method Fit the nesting with orders first, typed oven days, the heavy BoM split between the lasers and Re-plan from recorded production, pieces cut already off the next plan, one way to plan (part 1), the week's plans compared, the plate the plan needs, the lasers' real hours, the week's summary, capacity on the day's attendance, the machine that stops most)

### Changed
- **The expected sheets of a Fit plan's days follow the lasers the nesting uses** (#559, TR; LV and MB have no cutting planner; a plan of the method Fit the nesting only, every other method shows the figures it showed). The rough nesting behind the plan's rough nesting preview, the plan card "Days for the operator's nesting", the warning before Accept and the method's row among the methods compared nested every BoM whole, on the laser of one share over the whole demand. It now nests each day's rows on the lasers the build puts them on that day: the day's own share, with the plan's lasers down and a heavy BoM split by units as two blocks. On W50 (90 sheets a day) the expected sheets a day go from 96, 65, 70, 78, 73, 80 to 97, 66, 73, 77, 73, 81 (the real nesting drew 96, 71, 71, 74, 70, 81) and each laser's expected sheets follow the nesting's (16-Dec: 38 and 35 expected against 38 and 32 drawn; before: 3 and 70). No day's warning changed. It still nests whole units: pieces cut already stay in its figures (they come off the plan's own rows), and the methods compared, made before any build, do not know them.
- **Pieces recorded per part come off the next plan** (#463, ADR 0071, TR; LV and MB have no cutting planner). Until now Planning read only an order's complete units from the cutting papers, so a unit short of one part was planned again whole and its parts already cut were planned, nested and drawn twice. Now the app also sends each part's pieces cut beyond the complete units, the planner keeps them with its open demand (read fresh at every build and on the Backlog card, which shows them per open row), and a build takes them off every line it cuts, whether the backlog or the weekly workbook lists it: fewer pieces and sheets on the laser rows, fewer pieces on the Hegstar / saw lines, first day first. The plan names what it left out: a **Cut already** card on the plan page, a note on the day's rows, the plan's flags, and the release check counts them in its piece balances. Nothing is guessed: pieces of an order the plan does not cut, pieces beyond what it asks, and a profile part cut in more than one size are named in the flags and left alone. On the Machine plan a line still asks the unit's whole pieces and shows those cut already as carried, so the complete units read as before; a row cut already in full stays a line there, done from the start, and its line still counts in the day's units. An order's pieces come off its own SO's lines first, then its other lines; pieces the papers no longer name are dropped at the next read. A plan with no pieces cut already is unchanged. The assistant's backlog read gives the pieces too. Checked on W50 with pieces typed for the test, not against the factory's papers (a cloud session cannot read production).
- **The machine that stops most, week on week** (#532; machines are shared by the lines, a stop is on the machine): the week's summary (the assistant's `get_week_summary` and the Saturday inbox report) sets each machine's unplanned stops of the week against its own 4 weeks before: the machine that stopped most with its usual week, and a note for each machine whose stops grow week on week (rose two weeks running, the last by 1 hour at least; never said on a week still running). One rule `machineStopTrend` in `lib/domain/downtime.ts`; the weeks' stops come from one read (`stopHoursByWindow`).
- **Capacity against the day's attendance** (#531; both shops: TR and the box shop LV + MB): ask the assistant whether a day's crews can carry the plan (`get_capacity_day` with a day). Each department's man-hours become that day's attendance (people present × the shift + overtime, as Shifts counts them) instead of its usual figure, the same day's mix loads them, and the bottleneck shows where the day's crews squeeze the plan; a department with no attendance row that day keeps its usual figure and is named. One count of a day's man-hours (`dayManHours`, beside the measured average in `lib/tracking/capacityFeed.ts`); the Capacity screen's labour basis gains "man-hours of the day's attendance".
- **The week's summary** (#530; TR, LV, MB): ask the assistant how the week went (`get_week_summary`, this week to today or the week of any day), and every Saturday at 07:00 the summary of the week before lands in the inbox (with a push) of whom sees the Dashboard, for the lines whose Plan Tracker they see. Per line: the units made in the week (the engine's whole units on the week's last recorded day minus the day before the week), the plan to date with its achievement, TR's weekly sheet (pieces promised and done), the Delayed MOs with their typed reasons ranked, and the week's unplanned machine stops by cause and the machines that lost most (to whom sees Shifts). The plan, Delayed MOs and stops are the Management report's run, the weekly view and the stops' Pareto; the week's units are two of the engine's to-date runs apart (a void, a cancel or a count in the week shows as a fall, said in words).
- **Which BoMs have wrong or missing parts** (#529; TR, LV, MB): ask the assistant (`check_bom_parts`) and it goes over every BoM active on the line (Trace's list) and names what will trip a paper or a plan: a BoM whose papers find no parts map, a TR BoM with no cut parts in the Planning library, a laser cut part with no thickness or one no active laser in Plant setup cuts, a map line the Parts maps would refuse (a part # twice, a component not on the line's list, bad pieces), a TR line linked to no cut part or to an unknown one, pieces a unit that differ from its cut parts', a cut part on no line. Each comes with its fix and the card that makes it. LV and MB have no cut parts in the Planning library: their map lines are checked. On the Parts maps screen and the BoM map a line's "Library: n per unit" now counts only its own component's drawings when a name is cut in two components (a Top Cover lug no longer adds the Cable Box's), and the other component's part shows as on no line until a line takes it: on the seed data 70 of the 72 pieces warnings were this and go away, 2 real differences stay.
- **How long the lasers really take** (#526, ADR 0068, TR; LV and MB have no laser parameters yet): ask the assistant whether the Bodor hours are right (`get_laser_times`). It times each laser's cutting papers by the planner's own rule (cut and pierces at the laser parameters, the pieces' sheets at the learned nest use), sets them day by day against the hours the laser worked (its shifts, with overtime when the lasers' attendance paper has it, less its stops) and works out the **handling minutes per sheet** each laser takes beside its speed setting. After 10 clean days a laser it proposes the figure on a card (Beda 12-12); approved, it goes into Plant setup's new **Handling (min / sheet)** (also typed there by hand) and every plan built after adds sheets x handling to that laser's hours. Hours stay information only.
- **The plate the plan needs** (#528, TR; LV and MB have no cutting plan yet): ask the assistant how much plate the coming days need (`get_material_need`). From the accepted plan's own day issue tables in the planner, it sums the sheets to issue by material, thickness and sheet size (whole nested sheets where a day is nested), with the parts' net area in sheets, the weight (7.85 kg/m²/mm carbon, 7.93 stainless) and the days that use each. The app keeps no plate stock, so the store's count is compared by hand.
- **The week's cutting plan against the weekly sheet** (#527, TR; LV and MB have no cutting plan yet): ask the assistant whether the plan on the machines matches the planning department's weekly sheet (`compare_week_plans`). Per MO and component it gives the sheet's units for the week (oven days + balance), the backlog the app adds (ADR 0049), the plan's units and its last cutting day, and why they differ where the app knows: the BoM has no cut parts in the Planning library, units already cut, backlog the app adds, a component cut on or after its first oven day, no Parts Map. The planner's weekly feed is now built in one place (`lib/server/weekPlans.ts`) that the feed route and the tool both use.
- **Send the assistant a photo of a paper** (#520, ADR 0061, TR, LV, MB): the chat has a camera button; send a shift paper's photo (with words or without) and the assistant reads it with Read papers' own rules and puts every line on one card. Approved, the rows are recorded and the photo is kept as the recording's paper, opened from the Log like any read paper; the same paper sent twice is flagged. A photo sent on WhatsApp works the same way.

### Fixed
- **A plan's nesting comes onto the machines after the plan** (#566, TR; Machine plan holds transformers only): since #429 a nesting of an accepted plan answers under the plan's id, and bringing it in after the plan itself failed on that id's unique index. The index is now plain (migration `20261219090000_cutplan_planner_id_not_unique`); the nesting replaces the plan as any newer plan does, and both still count for the plan. Checked on a real PostgreSQL (`tests/cutPlanNestingDb.test.ts`).
- **New plan on a phone, the methods compared** (#464, TR; the planner's screen): the comparison table no longer stretches the page past the screen (the cards beside it were cut on the right and could not be reached); it scrolls inside its card. The chosen cell's scrap and programs are readable on its green button (they were grey on green).

### Added
- **Re-plan from recorded production** (#518, ADR 0072, TR; LV and MB have no cutting planner; an accepted plan of the method Fit the nesting only, every other plan and method behave as before; Beda 12-12: freeze the first day). An accepted Fit plan's page has **Re-plan**: the plan keeps the day being cut (or its next day when today is not one of its days) and every day before it exactly as accepted, and a new plan is built from the next working day for the units it has not cut and does not keep, with the plan's own method, settings and weekly sheet, the actual cuts read again first. A unit not cut on an earlier day is planned again, a unit cut ahead is left out, and the pieces the papers recorded stay with the day the plan keeps or come off the new plan, never both. The re-plan's page shows **what moved** against the accepted plan's later days before Accept (units a day, each order line that changed, how many end sooner or later); Accept settles both plans in one step and the old plan's page links the new one. A re-plan can be planned again the same way. Production Control brings a re-plan onto the machines from its first day, not before (Machine plan refuses it earlier and says the day). The assistant reads it (`get_plan_replan`), offers it on a card (`propose_replan_plan`) and names what a re-plan takes over on its accept card. W50 with cuts typed for the test (not the factory's papers): 979 of 1,198 units planned again on exactly the open lines, RELEASE OK 13 of 13, 59 lines moved (21 end sooner, 22 later). Limits: a re-plan is a fresh plan of the rest, so lines move even when production went by the plan; what the day the plan keeps does not finish waits for the next re-plan or plan; new papers between the build and Accept refuse the Accept (build it again).
- **BoM map on Trace (#536, ADR 0065):** Trace opens on every BoM active now on the line (TR · LV · MB: an open MO on the plans or on the weekly sheet in force), Delayed and missing parts first; a BoM's or an MO's Trace opens on its **Map**: the BoM and its MOs -> components with their stages and what each waits on -> each Parts # at every stage (next unit short, Missing) -> the library's cut parts, coloured by state. A part opens a drawer with its stages, papers and parts map line, and the parts map is fixed from there (edit, void, add a part; reviewed, in Change history). The assistant reads the same map (`get_active_boms`, `get_bom_map`).
- **A heavy BoM split between the two lasers by units** (#550, ADR 0070, TR; in a plan of the method Fit the nesting only, every other method plans exactly as before; Beda's card 12-12). When one BoM's plate of one thickness leaves a laser with more than 60 % of the day, its last units go to the other laser that cuts that thickness, a whole unit at a time (a unit's pieces of that thickness stay on one laser); each laser's page shows its own units and pieces, and the plan's flags name each split. W50 (90 sheets a day): 16-Dec 50 and 40 sheets (42.6 h and 43.5 h) instead of 79 and 11 (62.4 h and 13.8 h); 17-Dec 50 and 40 sheets (36.2 h and 34.9 h) instead of 83 and 7 (52.2 h and 10.3 h). Nested, the week draws 463 sheets against 464 and 337 programs against 329. Days, sets and pieces are unchanged and the release check passes 13 of 13 with and without nesting (its item 4 reads the rows of a split part together); the hours stay information. The method's line on New plan and the assistant's guide say it.
- **Orders first and oven days typed for one plan** (#517, ADR 0069, TR; with the plan method Fit the nesting only, every other method plans exactly as before). On New plan, with **Fit the nesting** picked, a new card lists the demand's order lines (model + SO + MO, the backlog's too): pick the **orders first** (cut before everything else, the backlog too, in the order picked) and type an **oven day for this plan** on a line (its cutting is due that day less the lead days, in place of the weekly sheet's days). The weekly sheet and the Plan Tracker do not change. The plan says what they cost: each picked line with its units and cutting days, the units late with them and without them, and the lines that got later (on the plan's card, in the build log, the release check and the workbook's Build info). A typed oven day is a promise the plan tries (late units on its line = it cannot be kept); a picked line the plan has nothing left to cut for is left out and named. The assistant takes them in `preview_plan` and `propose_build_plan` by the order's MO, only the orders and days the person names, and the build card lists them.
- **A plan method made for the operator's nesting: Fit the nesting** (#516, ADR 0067, TR; Beda 12-12, an extra method: Batch by model and every other method plan exactly as before). On New plan pick **Fit the nesting** and type the **sheets a day** (90 unless changed) and the minutes to change a program (15). It is Batch by model's plan, then each day is held to the sheets a day and a day still under them cuts whole later BoMs ahead, so a day may pass the 30 units of an assembly on purpose (per day two figures: the units cut ahead of Batch by model's day, and the units over the day limit, which the release check, the capacity view and the workbook count as part of that day). On every day the sets whose latest day has come go first, so the sheets a day moves the ones with days to spare. Nothing is later than Batch by model had it except what the sheets a day moved, and those sets are listed. The plan page and the preview show a card **Days for the operator's nesting**: per day the sheets, the units cut ahead and, from the rough nesting, the expected sheets, their use, the programs and the change time; a day that would nest badly (use under 60 %, or more than a tenth over the sheets a day) is named there and again before Accept. Compare methods plans it beside the four; the assistant can preview, compare and build it (its sheets a day is on the build card, and the accept card names the days that would nest badly). W50 at 90 sheets a day: 14 plan days become 11, complete sets inside the week 182 to 229, the heaviest day from 123 net sheets to 90; steel per unit the same. The batch sizes per model play no part in this method. LV and MB have no cutting planner.

### Removed
- **One way to plan** (#464 part 1, ADR 0073, TR; LV and MB have no cutting planner; Beda's card 12-12). New plan offers **Batch by model**, **Fit the nesting** and **Manual** only: the plan methods As file, Complete sets and Least scrap are gone, with the fixed split per day (N sets or about N sheets a day) and the objective weights behind them. Batch by model's plan is the plan it was, unit for unit (36 fixed cases and W50 before and after). The methods compared are Batch by model beside Fit the nesting; the Manual editor opens on Batch by model's plan and sets your layout against it (one column, where it showed four). The assistant plans, previews, compares and builds with those methods only and says so when asked for a removed one. A plan made in a removed way still opens, is accepted and cut; it is not built again (Generate nesting, new batch sizes): build it again from New plan. Also: the plan's list of models per day (`sets_plan`, the workbook's sets table) is written in the order the models are placed, the same in every process (it followed the build's hash seed; the rows are the same rows). The nesting side (Repeat + fill only) follows in part 2.

### Deploy notes
- **Two app migrations** (`20261218120000_machine_handling` adds `Machine.handlingMinPerSheet`, expand only; `20261219090000_cutplan_planner_id_not_unique` turns the unique index on `CutPlan.plannerPlanId` into a plain one) and **two planner migrations** (`0009_paper_pieces`, `0010_plan_replans`, new tables, no data moved). Planner API contract 4: redeploy the app and `atc-planner` together (the build does both).
- **Planner API contract 4 (#464, ADR 0073):** the planner's `/api/run/start` and `/api/sim/start` no longer take `mode`, `per_day` or `weights`, and a plan method other than `by_model`, `fit_nesting` or `manual` is refused. No migration on either side. Redeploy the app and `atc-planner` together (out of step, the Planning screen warns its admins; an older planner still builds what the new app sends).
- **Planner migration + API contract 3 (#518, ADR 0072):** the planner's `0010_plan_replans` adds the table `plan_replans` (new table, no data moved): the planner's SQLite backup comes before the merge. No app migration. The app now asks the planner's `/api/plan/replan` and reads `replan` in its Actual cuts answer, so the contract number is 3 on both sides: redeploy the app and `atc-planner` together (out of step, the Planning screen warns its admins and the re-plan tools answer with the planner's error; nothing else changes).
- **Planner migration (#463, ADR 0071):** the planner's `0009_paper_pieces` adds the table `open_demand_paper_pieces` (new table, no data moved): the planner's SQLite backup comes before the merge. No app migration. The app and `atc-planner` can go in either order (an older planner ignores `pieces`, an older app sends none); redeploy both.
- **App migration + planner change (#526, ADR 0068):** migration `20261218120000_machine_handling` adds `Machine.handlingMinPerSheet` (no data, expand only). The planner gains `POST /api/cut_time/pieces` and reads `handling` in its machine record: redeploy `atc-planner` with the app (an older planner answers the new tool with an error and plans as before).

## 2026-12-12 evening (`4b4fcde`, dev `216342a` into master: the assistant changes data on cards, plans the week with you and answers on WhatsApp, the 07:00 alert (orders at risk, work that stopped), the management report, the MB + LV count of 09-12, laser cut parameters and thickness ranges, the plan built from the library's cut parts)

### Deploy notes
- **Four app migrations** (`20261217090000_count_mb_lv_09_12`, `20261217100000_laser_cut_params`, `20261217113000_alerts_day`, `20261218090000_whatsapp_channel`; expand only): the manual database backup comes before the merge. No planner migration (no SQLite backup). The planner image is the one the release PR built and tested (ADR 0051). Engine B18 -> B20: rule changes on purpose (#474, #495, #522).
- **Migration + owner setup (#535, ADR 0064):** `20261218090000_whatsapp_channel` adds `User.whatsapp`, `AiConversation.channel` and the table `WhatsAppMessage` (expand only; the usual backup before the merge). The channel stays off until it is set up and the `whatsapp` flag is opened (Setup › Feature flags): now through Hermes on Beda's own number (`WHATSAPP_INBOUND_KEY` on `atc-app` and in Hermes's `.env`, the bridge patched on the server), later the factory number on Meta (the four `WHATSAPP_*` settings); both in `docs/features/whatsapp.md`.
- **Rule change + migration (#522, ADR 0062):** engine version `B20`: every open order gets a projected finish and an "at risk" mark (due within 3 working days, projected after it), and a delayed MO's Expected delivery no longer counts plan-Finished orders ahead of it. Migration `20261217113000_alerts_day` adds `AiSettings.alertsDayISO` (no data). From the deploy on, the app's clock sends a morning alert at 07:00 Riyadh (not on a day off) to whom sees a line's Plan Tracker and the Dashboard, only when an order is at risk.
- **Rule change + data (#495, ADR 0055):** migration `20261217090000_count_mb_lv_09_12` adds Beda's count of 09-12 (406 MB + LV lines, tab `count`, each in Change history): take the database backup before the merge. Engine version 2026-12-12 B19 (number lock re-taken: only the version stamp moved on the fixture). After the deploy the MB and LV Plan Trackers show Beda's figures for 09-12 and papers from 10-12 on add on top; PSS 20100 / 20101 lines wait until those orders are in the LV plan.
- **Migration + plans change on purpose (#493, ADR 0057):** `20261217100000_laser_cut_params` adds the table `LibLaserCutParam` (9 rows, Beda's file of 12-12) and the column `Machine.cutSpeedPct`, and sets 35 on the two Bodors (assets B4-09, B4-10) where it is blank: expand only, nothing dropped; the usual manual backup comes before the merge. A plan built after this deploy has another Bodor on some rows and other Bodor hours (W50: 319 of 1,033 rows; 344.8 h where the old table read 205.9 h); its days, pieces and sheets do not change. The hours rest on one timed sheet: information, not a limit.
- **Rule change (#474, ADR 0050):** a Parts # paper with no MO now completes the units an MO's own papers started; the Details tab lists the whole map of an open stage recorded by Parts # (engine version 2026-12-12 B18; number and Excel locks re-taken; no figure moved on the fixture).
- **Owner action (#492, ADR 0054):** in Admin › Plant setup type "Thickest (mm)" = 5 on the 3 kW Bodor and leave it blank (or 20 and above) on the Bodor that cuts everything: the week's parts go up to 20 mm, and a thickness no active Bodor's range holds now blocks the plan's release. Check both ranges before the first plan after this deploy; a plan or preview built before the range was typed keeps its machines (Generate nesting too), so build a new plan. No migration.
- **Plans change on purpose (#462, ADR 0053):** a plan built after this deploy has the library's full cut-part list (one unit of every model: 4,565 laser pieces instead of 4,385), so its sheets, hours and nests differ from the same plan built before, and release check item 12 passes on the parts list. Plans already built keep their files: build a new plan to get the missing parts.

### Changed
- **What stopped, every morning** (#523, ADR 0063, TR, LV, MB): an order started and not finished with no paper placed on it on its line's last 2 recorded days is listed with the stage it waits at (TR: component and stage; LV / MB: Punching, Bending or Painting) or its hold; the assistant answers it (`get_stuck_work`) and the 07:00 morning alert sends it beside the orders at risk.
- **Warning before an order is late** (#522, ADR 0062, TR, LV, MB): an open order due within 3 working days that the line's pace finishes after its due day is "at risk"; the assistant lists them (`get_delivery_risk`, each MO a link to the Plan Tracker) and the morning alert sends them to the inbox with a push.
- **The assistant does what you ask, with your own rights** (#520, ADR 0061, TR, LV, MB; Beda 12-12: full rights, said once): type production or attendance in the chat ("BOD1 cut 40 of part 12 on MO 49333", "Painting present 12") and it records them as Read papers does; ask it to fix, void or put back a recorded row, start a BoM's parts map from the library, add / edit / void a map line, or add / change / delete a Planning library row. Every change is a card showing exactly what changes (rows before → after, the MOs that move); one tap saves it through the screen's own write, as you, kept in Change history as made through the assistant. It never touches accounts, rights or settings. Read papers' Confirm now shares one recording path with the card (`lib/server/paperIntake.ts`).
- **The assistant knows a laser down** (#496, ADR 0056, TR): asked "what if Bodor 1 is down Tuesday", the assistant runs the What-if's new Laser down (not a day's capacity of 0) and says which thicknesses wait and which sets moved, with each laser's sheets and hours per day before and after (hours provisional, never a limit); it can also tick the rough nesting of both.
- **The menu follows the two priorities, the assistant first** (#513, ADR 0059, all lines): sections Assistant, Tracking (Dashboard, Plan Tracker, Trace, Log, Shifts, Closing), Planning (Orders, Plans, Machine plan, Capacity), Setup (was Administration); the home address opens the assistant for whom it is open, else the first screen as before; the phone bar is Assistant · Tracking · Planning · More. No screen, address or right changed.
- **Plan the week with the assistant** (#504, ADR 0058, TR; Beda 12-12 on a card): ask the assistant to plan the week with you; it opens the week's Manual plan (the same Day layout New plan → Manual shows), proposes priorities from the open order lines, and turns what you ask ("order X first", "nothing on Tuesday", "start from the complete_sets method") into edits the engine checks at once (errors, late units, complete units, sheets estimate against the best method). The layout is saved after every edit, so you can go on in the editor. Cards you approve build the plan from your layout (no nesting), rebuild a plan with your batch sizes, and nest chosen days of a built plan. Nothing changes the week sheet, Orders, the library or a machine. LV and MB: no cutting planner, their priorities come from the Plan Tracker.
- **The What-if knows the lasers** (#496, ADR 0056, TR; Beda 12-12): a new What-if change, **Laser down** (Bodor 1 or 2, from a day to a day). The engine moves the laser's work by itself: what the other laser cuts goes to it, and a set with a plate no laser left can cut (above 5 mm when the 6 kW is down and the 3 kW is limited) waits for a day one can, as a material shortage does; before, the planner had to type fewer units per day by hand. The result shows each laser's sheets and hours per day, base vs. what-if (hours from the laser parameters, marked provisional, never a limit), and the plates no laser can cut; a tick **Nest the result** adds a rough Repeat + fill nesting of both (sheets per day and laser). "Use in the plan" builds with it: the build's day share leaves the laser out on those days. The What-if now also gets Plant setup's machines (thickness ranges, off machines, speed settings) as a build does. W50 with Bodor 1 down Sunday-Monday: 8 to 20 mm close on both days and the plan grows from 14 to 16 days. LV and MB have no cutting planner.
- **A rectangular part's pieces are laid in rows of one turn** (#501, TR; Beda 12-12 on a W50 sheet where #339 / #340 / #341 lay both long and across): once a sheet is final, a part cut as a rectangle whose pieces lie both ways is laid out again (alone or with the rectangular parts touching it) in one turn, next to its own pieces, around the pieces that stay (true shapes, angled pairs, operator program pieces, pieces in a hole); kept only if every piece fits inside the edge with no overlap, the common line grows and the part is not split further. Free nesting does the same. Sheets, pieces and use stay the same. W50 replay: 5 of 107 sheets changed (16 mm: common line 26.3 -> 27.4 m), 0 overlaps.
- **The report's Sources tab is easy to read** (#499, TR, LV, MB; Beda 12-12): the TO MAKE WHOLE UNITS table shows each MO once (MO, kVA, FG · BoM), then per key part the pieces per unit, the part number with its short name, the **Reserved loose part** column (was Loose) and in red the pieces short for the next unit and for all units; zeros are left empty and the headers fit their columns. HOW THE UNITS WERE MADE has the same column order (Reserved before / used / after). The per-record cutting table is dropped where these tables explain the block (rows of whole components and rows not counted stay). No figure moved: the number lock changed only in the Daily Report's links to Sources rows; the Excel lock re-taken.
- **A count on the floor replaces what came before it** (#495, ADR 0055, MB + LV; TR not counted yet; Beda 12-12): Beda's December counts per MO, stage and part (MB hinge covers counted as pieces, 3 a box, glass 2 a box) are the figures at the end of 09-12; from 10-12 each counted cell = the count + the papers after it. Papers up to 09-12 stay in the Log marked "in the count of 09-Dec" and are not added again; Trace's opening line says "Count of 09-Dec". A paper with no MO up to 09-12 is in the count when an MO of its FG is counted at that stage and part. Transformers are not counted yet.
- **Laser time from the machines' real parameters** (#493, ADR 0057, TR; Beda 12-12: the written cut times are wrong, both Bodors run at 35 % of the parameter speed): the plan build timed a laser row by minutes per sheet of its thickness, one table for both Bodors. It now reads each laser's own cut speed and time per pierce from a new Planning library table, **Laser cut parameters** (Admin › Planning library; per laser, material class Carbon / Stainless and thickness; seeded with the rows read off the 3000W and the 6000W), and each machine's **Cutting speed (%)** from Admin › Plant setup (blank = 100; 35 on the two Bodors): minutes = cut length / (cut speed x setting) + pierces x pierce time, the cut length and pierces from the part's outline. Stainless reads its own rows, every other material the Carbon rows; a thickness with no row is read from its neighbours and named in the plan's Capacity notes. The day's nests go to the Bodor that would finish them first by its own minutes. Checked on the plant's timed sheet (5 mm, 21.0 m, 54 pierces, 38 min real): 25.9 min of cut and pierces at 35 %. No day, quantity or sheet changes; hours stay information.
- **Release CI once per tree** (#483, ADR 0051): the merge into `master` no longer re-runs the app's tests when the release PR passed the same tree (the deploy now waits for that green signal, or runs the tests), and the planner image the release PR built and tested is promoted to `:latest` instead of built again (~15 min saved when `planner/` changed). Nothing changes in the app.
- **The planner plans the backlog the app adds** (#476, ADR 0052, TR): what earlier weekly sheets dated, is not made and the week's sheet forgot to carry (the green +qty on the Weekly view, ADR 0049) now reaches the planner in the weekly plan feed as balances in the MO's remark, one per week owed (an MO the sheet left out gets its own row), counting what is already cut, so it is cut first, oldest week first; before, only the imported workbook reached it.
- **Pieces with and without the MO make one unit** (#474, ADR 0050, TR, LV, MB; Beda 12-12 card): when some key parts of a component were recorded on papers that name the MO and the rest on papers that name only the BoM / FG, the no-MO pieces first complete the MO's units (oldest MO first, each up to its quantity less its opening and whole-component papers, whichever paper came first), so the unit counts; before, the two never met and the unit never counted. The Parts window and Trace's Parts tab list every part of an open stage recorded by Parts #, the parts not started too.
- **A thickness goes only on a laser that cuts it** (#492, ADR 0054, TR; Beda 12-12: the 3 kW Bodor cuts up to 5 mm): the cutting plan shared a day's nests between the two Bodors by load alone and knew only which machines are active, so plates above 5 mm landed on both (W50: 9.9 sheets on Bodor 1 and 23.8 on Bodor 2; with the limit typed all 33.7 are on the Bodor that cuts everything and nothing else in the plan moves). The planner now passes each machine's thickness range from Plant setup with its active flag; a model's thickness nest goes only on a Bodor whose range holds it, a thickness no active Bodor cuts stays planned and is flagged, and release check item 3 fails on a row on a machine that does not cut its thickness. The thin work is still shared between the Bodors as before; no hours limit is added (the written cut times are not reliable). No range typed = plans as before. LV and MB have no cutting planner.
- **The cutting plan is built from the Planning library's cut parts** (#462, ADR 0053, TR; planner audit #461): the build read a parts list frozen on 04-12 that no library edit reached, so 151 laser parts of 43 models were never planned, 20 had another quantity and 5 dropped parts were still cut; every plan failed release check item 12 (W50: 120 rows). `plan.py` now reads `tx_cut_parts.csv`, the file the app's Planning library writes before every run, through one reader (`parts_source.load()`), and so does the scheduler's missing-quantity check. A part added, corrected or taken out of the cut set on Admin › Planning library is in the next plan and in Free nesting's part list. A cut part's plan group is one of TN, TC, CF, CB (any other text is refused on the Cut parts table, and a row the build could only drop without a word, such as a laser part whose cut-set text is neither Yes nor No, stops the build with the part named). W50 built again: 716 laser pieces its units need were missing from the plan (9,780 -> 10,496 pieces, 437 net sheets instead of 432) and its release check goes from BLOCKED to OK. LV and MB: no cutting planner.
- Pull-ahead (TR): a part pulled twice into one block is one row, and a day that gave pieces to an earlier day takes no extra repeat sheet (D072) any more, so the release check's "duplicate row" and "pull raised sheets to issue" no longer fire on a full week (#479).

### Fixed
- **An MO dated on several days was counted twice in the planner's rough figures** (#510, TR): when the weekly sheet dates one MO on more than one day, the rough nesting preview on the plan (expected sheets, utilisation, programs), the batch size study and the scheduler's sheets per unit read that MO's pieces once per date. W50 showed 466 expected sheets and 282 programs for 13,220 pieces; it now shows 374 and 225 for the plan's own 10,496 pieces (the real nest drew 376 sheets), and the day estimates read 467 sheets to issue instead of 535. The plan's days, pieces and nesting were never affected. The rates pass now writes one line per order line.

### Added
- **Management report** (#511, ADR 0060, TR, LV, MB; Beda 12-12): Dashboard › Management report shows the report day as management asks for it, one row per MO of each line (open or worked on the day, delayed first): SO, SOI, MO, product, FG, planned, made on the day shift and night shift, done to date, supplied to Area 2 on the day and to date (TR; LV and MB have no supply stage), remaining, achievement and shortage, due, expected completion, delay reason and recovery plan, with each line's headline on top. A delayed MO's row takes a delay note (reason from a fixed list, one recovery line, an expected date or the computed one), kept in Change history; right `report.delays`, the owner's until ticked. The Excel button downloads the same rows (Summary + a sheet per line) to send. Every figure is the engine's; no number moved.
- **The assistant on WhatsApp** (#535, ADR 0064, TR, LV, MB): a supervisor whose WhatsApp number is on their account (Setup › Users) sends the shift paper (photo or typed) or a question to the factory's WhatsApp number; the assistant answers as them, with their rights, and each change comes as a card with Confirm / Reject buttons, run and audited as in the app. Until the factory has its own number, Hermes on the server relays Beda's own WhatsApp (registered numbers only; a card is confirmed by writing «تأكيد»; his personal chats get no answer). One to one, no voice notes yet; off until the owner sets it up (`docs/features/whatsapp.md`) and opens the `whatsapp` flag.
- **Trace and the Parts window say who made it and what waits on what** (#475, TR, LV, MB): Trace's ledger has a Machine column (each paper's machine); the Parts window and Trace's Parts tab have a "Waits on" column per component stage: the units the stage before made that this stage can work now, or the stage it waits on and the parts (with the pieces short) that hold its next unit back (`lib/domain/rules/stageWaits.ts`). The Weekly view's BoM opens its Trace (every MO, stage and part) instead of the monthly Plan Tracker.

## 2026-12-12 later (`3a631f5`, dev `2240cb0` into master: backlog first, the B17 engine retired, Parts # on the records, Machine output, MTR rows, one date filter, nesting keeps a part's pieces together and fills whole-sheet days)

### Deploy notes
- **Rule change (#469, ADR 0049):** Delayed, rank, the MTR spread and the placement of records with no MO move on purpose (number, screen and Excel locks re-taken). The H5 live check (#206) passed 12-12 before it.
- No migration (app or planner): no backup needed before the merge. The planner image is rebuilt (#450, #458: nesting only; plans built before keep their nests).

### Removed
- **The frozen B17 engine (#206):** the H5 live check passed on the server 12-12 (live engine `325f4671` identical to B17 on production inputs: 21,680 rows, 7 days, 22 runs), so the oracle, `--reference` and the engine fuzz against it are gone. After a deploy that touches the engine, the live inputs' lock taken before it is checked after it (DEPLOY.md).

### Changed
- **Backlog first (#469, ADR 0049, TR):** what an earlier weekly sheet dated and is still not made, when the new sheet forgot to carry it (CB too), is added to the week's Balance on the Weekly view (in green, +qty and its week, e.g. +2 W48) and makes the MO Delayed. A TR record with no MO (BoM or FG only) goes to the MO of the oldest weekly sheet first. LV and MB: no weekly sheet; their records already go oldest plan week first.
- Plan Tracker (TR, LV, MB): a row's plan-month pill shows only on an order of an older month than the newest listed (or the one picked); the same "Dec 26" on every row is gone (#452). The picked-filter chips ("Only: No parts map", Clear all) sit in the top bar with the filters, and the notes under the cards (the marks' key, the MTR's last day, shot blast on no order, no parts map) are one line (#457).
- Orders: "Plan changes" moved into the filter bar, so the whole bar goes up into the top bar instead of a bar of its own under it (#457).
- Closing: the top panel "Waiting to close" is now "Finished, not on Closing yet", with one line saying what it is (finished on the Plan Tracker, not on the Closing log; TR when delivered per the MTR, LV and MB when painted) and plainer column names (#457).
- One date filter on every screen (#455, TR, LV, MB): quick picks (today, yesterday, this / last week, last 7 days, this / last month, last 30 days) plus a bar to drag a period; a one-day screen (Dashboard, Shifts, Machine plan) has the same button with ‹ › and a one-handle bar. The Log takes a period too (a Day column shows then, the Day summary sums the period).
- **A part's pieces stay together on a sheet, and the common line is drawn** (#450, TR; Beda 12-12 on W50 8 mm: "why is one piece dropped far away?"): once a day's sheets are final (after pull-ahead), a group of a part's pieces split off from the rest (a piece the nest or the pull-ahead put in a far hole) moves next to its main group, touching it (common line), when every piece of that group finds a place inside the sheet edge with no overlap; an operator program's own pieces and a piece inside another piece's hole never move, angled pairs move as one, and the sheets, pieces and use stay the same. Free nesting does the same. Each drawing marks in red the edges two pieces share (cut once) and gives their length; a part with another piece inside its hole gets its label on its solid part. W50 replayed (thick + 3 mm): 80 pieces moved to their group, the same sheets, no overlap.
- **A day whose plan is whole sheets has its free space filled too** (#458, ADR 0047, TR; Beda 12-12 on a card: "fill it, and issue only the drawn sheets"): a piece pulled ahead from a later day used to be refused when its share lifted the day's sheets to issue by any fraction (8.0 -> 8.01 = 9), so a full-plan day's strips and remnants stayed empty. Now the pulled row carries at most the block's spare sheets (0 on a whole-sheet day: it rides on sheets already issued) and its own day gives up its whole share. The day's sheets to issue still never go up. W50 replay: 3 mm 111 -> 103 sheets to issue, thick plates 40 -> 33, 0 overlaps; more pieces are cut ahead of their day (recorded as before).

### Added
- Parts # on the records (#453, TR, LV, MB): the Log's production rows, its Day summary and the Trace ledger show each paper row's Parts # and pieces; Trace has a Parts tab (the MO's or BoM's Parts window inside the page: made, left, missing per part).
- Machine output (#454, TR, LV, MB): Log › Machine output lists what each machine made over a period, part by part (stage, Parts #, FGs, pieces, rows, days, pieces a day), with line, machine and stage filters; rows with no machine show as "<stage> (no machine)".
- MTR rows (#456, TR): Log › MTR lists the MTR rows the hourly n8n pull brought from the MTR sheet (gone-from-the-sheet rows marked and not counted), the last read and the last 20 sync runs with their result.

## 2026-12-12 afternoon (`325f467`, dev `78b18b9` into master: one capacity source, old tables dropped, a plan accepted without nesting, the Riyadh clock, sheets filled from the week)

### Deploy notes
- **Migration `20261216090000_drop_old_app_tables`** (#419, destructive, Beda 12-12 "أيوه امسح وانشر"): drops the old app's tables `ShiftEntry`, `HandoverEntry`, `MasterOrder`, `QueueNote`, `ReturnEntry`, `ClosedBaseline`, `ClosedBaselineRun` and `CloseoutEntry.ledgerId`. Server counts 12-12 (read-only): all 0 rows. A database backup is taken right before the merge. Their past changes stay in Change history.
- **Migration `20261216100000_audit_rows_by_primary_key`** (#418): the audit trigger reads each table's own key, so Planning library edits (models, cut parts, sheet cut times, fin rates) reach Change history. Replaces one function, no table touched.
- **After the deploy (#418 step 5):** the planner takes hours and rates from Plant setup; build W49 (04-12) again and compare its rows, release check and capacity with the original (only nests differ, by #430-#432).
- **Planner migration `0008_drop_unused_library`** (#418): the planner's database drops the eight library tables nothing read (assemblies 548, sheets per unit 673, ERP materials 1323, shared designs 32, fin coils 56, products 7, assembly codes 15, data sources log 16 rows); its file was backed up on the server first. Their CSVs leave the repo (in git history).
- **Nests change on purpose (#432, ADR 0044):** a plan built again after this deploy fills its sheets from any model and sheet size of the same material + thickness and merges low-use sheets, so its nests, DXF and pull-ahead differ from the same plan built before. For a like-for-like comparison set NR31 `pull_scope` to `same_model_fillers` and NR42 `low_use` to 0 for that one build.
- **Factory clock (#439, ADR 0045):** the clock moves to Riyadh at `CLOCK_CHANGE_AT` (`lib/domain/dates.ts`, 00:00 on Sat 19 Dec 2026 Riyadh). If this release goes live after that day, set it to the deploy day's Riyadh midnight in the release PR (with the day in `lib/domain/dates.test.ts`, `docs/formatting.md` and ADR 0045; then `npm run planner:copy` and rebuild the planner web). The planner takes `TZ=Asia/Riyadh` when its image deploys: a deploy before the change day puts the planner's day an hour ahead of the app's (21:00-22:00 UTC) until then. No migration, no data change.

### Changed
- **Angled parts are nested in pairs** (#431, TR; W50 review: #180, #206, #208, #470): a rib triangle or a cut-corner stiffener is cut with its copy turned 180 deg against it on a common line, two pieces in one tighter box (W50's 75 x 65 rib: two in 85.8 x 65 instead of 150 x 65), in the rectangle nest, the repeat kits, the pull-ahead and the free-job filler; both keep their true shapes so the DXF cuts them as drawn (rule NR41).
- **A plan is accepted without its nesting** (#429, ADR 0046, TR; Beda 12-12 "the plan alone, the nesting after it"): a scheduler plan whose release check is OK is accepted (Accept plan, or the assistant's approval card) before any nesting; its days, units, complete sets and due dates are the plan being cut. Generate nesting on it then makes a linked build, for chosen days or one day at a time, that changes no day and no quantity: its actual cuts and Machine plan id are the plan's, the nesting is never accepted itself (accept the plan), and the pieces it cuts ahead of later days are recorded on the plan per day (the newest nesting of a day counts). Once the next plan took its backlog, it is not nested again. A planner plan brought onto the machines more than once (its preview, then its nestings) counts every import in its own window.
- **Sheets are filled from the week by material + thickness** (#432, ADR 0044, TR; W50 review: 16 mm at 4 %, 20 mm at 21 %): the free space of a drawn sheet now takes later-day pieces of the week's plan of any model (was: a model already on that sheet, or fillers) and of any sheet size of the same material + thickness, nearest day first, bigger parts first; the free nesting filler does the same. A block's low-use sheets (under NR42, 40 %) are merged into the other sheets or nested again together when that saves a sheet, and a sheet still under 40 % is flagged "cut from a remnant" on the Nesting sheet and in the DXF index (`use_pct`, `remnant`). Nothing is pulled from next week; the day's sheets to issue never go up. W50 replayed: 427 sheets drawn -> 403, 35 under 40 % -> 15.
- **One capacity source: Plant setup** (#418 step 5, ADR 0043). The planner takes each machine's hours a day and rate from Plant setup (`GET /api/planning/machines` now sends `hoursPerDay`, `rate`, `rateUnit`, `rateSource`, `rateConfidence`); `machines.csv` only fills what an older app does not send. A machine's rate (what it makes a day, in what, where from, how sure) is now changed on Admin › Plant setup (the machine's window, "Its rate"; Change history), as its hours a day already were on Capacity. On the server today the figures are the same (Bodor 1 / 2, Fin, GR and Hegstar: 22 h a day, rates as in the file). The Capacity tab costs a step on the fin machine at the Planning library's fin rate of the order's kVA (the planner's figure) instead of its own kVA band, and its Setup says so. **Figures that move:** fin sets a day for 301-499 kVA 30 → 37 and for 501-999 kVA (630, 750, 800) 25 → 30; every other kVA unchanged.
- **The factory clock is Riyadh** (#439, TR, LV, MB; Beda 12-12): which shift has begun, "today", a moment's day and time on every screen, the Closing dashboard's Done day, the assistant's "when" and the planner's dates are on Asia/Riyadh time (UTC+3 all year) instead of Cairo's (an hour behind in winter: the Night shift was refused until 20:00). Moments before the change keep the day they had; recorded rows keep their typed day and shift. A row recorded ahead of the stage before (#401) still raises that stage in the figures, as today (ADR 0025 kept, Beda 12-12).

### Fixed
- **Nesting never cuts parts on top of each other** (#430, TR; W50 review): a part whose drawing is a few tenths of a mm over its plan size was nested at the plan size but cut at the drawing's, so it ran into its common-line neighbour (W50: 425 such slivers, up to 0.46 mm). Such a part is now nested at the drawing's own size; the DXF export checks the shapes it writes with the release check's rule (touching allowed, more than 0.01 mm2 shared = overlap) and writes no file for a layout that still overlaps.
- **Planning library edits in Change history** (#418): a change to a model, cut part, sheet cut time or fin rate on Admin › Planning library was saved but not logged (the trigger looked for an `id` those tables do not have; gaps were logged). They now show on Change history under the row's own key (a model id, a part id, a thickness, a band).

### Removed
- **The old app's tables** (#419): the old Shifts roster, Daily log, order registry, worklist notes, returns and the Closed column's baseline, with Close-out's link to the old Daily log. Nothing read them since #415 / #417; an order's Change history still shows their past changes. Deleting a worker no longer checks the old shift log; deleting a recorded Shifts day removes its machine stops and totals (attendance is on the papers). A guard (`tests/guards/database.test.ts`, old-app-table) keeps reads of them from coming back.
- **Eight unused planner library tables** (#418): assemblies, sheets per unit, ERP materials, shared designs, fin coils, products, assembly codes and the data sources log, with their CSVs and the library generator's lines that wrote them.

## 2026-12-12 midday (`96a76f4`, dev `4a69025` into master: the planning library in the app, parts maps beside the cut parts, the planner's Library and Database screens removed)

### Deploy notes
- **Before the deploy (#418):** in the `atc-planner` container (folder `97_App`), check that the planner's own library database holds the files in git (it was only ever written by `tools/db_write.py`): `python -c "import hashlib; from core import db; c=db.open_db(); [print(t, hashlib.sha256(db.render_table(c,t)[0]).hexdigest()) for t in ('models','parts','gaps','cut_times','fin_capacity')]"` must print models `f79e3bbd…`, parts `8351a6c6…`, gaps `b9393fb2…`, cut_times `560c2f0f…`, fin_capacity `67c976c5…` (the git files' sha256). A difference = a server-only edit: bring it into the app's rows first.
- **After the deploy (#418):** build W49 (04-12) again on Planning and compare it with the original (rows, release check, capacity); they must be identical. Its nests and DXF differ on purpose (#430: parts nested at their drawing size; #431: angled parts in pairs); for a like-for-like nest comparison set NR41 `pair_gain` to 0 for that one build.
- **Migration `20261215110000_plan_library_key`** (#418): gives every admin the new right *Planning library — edit* (`planLibrary.edit`). Others read the library on Admin › Planning library when they see Planning; tick the key for whoever else should change it.
- **Migration `20261215100000_planning_library`** (#418, ADR 0043): creates the planning library's tables (models, cut parts, gaps, sheet cut times, fin rates) seeded from the planner's files (65 / 3,350 / 145 / 10 / 3 rows), and copies `machines.csv`'s type, products and rate onto Plant setup's machines by planning code. Expand only; the planner still reads its files until #418's next step.

### Changed
- **Admin › Planning library in the app** (#418 step 3, ADR 0043, TR): the planning library's tables (Models, Cut parts, Gaps, Sheet cut times, Fin rates) on one page of the app: whoever sees Planning reads them (cut parts and gaps one BoM at a time, rows of a BoM not in Models flagged); the admins (key `planLibrary.edit`) add, change or delete a row, reviewed before Confirm, refused when someone changed it meanwhile, every change in Change history. The planner picks the change up at its next run.
- **The parts maps moved beside the cut parts** (#418, TR, LV, MB): Plan orders › Parts maps is now Admin › Planning library › Parts maps, with the same right (*Plan orders* of the line) and the same review, history, seeding and drawing links (#386, #391); a person with that right and no Planning sees the maps alone. They open from the Plan Tracker's BoM row (TR) and group row (LV, MB), the MO Parts window and the "no parts map" note. Seeding and the drawing links read the app's own cut parts, so they no longer wait on the planner.
- **The planner reads its library from the app** (#418 step 2, ADR 0043, TR): before every plan build, what-if, nesting, DXF export and capacity read the planner writes the app's models, cut parts, gaps, sheet cut times and fin rates over its library files (`GET /api/planning/library`, planner key), the same bytes as today's files, so plans do not change. If the app cannot be reached, it plans on the files it has and says Production Control is not reachable.
- **The planning library is in the app's database** (#418 step 1, ADR 0043, TR): the planner's models, cut parts, gaps, sheet cut times and fin rates are now tables of the app (checked on the way in, every change in Change history), and machines.csv's figures sit on Plant setup's machines. Nothing reads them yet: the planner keeps its files until the next step, so no plan or figure changes.

### Removed
- **The planner's Library and Database screens** (#418 step 4, ADR 0043): the library is read and changed on Admin › Planning library in the app; an old link to either screen opens it. The menu's *Database* view is gone with them. At start the planner's own database now syncs only its run list: the library files are the app's, written before every run, and an old database row can no longer write itself back over them. The 8 library tables nothing reads stay until their server row count and backup (#418).

## 2026-12-12 (`d214e75`, dev `1a7ef7e` into master: reasons for rows ahead, missing attendance, orders with no parts map, Trace on today's tables)

### Deploy notes
- **Migration `20261215090000_closeout_order_from_ledger`** (#417): copies onto each Close-out row born of an old daily-log closing the order and item of that closing (blanks only), so Trace and Closing name its order once the old tables go (#419). Take the manual database backup before the merge into `master`.
- The planner's web changed (#416): `atc-planner` rebuilds and redeploys by itself as well as the app (ADR 0040). Removed rights and screen switches stay harmlessly on the accounts that stored them.

### Added
- **A row ahead of the stage before needs a reason** (#401, TR, LV, MB): on Read papers, a production row that takes its stage past the stage before it (welding ahead of cutting) is no longer only a warning: it is recorded only with a reason typed on the row, checked again at Confirm, and the reason is kept in the row's note (Log, Change history). Cutting is never raised by it.
- **Missing attendance shown** (#402, TR, LV, MB): Shifts says per department and shift where its attendance comes from (papers, typed, carried from an old day) or warns, in red, when the shift recorded production with no attendance paper (counted as 0 people); the Dashboard's Workers present tile counts those shifts and opens Shifts. ADR 0042 replaces ADR 0023: nothing is carried since 09-12.
- **Orders with no parts map on the Plan Tracker** (#403, TR): under the cards, how many open orders (and BoMs) have no Parts Map, so their Parts # papers make no units, with **Show them** to list those orders alone (a filter chip, kept in the address); the count is over the orders the filters list. LV / MB: their maps are per product line, every order has one: nothing to flag.

### Removed
- **The Plan Tracker's Closed column** (#415, TR, LV, MB): the column (monthly, weekly, LV, MB), its pick in the Dept filter and its three screen switches on Users & Permissions (*Closed column*). It had shown nothing since 09-12 (it read the old ERP closings). The closings themselves stay on Closing and Trace. An account that stored one of those switches keeps it harmlessly.
- **Weekly on the LV and MB Plan Tracker** (#415): the weekly plan is the transformers' alone, so the box lines no longer show the Monthly / Weekly switch; an old `?view=weekly` link, or the line switch from the transformers' Weekly, opens their monthly sheet.
- **Dead pages and an unused key** (#416): the `/import` page (an old link still opens Orders), the planner's `/plans` and `/simulate` pages (they only sent you on; a plan still opens at `/plans/view`), and the right *Fabrication — tick the pieces cut* (`cut.edit`, with its old alias `tracker.cut`), which nothing checked; an account that stores it keeps it harmlessly.

### Changed
- **Planning's Database and Settings for admins only** (#416): the Database view of Planning library leaves the menu for others, and the planner's Database and Settings screens and its `/api/db/` calls answer only an admin or the owner.
- **Trace and the search read only today's tables** (#417, TR, LV, MB): Trace (by MO or BoM, transformers and box lines) shows the orders, stages and papers the engine counts, the weekly plans' orders (their Remark is now the plan's own) and the Close-out rows kept under the order; the search finds an order, BoM or customer in the engine's plan orders. Gone with the old daily log of before 09-12 (no longer read): Trace's *Open issues* and *Remarks* panels, the old order remarks, the ledger's *By* / *Note* columns and corrections, and who-recorded-what. No figure changes (the engine and its three locks are untouched).

## 2026-12-11 night (`12ea1a4`, dev into master: the parts window, one parts list, Free nesting from orders, Material removed)

### Deploy notes
- No migration and no data change at start: the app and `atc-planner` redeploy by themselves once their images are built (ADR 0040). Removed rights and the Material tables stay in the database untouched.

### Removed
- **Drawing & nesting marks** and **Material** (Beda 11-12, #397; TR, LV, MB): the DWG / NEST tag beside a BOM on the Plan Tracker (monthly, weekly, LV, MB), its popup, history, menu entry and **Drawing** filter; the 🧱 beside each transformer order and its **Material** filter; the 🧱 colours, *Material for this qty* and *Edit material* on Closing; Trace's Material records; the **Material** tab and its menu section (an old `/material` link opens the Plan Tracker); material hits in the search; the assistant's `get_mo_material`, `find_material_codes` and `get_material_history` and its material guide (the Closing rules moved to the floor guide). Rights `tracker.prep`, `lv.prep`, `mb.prep`, `material.actual`, `material.remove`, `material.history` and the screen switches `material`, `tracker.material` are gone; an account that stores one keeps it harmlessly. An account that held only `lv.prep` / `mb.prep` still opens on its own line. No migration: `BomPrepEvent` and the `MoMaterial*` / `Material*` tables and their rows stay. No figure changes (the engine and its three locks are untouched). An assistant chat that loaded the floor guide before this gets the Closing rules in a new chat.

### Added
- Planner: **Free nesting fills the free space** (#398, TR): a free nesting puts parts of this week's plan into the space its own sheets leave, nearest due date first, same material, thickness and sheet size, never an extra sheet (the other MOs of the week, their pieces left to cut, at most this week's units). **Fill the free space** beside the method: From this week's plan (default) or No filling. The result counts the filler pieces and Parts placed names each one's MO and due date, for the cutting papers (ADR 0039 amendment).
- **Correct an order's model, cancel an order** (#400, TR, LV, MB): Plan orders › One order now corrects an order of the list (TR: BoM and FG, its "-" marks following the new BoM; LV: product, FG and BOM; MB: product and FG) and has **Cancel the order** (quantity 0). Both ask why; the reason is kept in the order's Change history, and the review warns when units are already done on the order (the orders whose figures move are listed). On a monthly file, each model difference can be ticked to correct the list. A quantity-0 order shows as **Cancelled** on the Plan Tracker, among the closed ones. No engine rule changed (a quantity-0 order counts nothing, as before); the engine status Cancelled / Hold / Moved is still #294.
- **Parts window: next unit and whole BoM** (Beda 11-12, #404; TR, LV, MB): a new **Next unit** column gives, for each part that makes the unit, the pieces still short to finish the next whole unit (the stage row names that unit; **Left** stays the pieces for every unit left), the part holding it back in red. A **BoM's window** sums all its MOs: each component x stage (plan, whole units, left), each part (needed, done, left), and the next unit over the BoM's pieces together, with its MOs listed, each opening its own window. Opened from a BoM row's menu on the Plan Tracker, **Whole BoM** in an MO's window (weekly too) and **Parts** on Trace by BoM. The next-unit rule is one shared rule (`lib/domain/rules/nextUnit.ts`) the engine's Details blocks use as before: no figure changes, the three locks unchanged.
- Planner: **Free nesting from orders** (#392, TR): Planning › Free nesting has **Add from orders**: the transformer orders still to cut (SO, MO, BoM, month, units left per component), found by any words and ticked one by one or all shown. **Add what is left** puts each part's pieces still to cut into the parts to nest (needed - pieces recorded at Cutting per part #, loose pieces included; a part # through its drawings in the cutting library, #391; a component with no parts map by whole units) and lists per MO and part # what it added or why not (cut in full, no drawing linked, a saw part, BoM not in the library). The lines stay editable and mix with models and parts; nesting is as before. New planner-key route `GET /api/planning/order-parts` (ADR 0039 addendum).
- **One parts list** (#391, TR): on Plan orders › Parts maps each transformer map line shows its **drawings** from the cutting library (the cut parts it is, with size, material and pieces per unit), flags a name the library does not cut for that BOM and a line whose drawings do not add up to its pieces per unit, and lists the BOM's cut parts that no line takes. Edit / Add a line ticks its drawings from the BOM's cut parts (its component's first), reviewed and kept in Change history like any field. The engine does not read the link (no figure moves); nesting from orders (#392) and the seed read it. LV and MB have no cutting library: their maps are as before.
- **Parts window** per MO (#390, TR, LV, MB): on the Plan Tracker (monthly and weekly) an MO's menu has **Parts made / left…**, and Trace has a **Parts** button. It lists each component's stages to date (plan, whole units done, left) and, where a stage is recorded by Parts #, every part of the BoM's map: pieces per unit, needed, done, left, and the part that holds the next whole unit back (**Missing**). **What is left** hides what is done. The figures are the engine's Details tab blocks by name (`orderPartsOf`, beside the result: no figure changes, the three locks unchanged); right: seeing that line's Plan Tracker.

## 2026-12-11 (`d64ed55`, dev into master: parts maps by hand, and the first deploy with no Redeploy click)

### Deploy notes
- No migration; no planner change (only `deploy.yml` runs). The Coolify token and variables were set on 11-12 (#384): the run redeploys `atc-app` by itself and goes green once `/api/version` answers the merged commit.

### Added
- Parts maps by hand (#386): Plan orders › Parts maps shows any map of the line — a transformer BOM's (a BOM of the plan with no map too), the LV panels' generic `USS` / `PSS` maps and the meter boxes' `MB` map — and changes one line at a time: edit, add, void (reason asked; kept, struck through) or put back. Each change is reviewed first (every MO whose figures move, as the Log's fix), saved under the tracking lock and kept in Change history (History on each line). A line's component comes from the line's parts list and a part # is taken once per component (the engine keeps one line per BOM + component + part #). Right: the line's plan right (`plans.import` / `lv.plans` / `mb.plans`, matrix action `partsMap.edit`). The transformers' "BOMs with no parts map" and its seed from the library stay below. No engine rule changes; the figures move only by the map's lines.

### Changed
- Deploy: a merge into `master` redeploys the server by itself. After its image is pushed, `deploy.yml` calls Coolify's deploy endpoint for `atc-app` with a deploy-only token and waits until `/api/version` answers the merged commit (the run fails if it never does); `planner-image.yml` does the same for `atc-planner`. No tunnel: the server is public and `atc-app` / `atc-planner` are image apps no Git webhook can trigger (#384, ADR 0040). `/api/version` now answers without a sign-in (only the commit, already in every page).

## 2026-12-10 (the third deploy of the day: the planner's nesting work, dev into master)

### Deploy notes
- No migration. After the merge: Redeploy `atc-planner` in Coolify once `planner-image.yml` has pushed its image, and Redeploy `atc-app` once `deploy.yml` has (the app's search finds Free nesting); check `/api/version`.
- After: on the week 49 plan's Nesting tab, press **Make DXF files** (its nesting was made before the DXF export).

### Added
- Planner: **Free nesting** (Planning › Free nesting; also a button on Plans): nest any Bodor parts and pieces without a weekly plan. Add whole units of a model or single parts, pick the nesting method, and get the drawings, a DXF per layout and an ALL DXF ZIP. The parts and the nest are the plan's own (ERP material, thickness and sheet size; the same engine); nothing is written to a plan or to the machines. One runs at a time, in the background; the last 20 are kept. Transformers only (#378, ADR 0039).

### Fixed
- Planner: a plan nested before the DXF export (08-12), or whose export failed, gets its DXF files with **Make DXF files** on its Nesting tab, from its own nesting (nothing is nested again; the same files a build writes). On the server this is the W49 plan of 04-12 (#376).
- Planner: **Generate nesting** no longer looks stopped. The Nesting tab shows how long it has run and where it is (day k of n, nests solved, blocks nested, release check), then a link to the nested plan or why it stopped; New plan's build log says the same. Builds, simulations and sheet redraws run at a lower CPU priority so the planner's screens stay quick while it works; no figure changes (the nesting budget is work, not time) (#377).

## 2026-12-10 (`69fbb3c`, the second deploy of the day: dev into master, #373)

### Deploy notes
- **Before:** a manual backup of `atc-db` (Coolify → atc-db → Backups → Backup now): migration `20261212090000_drop_unused_tables` drops 28 tables and cannot be undone. The container applies the 8 new migrations when it starts.
- **After:** import week 50 again on Orders (the weekly import now writes the engine's weekly rows, ADR 0029); tick `report.record`, `mb.closeout`, `mb.prep` (and `lv.plans` / `mb.plans`) for whom needs them on Users & Permissions; mark Bodor 1 and Bodor 2 active in Plant setup (the planner now plans only on active machines, ADR 0033); redeploy `atc-planner` in Coolify once its image is built.

### Added
- LV panels' and meter boxes' monthly plans on the LV Plan Tracker (Plan orders): the planning department's Sub-Station file into the LV plan, the Meter Box file into the MB plan (DMB / SMB only; CT MB and Remote MB left out and listed), or one order by hand; reviewed before Confirm like the TX file. New rights `lv.plans` and `mb.plans`, held by nobody at first (#243).
- Parts maps (#268): the Parts Map (engine input `pmap`) has a writer again. Plan orders › Parts maps (and every TX plan review) lists the transformer BoMs with no map — their Parts # papers were counted as pieces, never as units, with nothing on screen saying why — and seeds a BoM's map from the planner's cutting library (each cut part on the Form TX line its name has on the other BoMs), reviewed, then saved under the tracking lock with Change history; right `plans.import`. A "No parts map" mark on the Plan Tracker's order row and on Trace. The rule (ADR 0015) is unchanged; LV panels and meter boxes use their line's generic map lines.
- Plan orders: when a plan file (Transformers, Sub-Station or Meter Box) is refused because its layout changed, "Let the AI find the columns" asks the AI which column holds each field; the map is shown, then the app reads the file with it into the usual review and Confirm. The AI reads no figure (ADR 0028, #248).
- Shifts: "No production" per department shift, beside the typed attendance (TR, LV and MB departments of the expected-papers list). A tick writes the engine's Zero Papers row (the line left blank: every line of the department), so Paper gaps counts the paper as a zero paper instead of missing it for ever; an untick voids it (never deleted). Audited, under the tracking lock, with the right typing that department's attendance needs; refused for a shift that has not started and for a department with production rows on the shift (#269).
- Log: the "No production" ticks of Shifts are listed with the day's attendance (department shift, "No production", who ticked it and when; an untick struck through with who and when), counted in Attendance and Voided rows only, filtered by line and shift; History opens their Change history. Ticked and unticked on Shifts only (#335).
- Log › Day summary: a department shift ticked "No production" shows on its department's card ("Night · No production"), follows the Shift pick, and is counted in the subtitle (#338).
- Change history (#289, AUD-1): every change now names who made it in every area. The plant's tables (places, work centres, machine crews), cutting plans and part cuts logged no person; the workers list, the assistant's settings and each person's AI allowance, a cutting plan's lines brought in again and a weekly plan's orders replaced by its import were not logged at all. Each change shows its reason (a void's or a fix's reason, the file an import came from, a day deleted on Shifts) and its line (TR, LV, MB); the search also finds a reason. The assistant's settings and allowances are the owner's to read; the API key is logged by name only. A test now holds the audited tables to the migrations, and lists every table left out with why (`NOT_AUDITED`, may only shrink).
- Feature flags: Admin → Feature flags (the owner's) turns a part of the app on for the owner, chosen accounts or everyone, with a note, kept in Change history; each flag is registered with its issue, and a rollout with its end day (ADR 0031, #290).

### Fixed
- Planner: a plan is refused at accept when another plan of the same week (same weekly file and sheet) is already accepted, or when the backlog changed since it was built (a plan was accepted or actual cuts came in after it): it says to build again, so no part is planned twice. The assistant's accept card asks the planner first and is not offered then (ADR 0030, #254).
- Planner: a plan built mid-week no longer re-plans the days the accepted plan still has to cut. It takes only what that plan owes for its past days; the running plan keeps the rest and its later cuts still count. Every cutting paper for an MO now counts against the planner's backlog, also outside a plan's window, shared out oldest plan first (ADR 0032, #255).
- Planner: a plan build puts work only on the machines active in Plant setup: a Bodor switched off gets no nest (the other Bodor takes the day), a Hegstar or Saw part goes to the other one when its own is off, and the release check (item 3) fails on any row on a machine that is off, so such a plan cannot be released; a machine with no plan code there (the Saw today) is noted only. A failed read of Plant setup stops the build; with Production Control not connected, or no plan codes yet, every machine is used as before (#256, ADR 0033).
- Planner and Machine plan: a plan line with no MO (the planner writes "-") is counted under its own BOM, not under one "-" order shared by every model, so one model's cuts no longer close another model's units. The planner's dates are Cairo time: a plan built between midnight and 02:00 no longer prints the day before (#258).
- Planner, weekly plan: an order row whose BOM is not a library model id (a US05 unit) is listed as not in the library instead of dropped unseen; a remark with several balances plans each of them, with a warning; a repeated MO keeps every row's remark on Orders. New plan → "Week" takes a chosen week's plan from Production Control (blank = the newest) (#257).
- Every text field looks like one: inputs with no type and time fields (Plant, Workers, Users, Capacity, Closing edit and notes, Downtime, Plan orders by hand) get the border, focus ring and phone height; ESLint refuses an input without a type; an iPhone no longer zooms into the 13 px filter fields (#282).
- The app's own dialog asks before a delete in Admin (accounts, workers, places, work centres), before removing an inbox item and before "Sign out everywhere", in place of the browser's grey box; the commit button of a dangerous dialog is a filled red. The new-account and reset password fields are marked `new-password`, so a browser no longer fills in the admin's own password. Enter while an Arabic or other input method is still composing no longer submits (search, notes, filters, tables). The phone's bar follows the app's light or dark choice, and the page runs under an iPhone's notch with its edges kept clear (#284).
- Closing: the cutover's starting point is frozen once (from the rows recorded before 09-12), so a late paper or MTR line dated before the cutover waits to be closed instead of hiding in "before"; an order's component is keyed by its plan month too (the same MO in two months is two closings). New tables `ClosingCutover`, `ClosingCutoverRun` and column `CloseoutEntry.orderMonth` (additive) (#275).
- Read papers: a date the AI reads that is not a day (2026-11-31, 08-12-2026) no longer lands the paper on the picked day; the row shows "date not readable" and waits for its day to be picked (#264).
- Dashboard: the Delayed MOs heading shows every delayed MO (the tiles' figure), and says "the 60 oldest listed" when the list is cut (#274).
- A meter box whose product names neither DMB nor SMB counts three hinge covers and two glass holders a box on the Plan Tracker, as the engine counts its papers (its box stages are no longer shown short); Capacity lists it as left out with the reason, and its parts pill says why it has no kind (#273).
- Typed attendance on Shifts voids the rows it replaces (a paper's included) instead of deleting them: the Log shows them struck through and can put one back; a clear voids too (#259).
- Putting voided rows back on the Log checks them as a Confirm of Read papers does: a row whose line, or whose paper, was recorded again while it was voided is flagged, and is put back only with its own tick (#260).
- A fix on the Log meets the rules of Read papers: the stage and lists picked from Read papers' lists, a whole quantity above 0 (an empty one is no longer saved as 0), a part, a machine on Cutting; a fix that makes a duplicate of another live line is flagged and saved only with its own tick. The fix is a real form (Enter reviews, then confirms) (#261).
- The Plan Tracker, Closing, Trace and the Log count the MTR's deliveries after the newest paper day (a Friday's deliveries were left out until the next paper): the to-date run goes to the MTR's last day, never after today. The MTR note says so when the figures shown stop before the MTR's last day (the Dashboard's picked day) (#262).
- An MTR row the hourly sync changes in place keeps its old cells in Change history (who: MTR sync, the columns that changed) (#263).
- The report's Excel file is built one at a time (a second day waits for the first), each day's file kept for the next ask (#263).
- One plan order typed by hand: an MO that sits in two plan months is changed in the month picked (the form asks which), never in its first month; the same on the LV and MB plans (#263).
- Read papers' key (`report.record`) can be ticked on Users & Permissions (every admin starts ticked, by migration); recording follows the Plan Tracker, not the Dashboard, and a production row is recorded only on a line whose Plan Tracker the person sees. The kept papers open only to whom sees the Log or records papers, a BOM's drawing & nesting history only to whom sees that line's Plan Tracker, and a test holds every gate's key to the catalogue (#271).
- One access matrix (ADR 0034): an action is its screen, its key and its lines, and one check, `can`, answers for it. The 🧱's actions, the drawing & nesting mark, Read papers and its reading route, the papers kept and the assistant's material and production-report tools use it first; a write needs its screen as well as its key; a refusal is 401 / 403 with a code. A ratchet keeps new entry points on it (#272).

### Changed
- The page-size baseline is re-taken for /log, /orders and /tracker (+0.6 kB each), which grew when #287, #288 and #289 merged beside #291 (ADR 0037).
- The planner's screens are built from the app's design system (#286, ADR 0038): the app is the one source of the design tokens and of the kit components with their styles (Badge, Modal, Drawer, Tabs, Segmented, SectionCard, Field, Kpi, EmptyState, Switch, TableSkeleton); `npm run planner:copy` copies them into the planner's web app and a guard fails when a copy is stale. The planner's screens now look like the app's (card heads with their icon tile, the app's switches, badges and popups); a section's line under its title shows on hover, as in the app. A field can show a note under its control.
- One segmented switch (#286): every switch between a few choices is the kit's `Segmented`: the Plan Tracker's Monthly / Weekly and the line switch (TR, LV, MB), Machine plan's state, Trace's records and Trace by, the Log's production / attendance, Read papers' rows, Plan orders' plan and what to change, the planner bar's choices, the closings dashboard's count-by, Shifts' Day + Night / type a shift, and the top bar's views. Machine plan's state now says which one is on to a screen reader. A hand-typed `seg` or `pill` class is now an ESLint error.
- Statuses, figures and ticks on the kit (#286): every status pill is the kit's `Badge` (Admin, Capacity, Machine plan, Closing, Material, Trace, the trackers of TR, LV and MB, Read papers, the assistant), the material popup's and the AI settings' figures the kit's `KpiStrip` / `Kpi`, and a tick with its words the kit's `Checkbox` (Capacity's simulation and setup, a typed plan order's OSP ticks, the account, plant and worker lists; "Record anyway" / "Save anyway" one amber tick). Two new guards keep the `pill` class and labelled ticks from being typed by hand.
- Every small dialog on the kit (#286): a column's sort and filter menu and the column chooser are the kit's `FloatingPanel`, the phone's menu drawer the kit's `Drawer` (focus starts on its close button, Tab stays inside, focus goes back to ☰), the install hint is a status bubble, not a dialog. A hand-made `role="dialog"` is now an ESLint error (the assistant's floating window aside).
- One home each for the shared helpers (#287), no figure, screen or Excel text moved (the three locks identical): one Excel epoch and month / weekday list (`lib/domain/rules/calendar.ts`, read by the engine and by `lib/domain/dates.ts`), one `serialOf` / `isoOf` and one factory-clock formatter (`dates.ts`), MO normalisation (`lib/domain/mo.ts`), stage words and the shot-blast stage match (`lib/domain/terms.ts`), `formatPercent` and `formatFigure` instead of every raw `toLocaleString` (none left); the Lists, Log, Attendance, MTR, Parts Map and Calc columns read by name (`LIST_COLS` etc. in `engine/inputs/tables.ts`) outside the engine too; the other `cellText`s renamed for what they do.
- Server actions are built one way (#288, ADR 0035): `action(schema, access, fn, what)` parses the input with a zod schema (`lib/schemas/`), checks access (the matrix, or the owner / admin / key gates that exist), and answers one shape, `{ ok: true, data }` or `{ ok: false, error, code, fields? }`; a database error never reaches the screen raw (a duplicate key reads as a sentence), nothing answers `null` for "refused", and "not signed in" is one sentence everywhere. Moved onto it: feature flags, shift hours, Change history's Restore, the profile photo, the view settings, the AI chats and approval cards, the inbox and its devices, the Log's fix / void, Read papers' checks, typed attendance and "No production", the 🧱 material, drawing & nesting marks, parts maps, the Machine plan's writes and the sign-in. A refused shift-hours save names its field (`aria-invalid`) and shows the one error note (`FormError`). A guard keeps new actions on it.
- Server actions, second batch (#288, ADR 0035 amended): every server action is now built by `action()`: Users & Permissions, Plant setup, Workers and their usual shifts, the assistant's settings, machine stops, a deleted shift day, Closing (rows, merged lines, notes, Waiting to close), Capacity (the day's mix, simulations, setup), Plan orders (file, AI columns, one order), the weekly plan import and Read papers' Confirm. A refusal that carries what the screen shows beside it (a plan file's issues, Read papers' flagged rows) answers it as `detail` (`refuse()`). Refusals are coded (`forbidden`, `stale`, `conflict` …): a non-admin's Restore from Change history is `forbidden`, and the owner's pages say what only the owner may do ("Only the owner may save the flag."). Actions that let a database error reach the client raw (a machine stop, a deleted shift day, Closing's writes, Plan orders) now answer one sentence. TR, LV and MB as before.
- Every table in the table frame (#286): the closing waits, Shifts' attendance (read, typed and "No production"), a plan file's review and the columns the AI found, Read papers' rows, the assistant's tables and its calendar chart; small read-only tables take the kit's row height, editable ones keep their own. No table is left outside the frame, and the guard now counts tables against frames per file. `TableFrame card` draws the table's own surface, border and corner, so frames stop typing them (16 frames moved).
- Speed (#291): no engine run in the browser: the Log, Read papers and the Plan Tracker's history load only the engine's column maps and stage lists (its inner files), never its entry or core; an ESLint error stops a `"use client"` file importing an engine value, and a guard follows every client file's imports through `lib/` to the engine's entry. Trace reads the plans and the registry side by side and shows the order before its material arrives (a skeleton in the Material tab until then); Orders' weekly view reads its plans, current week and AI switch side by side; Planning shows its frame without waiting for the planner's version ping (the admins' mismatch note follows); the Plan Tracker reads its bar's tools with its marks. The main loaders are timed (`lib/server/timing.ts`): a route's (Excel report, search, history, paper checks) as a `Server-Timing` header, any loader over 800 ms in the server log. `npm run check:premerge` now builds the app and checks each route's first-load JS (`scripts/bundle-budget.mjs`: 250 kB gzip, the Plan Tracker and the assistant 300 kB; the 11 routes over it today are recorded and may only shrink, `tests/guards/baseline/bundleBudget.json`). No figure changes.
- The last native dates and lists on the kit (#286): the change history filters its period with the shared date slicer (quick picks, the strip from the history's first day); Workers' vacation day, Read papers' day and shift, the weekly plan import's sheet and first oven day, a plan order's product and the slicer's own day box are the kit's `DateInput` / `Select`. No native date input or list is left outside the kit, and both are now ESLint errors.
- Type and colour tokens everywhere (#286): no `text-[Npx]` is left; the type scale gains `--fs-read` (15 px, text to read: the assistant's answers, the sign-in form); the heat cells' text is `--viz-on`; the report's Excel button is the kit's `Button` with its error in the bad tone; the sign-in picture and the web manifest keep their literal colours as assets; the browser's `confirm()` is now an ESLint error (`guard/ui-done`, its ratchet is at 0).
- Capacity on the shared UI kit (#286): its form fields and lists are the kit's `Input` / `DateInput` / `Select`, its tables (item output, order finish days, a route's steps) sit in the table frame, a step's and a scenario's edit / delete are the kit's icon buttons; type and corner tokens. TR, LV and MB as before (the box shop's items are LV's, ADR 0026).
- Material, Machine plan and Trace on the shared UI kit (#286): Machine plan's tables and the drawing & nesting history and material-for-this-qty popups sit in the table frame with the kit's row height and head; Trace's table heads leave their look to the kit; the drawing & nesting form and the material popup use the kit's `DateInput` / `Input` / `Select`; type and corner tokens.
- Dashboard, Closing and Shifts on the shared UI kit (#286): Shifts' Recorded days filter their period with the shared date slicer (quick picks, each recorded day dotted) instead of two date boxes; form dates are the kit's `DateInput`, form lists its `Select`; the Dashboard's tables in the table frame and its empty notes the kit's; type sizes and corners from the tokens.
- Plan Tracker on the shared UI kit (#286): a BOM's group of MOs opens from the keyboard too (its chevron is a button that says open or folded, UI2-9; TR, LV and MB); the weekly view's empty states and the LV / MB weekly note are the kit's; type sizes and the frame's corner come from the tokens. An empty list's "Clear the filters" is one kit button everywhere (TableEmpty onClear).
- Log on the shared UI kit (#286): its tables in the table frame (pinned header, enlarge), the kit's empty states, buttons and icon buttons; a fix's day is the kit's `DateInput`; a void's Confirm is the filled red of a commit. A table inside a popup section grows with the popup's own scroll (one scroll, every popup).
- Read papers, Confirm, the Log fix and Shifts take their stages and departments from the engine (#347): the stages from its one list (every stage a paper records, Pressing and the meter-box welding steps included, in the order the work goes), the departments that the engine counts attendance for (a Lists department with no area is no longer offered). The frozen Lists' stage column is no longer read. No figure changes.
- A machine stop or a department's day deleted on Shifts, and a per-unit material figure cleared, now keep their old values in the change history (Admin › Change history), as Closing rows already did; no recorded row is deleted without a trace (#341).
- Filters are in the address on the Plan Tracker (TR, LV + MB, monthly and weekly), the Log and Material: a link or a figure opens the list already filtered and drawn once, Back undoes the last pick, and the Plan Tracker, Orders and Material reopen on their last filters, each line and view on its own; the Log keeps its filters when the day changes (#285).
- Where the engine placed each Log row is read by name (`result.logChecks[].placements` / `byUnits`) by Trace, the Log, the Machine plan's cutting ticks, the TX shot blasting and the paper review, instead of parsing its Placed text or reading `logIJ` (#277). The number, screen and Excel locks are unchanged.
- Definition of done: a PR template, issue templates (bug, feature, rule change; each asks about the three lines) and `npm run check:premerge` (types, lint, tests with the guards and the engine budget, AI evaluations; the planner suites when `planner/` changed). CI on master runs the same script (#279).
- Guards for the database and the tests: a destructive migration needs `-- approved-destructive: #<issue>`; `createdAt` / `onDelete` / naming in the schema; no hard delete of recorded factory data; every ADR named by a test (ADR 0015 and ADR 0026 rule tests added, TR / LV / MB) or marked as having no rule; the engine's time on the fixture within 1.3x its baseline (#281).
- One copy of each rule the screens shared with the engine (#276): Achievement / Remaining's fallback (`achievementOr`, `remainingOr`), man-hours (`manHours`), a meter box's pieces a box (`lib/domain/rules/meterBoxPieces.ts`, which the engine reads), the paper stage to plan stage map (`planStageOf`), the weekly plan's week in force (`weeksInForce`) and the MO key. The number, screen and Excel locks are unchanged. Left for a RULE PR after #206: the Weekly view's balance rule still differs from the engine's (one rule moves that screen), and night-shift man-hours on `nightOvertimeH` (#293).
- One line picker everywhere (#283): `LinePicker` takes the place of the line switch and of the Shifts and Log pickers, lists TR · LV · MB from the one list of lines (Shifts: the two shops), and shows each line's icon in its own colour. The lines' colours are shared tokens (`--line-*`, used by the Dashboard too), and the type scale and radii are Tailwind utilities (`text-label`, `rounded-card`…).
- Guards: ratchet tests in `tests/guards/` (layer boundaries, UI kit, naming, formatting) keep today's count of each old pattern per file and fail when new code adds one; ESLint warns on the same patterns (`guard/ui-syntax`, layer imports) so the old code still passes (#280).
- UI kit: one `Button` / `IconButton` (variant, size, busy), `Input` / `Select` / `Field` for forms, and a `Popover` (`usePopover`, `useDismiss`: a press outside or Escape closes it, Escape gives the focus back) in place of the hand-made ones in the account menu, "More filters" and the period picker; `useConfirm` / `useAsk` live in `components/dialogs.tsx`; a row's Delete has one quiet-red style (#284).
- Reading files with the AI (Read papers, the weekly plan, a plan file's columns) is the flag "AI reads files" instead of `AI_IMPORTS=1` on the server; it starts on for everyone (#290).
- Standards: eleven short rule files in `docs/` (architecture, design system, naming, formatting, permissions, audit log, errors, performance, database, testing, feature flags), each naming the check that enforces it; CLAUDE.md points to them and every glossary term has its Arabic word (#278).
- Database: the three foreign keys left without an index (AI feedback's account, an inbox item's sender, a cutting plan's replacement) get one, and a test fails on any new one; a BOM prep mark may be on the meter boxes (MB) too (#292).
- Three lines instead of two: TR, LV (USS + PSS) and MB (ADR 0026), on every screen (#252): the line switch is TR · LV · MB (Plan Tracker, Orders); meter boxes have their own Plan Tracker screen (it opens for whoever sees the LV one), Trace, Closing line, Log filter, Dashboard links, assistant answers and Capacity simulation pick; the family filter on the LV Plan Tracker is gone (old links open the MB line). New rights `mb.closeout` and `mb.prep`, held by nobody at first. Closings already made on meter box orders move from LV to MB. Attendance, Capacity items and machines stay per shop (transformers; LV panels & meter boxes); Material and Machine plan say they hold transformers only.
- Decisions are ADRs (`docs/adr/`), plans and work are GitHub Issues, terms are in `GLOSSARY.md`; the decision log and handoff files are gone (ADR 0001).
- A weekly plan imported on Orders now reaches the engine: the same import writes the week's rows the Delayed list, the Plan Tracker's Weekly view and Capacity read, so they move to the new week from its Saturday (until now they stayed on week 49). Re-importing a week replaces its rows (the old ones voided and kept). After this deploy, import week 50 again on Orders (ADR 0029, #253).
- Excel files are read and written with ExcelJS alone: the `xlsx` library (SheetJS, installed from its own CDN) is gone, so `npm ci` needs only the npm registry. Uploads take `.xlsx` / `.xlsm` (and `.csv` on the report's papers); an old `.xls` gets a note on how to save it as `.xlsx` (#240).
- The assistant's production report needs the Dashboard, and a line's figures, Delayed MOs, machine logs and departments only reach whom sees that line's Plan Tracker; its material tools open by the Material tab or the 🧱 (not by the Plan Tracker alone), and the 🧱's own reads and writes follow the same check (#270).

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
