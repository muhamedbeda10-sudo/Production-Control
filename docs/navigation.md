# Navigation

The app is **four pages and a Setup button** (ADR 0130, 0141; the model is `lib/domain/appNav.ts`, tested: the menu at the side, the phone's bar and the search all draw it).

| Page | Address | Answers | Its views |
| --- | --- | --- | --- |
| **Today** | `/today` | Is each line on its plan, and what to do now | The factory `/today`; Machines `?view=machines` (`&shift=`, `&open=`); What was recorded `/records?view=rows`, inside it To answer `/records`, By paper `?view=papers`, On no order `/today?view=outside` over a day, a week or a month (`&span=`, `&kind=`), Attendance `?view=attendance` and Machine stops `?view=stops` |
| **Orders** | `/orders` | Which late order to ask for first, and of whom | Late (`&ask=` the station, `&type=`, `&open=`); at its foot Asked for `?view=asked` (what the departments were asked for, `&show=ended`) and Delay record `?view=delays`; Worked on `?view=now` (the day and the shift); Finished `?view=finished`; All orders `?view=order` (`&by=bom`, week, due day), inside it By station `?view=station` (`&at=`); To hand over `?view=handover` (`&step=tolog`, `logged`, `closed`, `mtr`) |
| **Plans** | `/plans` | How far has each BoM of the plan got, will the month finish, and what changed in it | The plan (`?line=`, `&month=`, `&open=` the BoMs unfolded, `&orders=1` all of them), inside it Every plan `?view=all` (`&month=`, `&plan=`); Will it finish `?view=month` (`&of=` the line of the types; an old `/plans?of=` opens it too); The week `?view=week` (`&plan=`); Month against month `?view=months`; Machines `?view=machines` (`&on=` the machines picked, `&all=1` the jobs after the days shown, `&went=` an approved day beside its papers); Compare with a list `?view=compare`, a button of the strip |
| **Report** | `/reports/<slug>` | What to check before the report goes out, and the report as Excel opens it | On the screen the Daily Report, CT Meter Box, Machine Logs and Sources; the pages that repeat a page of the app are in the Excel file alone (`show: "excel"`), a figure of theirs opens the app's own (`hrefOf`). Data quality `/reports/checks` |

**What one question splits into stands inside its view** (#1400): `SubViews` in the second line (`OrdersInside`, `RowsInside`), the row of views holding one for each question; every address is what it was.

**A drawing first, the table behind it** (#1400): a list opens on its picture, Drawing / Table at the end of its question, the choice kept for each list (`DrawnFirst`; All rows by its address and a cookie, `RowsOrTree`).

**One chain, both ways** (#1400): a plan opens its orders at each station; a station its orders; an order its plan, its station and its tree; a part its papers; a paper its rows, its machine's day and its BoM. A page or a panel that names one of these links it (`lib/domain/links.ts`).

**Records is inside Today** (ADR 0141): `/records` and its views keep their address and their right and light Today; `/records?view=machines` and `outside` are sent on to Today. An account that sees only one of the two opens on the one it sees.

**One order** is `/trace?mo=` (or `?bom=`): it lights Orders and opens on its tree (`as=table` the same figures as a table; `as=tree` in a link opens the side panel on the tree, #1398). The day by BoM is `/records?view=rows&as=bom`. **Setup** (the last entry of the menu, the account under it; one button on a phone): Parts maps, Factory settings, Forms, Users, Change history, then the account (light or dark, install the app, sign out here or on every device). A new page or view needs the owner.

**The menu at the side** (ADR 0140, `components/pages/Frame.tsx` over Hadi's `AppShell`) holds what the whole app shares and nothing else: the pages with their counts of the day (late orders, missing papers: `components/pages/NewCounts.tsx`), the day (`components/pages/DayPick.tsx`) at the head of the page's first line, the search in its corner, and Setup. A phone opens on the assistant alone (below); on a narrow window of a computer the four pages are a bar at the foot, and the day stays on top.

**The top of every page and view is one strip** (ADR 0147, `components/pages/strip/Strip.tsx`): first line the day, the views, the page's buttons, Print, Excel; second line only what narrows the page: the line, the shift where the page counts by it, the BoM, the page's filters, Clear, the search at the end.

**The round menu** (#1331, `components/pages/Ring.tsx` over Hadi's `ActionRing`): the mouse's wheel, Ctrl and ".", a finger resting on a row, or its button beside Setup. A page gives its own rows' actions with `useRowRing` (`components/pages/rowRing.ts`): the machines of Today, the recorded rows; a row with an order's link gets the order's. Every action has its place on a page too.

**Macros** (#1367, in the round menu and in the search): one press that does several steps. A step opens a page as its address sets it up, its day counted back from the newest one, and may take a report's Excel file; several steps go one after the other under a bar with Next and Back. Three ready ones stand on each page (`readyMacros`), the person's own beside them: New macro goes along from page to page, My macros renames, changes and removes. The list is on the account (`UserPref`, `macros`), one for the person and the assistant: the shape, the pages and the one check in `lib/domain/macros.ts`, the writes in `lib/server/macros.ts` (one macro at a time; the way back is keeping the older one again), the API's `get_macros` and `propose_macro`. A macro saves and deletes no record. A kind of step this version does not know is kept and passed over with a word. An address word or a page that is renamed is renamed in `MACRO_PAGES` and in the ready ones too.

**The assistant** (ADR 0142, `components/pages/assistant/`) opens from the corner, after the search, beside whatever page is on screen; up to 1279 px it lies over the page. It is there once its relay is set. Its cost of the month and its limit are a table of Setup's Factory settings, `/admin/library?table=assistant`, with what it keeps of the person.

**On a phone** (#1375, `lib/domain/phone.ts`) the app is `/ask` alone, the assistant over the whole screen, and no page opens from it; a tablet, and a phone asked for the desktop site, get the pages. While the relay is not set a phone gets the pages as before.

**What travels in the address:** the day (`?day=`), the shift (`?shift=`), a period where a page reads one (`lib/domain/filterCarry.ts`, `dayHref`), the line (`?line=`), and every filter (`lib/domain/filterAddress.ts`). Nothing opens over a page that should have an address: details of a row are a side panel beside the list, a question or an edit form is a dialog (`docs/design-system.md`).

**What is pressed opens beside the page** (ADR 0145, `lib/domain/panel.ts`, `components/pages/panel/`): `?look=<its address>` beside the page's own words. Back closes it; the arrows go over the list it was pressed in; Open full page goes to its own address. It stands still while the page scrolls beside it (#1379). Whole screen up to 900 px.

**The screens that left** (Dashboard, Plan Tracker, Log, Shifts, Closing, Closed dashboard, Handover) and the `/new` addresses of releases 81 to 83 open their new place with the same day, line and search: `redirects()` in `next.config.ts`, `tests/redirects.test.ts`. `/shifts` stays only as the name of a right (Attendance and Stops), so an account's ticked screens keep their meaning.

**Search from anywhere** (`lib/domain/globalSearch.ts`, tested; the box is Hadi's). Ctrl+K opens one box on any page: a few letters of an MO, a code (BoM), an SOI or a customer list the orders that hold them (`GET /api/search`), and the pages by their new and old names. Enter opens it in Orders, on its own line.

**An order's, a code's or a sales order's link** (`orderHref`, `orderLanding` in `lib/domain/links.ts`, `app/(app)/orders/find`, tested) lands on `/orders/find?mo=` (or `?bom=`, `?soi=`), which reads the order's own line and whether closed orders are needed, sets the search and opens Orders in its place. What Orders has no row of (an MO only in the papers) opens on its own page.

**Product lines (TR / LV / MB, ADR 0026).** A page whose rows depend on the line carries the line switch first in its filters; a page that only narrows its rows by line has an All choice too. The line is in the address (`?line=LV`): the proxy copies it into a request header that `getActiveLine` (`lib/server/line.ts`) reads, so the page's loaders and its actions agree. With no line named, Orders opens on every line the person sees and its other lists on the person's own (`defaultLineOf`); its views that read no line carry the one left as `?on=`, so the way back opens it.

**Users and screens** (`lib/domain/accessAreas.ts`, `lib/domain/tabs.ts`, `lib/domain/permissions.ts`, tested). Each account has the keys it holds and the screens it sees, ticked on the account itself: there are no roles. The form is a card per part of the app (`ACCESS_AREAS`), and every screen and key sits in exactly one. The screens' ids are the ones the accounts were ticked with (`tracker`, `log`, `shifts`, `closeout`…); only their names and addresses follow the pages.

**Meter boxes part by part** (`lib/domain/meterBox.ts`, tested).
A Double (product DMB…) or Single (SMB…) meter box of the meter boxes' plan is eight parts — Box assy, Main doors, Bottom cover assy, Inner top / bottom door assy, Hinge cover, Door glass holder, Insulation cover — each punched, bent and painted on its own under its own ledger item code (`MB-BOX` … `MB-INS`; the transformers' monobloc box stays `MB`).
A box takes one of each, but three hinge covers and two door glass holders; a Single box takes one door glass holder (`lib/domain/rules/meterBoxPieces.ts`).
A part is counted in its own pieces: its order is the boxes times what one box takes (`MbPartState.state.required`), so a hinge cover's row on 2000 boxes is for 6000.
A whole-box row counts for as many pieces of each part as one box takes, and the box stands at the whole boxes its slowest part's pieces make; the engine counts it (`lib/tracking/engine/`).
The box stands where its slowest part does and is delivered whole (`PNL`, Delivered).
A `PNL` row on such an order is the whole box — every part at once — so what was recorded before the split counts for each part.
The panels' output and hours count a box's worth of a part as an eighth of a box — a hinge cover a third of that, a door glass holder half.
**The press** (`LV_PRESS` in `lib/domain/lv.ts`): the Box assy and the Bottom cover assy are pressed after their punch, so punching is two steps on them — the punch, then the press — and their chain reads bent ≤ pressed ≤ punched ≤ order.
Their state carries both figures (`LvState.punched` the punched, `punch` the pressed — what bending can take).
The press is a `Pressing` row on the part in the ledger — never on a whole box, a panel or another part; a whole-box Punching row punches and presses.
A **USS panel** of the panels' plan is made the same way, of two parts — `USS-SKID` and `USS-CASE` (`USS_PARTS`), each half a panel on the output and hours; an LSS panel stays one piece.

**Excel and PDF.** Excel, last on the strip, writes the table's rows as the page has filtered them, in the app's one Excel theme (`components/downloadXlsx.ts`, `lib/excel/workbook.ts`); the Weekly plan's sheet keeps its bands. PDF is the page printed: a printed page draws its whole table (`components/pages/usePrinting.ts`).
