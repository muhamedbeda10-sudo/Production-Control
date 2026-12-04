# Navigation

**The shell** (`components/AppNav.tsx`, `.app-side` / `.app-top` in `app/globals.css`) is an enterprise one: a deep slate **sidebar** down the left and a white **top bar** over the page.
**Three levels, one home each** (Beda, 3 Dec 2026, spec #103; the model is `lib/domain/appNav.ts`, tested — the sidebar, the top bar, the phone's bar and drawer and the search all draw it):
- a **section** is an entry of the sidebar and a tab of the phone's bar: Planning · Tracking · Floor · Material · Shifts, and **Administration** for whoever has tools;
- a **page** is named at the start of the top bar (`components/TopPlace.tsx`); pressing the name lists the section's pages. 13 pages: Planning [Orders · Plans · Machine plan · Capacity], Tracking [Plan Tracker · Daily log · Closing · Trace], Floor, Material, Shifts, Administration [Plant · Planning library · Users · Change history];
- a **view** is a screen of one page, on the switch after the name: Daily log [Record · Opening · Entries · Report] (Record and Opening: admins only — the go-live desk, where one person records the whole plant, both lines on one form), Closing [Waiting · Closed], Shifts [Attendance · Machine stops], Plant [Machines · Workers], Planning library [Library · Database], Users [Accounts · AI assistant], and the Floor's 3D Floor and departments (a picker, the departments under their line's name — as are more than three views anywhere).
No address moved and no permission changed: a view is the route it was. A page left with one view an account may open is that view under its own name (a worker of one department gets Floor as "Fabrication Worklist"), and one left with none is not listed.
A new screen joins a page as a view or a control; a new menu entry needs the owner.
The sidebar holds the sections alone — no lists under them: an entry opens its section's main page (Plans; the Plan Tracker; the 3D Floor, or the first department the person records in), the lit one wears a green bar at the sidebar's edge.
The sidebar rests as a narrow strip of icons the page sits beside, and opens over the page to its names while the pointer is on it (after a short pause, so a pointer only crossing it opens nothing), folding back once the pointer leaves or an entry is picked.
A keyboard opens it by tabbing in, a touch screen by a first tap on the strip; Esc or a click outside folds it.
**The top bar is the page's whole head** (Beda, 3 Dec 2026: the page gets the most room): the page's name and views, then the page's own bar (`#top-slot`), then the search (Ctrl+K), the assistant, the inbox and the account. No page draws a title band or a card of controls under it.
A page's one bar of filters and tools (`FilterBar`, `LiftedBar`, and `PageHead`'s buttons — `components/FilterControls.tsx`, `components/LiftedBar.tsx`, `components/ui.tsx`) always moves up into the top bar, at every width; the global search then folds to its icon. On one line beside the name while it fits; when it does not (`data-wrap`), the top bar takes a second row for it — the slot's own width from a laptop (1024px) up, the whole bar's width under the name below it — and `--bar-h` follows the bar's real height, so sticky table heads and the table's fill stay right (`components/TableFill.tsx` measures again when a bar moves).
Below a laptop the sidebar gives way to a **bottom bar** (`.app-bottom`, `lib/domain/navBar.ts` `tabTap`, tested): Planning · Tracking · Floor · Shifts · More. A tab outside its section opens the section's main page; the lit tab opens a sheet of its pages over the bar; More opens the drawer, which lists every section's pages in the sidebar's order. The page keeps room under the bar (`--bottom-h`, part of `--page-fill`). The top bar shows no logo there: the page's name has its place.
The pages show no name of their own (`PageHead` gives the screen reader its `<h1>`), and each page puts its controls in ONE bar: the line switch first, its actions at the end.
The app has no dashboards (the Planning & Production dashboard went with the standard times on 21 Nov 2026): the home page (`/`) opens the first screen the person sees.
The recording screens still work one line at a time.
**Floor** is one page: its picker in the top bar lists the **3D Floor** first (`/floor`, feature 18 — the finished pieces standing in each bay, both lines), then each line's departments; the section opens on the first department the person records in, else on the 3D Floor; an account that sees the 3D Floor keeps the whole picker even with one department of its own, and the page shows for the 3D Floor alone where the worklists are off.
**Material** holds the nesting sheets;
**Planning** carries the way of a plan: the **Orders Registry** (admins; the week's plan is imported there, and inside this app it is the planner's only source of it), the planner's **Plans** (in its frame at `/planner`; a new plan is started from it), the **Machine plan** (`/cutplan`), and **Capacity** (`/capacity`: each stage's day, the bottleneck, orders loaded before promising). The planner's What-if is a step of New plan and its settings (light or dark) are the account menu's, so neither has an entry.
**Tracking** carries the Plan Tracker, the **Daily log** it adds up (its **Report** view is the management's daily production report at `/dashboards/daily`, spec #130 — a screen a key opens, `reports.daily`, `TAB_KEYS`), **Closing** (`/closeout`, feature 7 — what waits to be closed on the ERP; its **Closed** view is the dashboard at `/dashboards/closeout`, seen with it) and **Trace**.
The rule: the sidebar moves between SECTIONS, the name in the top bar between a section's PAGES, the switch after it between a page's VIEWS; a switch inside a page's own bar changes how the same rows are shown (`components/ViewTabs.tsx`).
Every such switch shows icons, each named in its tooltip (`seg-icon`; each `ViewTabs` view names its `icon`).
Two things are not tabs at all: **chat** is the icon in the nav's right cluster, docking down the right of whatever page you are on, the page moved beside it, as the assistant and the inbox do (a glance, not a destination — its bundle is fetched only on first open).
The **Orders Registry** (in Planning) is one entry: every plan is imported there (monthly and weekly — feature 1), and its Monthly | Weekly switch shows the monthly plans' orders or one weekly plan.
Administration also holds Change history (`/admin/history`): the audit log for the admins, with a deleted row's Restore (see [Audit log](features/15-audit-log.md)).
And **Plant Setup** (`/admin/plant`, behind `plant.manage`): the places, work centres and machines, and who works each machine (see [Plant setup](features/20-plant-setup.md)).
The mobile drawer (under 1024px wide) lists every section's pages under the section's name, a section of one page as a row of its own.
On a phone (under 640px) a strip of tabs with icons names only the open tab and shows the others as their icons (the name in the tooltip), so it fits the screen.
On a phone a switch of icons alone in a date bar (the views, the line) keeps its own size instead of stretching across the bar.
On a phone the period shares the views' line, and what ends a date bar (its "as of", its buttons, Excel and PDF) flows with the rest of the bar instead of stacking in a block of its own, so the data starts higher.
On a phone the attendance sheet's figures of the day are one row that slides sideways, the section shares its line with the view switch and the search with the bar's icons.
Under 380px the bar has no room for the search's magnifier: it is the drawer's first row there.
The AI assistant's head carries its tools in the middle as coloured tiles, each in a tone of its own (`FloatHead`'s `center`, `HeadBtn`'s `tone`, `.ai-tool` in `app/globals.css`), with Expand and Close at its end; its name is read to a screen reader only, so the tiles have the room.
Which tiles show, and in what order, is the owner's call for the whole plant on AI settings → General → Tools on the assistant's head (`lib/domain/aiHeadTools.ts`, tested; kept as `Settings.aiHeadTools`, saved by `saveAiHeadTools` in `app/admin/ai/actions.ts`).
The default order is New chat, Chats, Saved reports, Tables, Playbook, Automations, Memory, AI settings; a person still sees only the tiles open to them.
Chats cannot be hidden: it is the only way to an earlier chat in a docked window and on a phone.
A head left with no tile for someone (the chat closed to them, their other tiles hidden) shows its name again.
The tiles arrive one after another when the window opens, lift under the pointer, and the open one wears a ring that breathes; none of it moves under reduced motion or on a touch screen.
In a narrow window (docked, or a phone) the head's logo goes too and the tiles share the width left of Expand and Close, on the one line.
A list shown as cards gathers the row's Actions at the card's foot.

**Search from anywhere** (`components/GlobalSearch.tsx`, `lib/domain/globalSearch.ts`, tested).
The magnifier in the bar, or Ctrl+K (⌘K on a Mac), opens one box on any screen.
It can sit on the AI ring too (its Search tile, `app:search` — see [AI assistant](features/12-ai-assistant.md)).
A few letters of an MO, a code (BOM), an SOI or a customer list the registry's orders that hold them (`GET /api/search`, read by `lib/server/globalSearch.ts`: both lines, the closest match and open orders first) and their codes with how many orders carry each; a page's name lists the pages this account's bar, drawer and tools menu carry.
An order or a code opens on its line's Plan Tracker, every filter off and the sheet searched for it (the closed orders too for a closed order, or a code with none open); an account that does not see that tracker gets the trace.
A few letters of a material's code, or words of its name, list the materials the Material tab's entries took: one opens on the Material tab searched for it, only for an account that sees it.
The other screens a result can open on (Trace, Material) are the icons at the end of its line, and Ctrl+Enter takes the first; the keys are said under the list.

**An order's, a code's or a sales order's link** (`orderHref` and `orderLanding` in `lib/domain/links.ts`, `app/tracker/find`, `components/TrackerFind.tsx`, tested; drawn by `OrderLink` in `components/ui.tsx`, and by `Soi` with `link`).
An MO, a code (BOM) or an SOI clicked on any screen but the Plan Tracker opens on its line's Plan Tracker, the monthly sheet, every saved filter off and the sheet searched for it: the weekly plan, the home page's plan and at-risk lists, the LV planning lists, the Orders Registry, Material, the fabrication analytics and the links under the assistant's answers.
The logs link all three: the **Daily log**'s BOM, MO and SOI on every row, whatever days it shows; the **Material log**'s MO, BOM and SOI; and **Change history**'s About column, for a row about an order (`AuditLine.order`).
An SOI opens on the line the link named when it has orders there, else on its first order's (`?soi=`); with no order of it, the tracker's search says so.
Only the Plan Tracker's own links (an MO, a code, the row menu's **Open trace**) open the Trace, and so do the links inside a trace.
The link lands on `/tracker/find?mo=` (or `?bom=`, `?soi=`), which reads the order's own line and whether the closed orders are needed (a closed order, or a code with none open), sets the tracker's search in the browser and opens the tracker in its place, so Back returns to the screen the link was on.
What the tracker has no row of (an MO only in the log, a code of no order) still opens on its trace, and so does every such link for an account that does not see the tracker.
Opened with nothing typed, the search offers the last six results opened from it, kept in the browser per account.
The Material tab does not keep a search its address named (`?q=`) as the place it reopens on.
The arrows walk the list and Enter opens the line.
An order's customer is matched and shown only for an account that sees the Plan Tracker or the Orders Registry.

**Product lines (Transformers / LV Panels).** There is no line switch in the top bar.
A screen whose rows depend on the line (Planning, the Plan Tracker, the Daily log, the Orders Registry) carries a **Transformers | LV Panels** switch first in its filter bar (`components/LineSwitch.tsx`); the worklists carry none — the Floor page's picker in the top bar lists each line's departments, and its links name the line.
The switch shows each line as an icon (a transformer tank with its three bushings, an LV cabinet with a bolt on its door; the dashboard's All is a factory), its name in the tooltip (`LINE_ICON` in `components/icons.tsx`).
The two icons of one switch never share an outline, so they read apart without the tooltip: the Plan Tracker's Monthly | Weekly switch is a calendar page beside a one-week strip (`PLAN_VIEW_ICON`), and the weekly plan keeps that strip in the menu and the assistant's ring.
And the line is part of the address (`?line=LV`): the proxy copies it into a request header that `getActiveLine` (`lib/server/line.ts`) reads, so the page's loaders and every server action posted from the page agree on it.
With no line in the address a screen opens on the person's own line (`defaultLineOf`, `lib/domain/permissions.ts`):
LV Panels for someone who records only on the panels, Transformers for everyone else.
A screen with the switch reopens on the line it was left on (`keepLine` on `components/RememberLastVisit.tsx`, `lineMemory` in `lib/domain/lastVisit.ts`, tested): the Plan Tracker, the Daily log and the Orders Registry each remember their own, in the browser.
Coming back to one of them from a screen that carries no line (the dashboard, Material) opens the line it was on; a link that names a line still opens that line.
The Plan Tracker remembers its view with it: left on the weekly plan it reopens on the weekly plan, on the week that was picked — or on this week's, when this week's was the one on screen.
A link that searches the tracker for an order names the monthly sheet outright (`view=monthly`, `trackerHref`), so it lands on the sheet whatever the tab was left on.
A screen that belongs to one line always shows it (`PINNED_LINE`, which the proxy applies): the weekly import and Fabrication are the transformers', Punching and Bending the panels'.
A trace opens on its order's own line.

**Users and screens** (`lib/domain/accessAreas.ts`, `lib/domain/tabs.ts`, `lib/domain/permissions.ts`, tested).
The owner keeps accounts on Users & Permissions: each has the permission keys it holds and the screens it sees, ticked on the account itself.
**There are no roles**: every account is edited on its own, and its own row keeps its whole access, so every check reads one person.
The roles the app once had were removed with their table (migration `20261118160000_drop_roles`; the accounts kept exactly the access they had); their past lines stay readable on Change history.
An account's form lays its access out **area by area** (`ACCESS_AREAS`): a card per part of the app — Plan Tracker — Transformers, Plan Tracker — LV Panels, Floor, Daily log & Shifts, Material, Close-out, Dashboards & general, Admin tools — with what the person **sees** there (the screens) beside what they **can change** there (the keys), then the notifications.
Every screen and every key the page keeps sits in exactly one card (tested), so a save never drops one.
**Copy from** starts an account from another's rights and screens; nothing stays linked between the two.
The accounts table shows each one's standing (Owner, Admin), how many rights it holds and how many screens it sees.
The panels' Painting worklist is a screen of its own (`?line=LV` on the shared route); Welding and Shot Blast are the transformers' alone (a panel is not welded).
**Each line's Plan Tracker is a screen of its own** on the one route (`tracker`, and `TRACKER_LV_TAB` on `?line=LV`): the page guards the line on screen (`guardTab("/tracker", line)`), the line switch leaves out a line whose tracker is off, the bar's Plan Tracker link opens the line the account sees, and someone sent away from a hidden one lands on the other with its line named in the address (`firstVisiblePath`).
Parts of the Plan Tracker are switched off like screens, each on its own and each line apart (read with `trackerPartsSeen(hidden, line)`): the transformers' Close-out column, their Delivered column and their 🧱 material with its filter (`TRACKER_CLOSEOUT_TAB`, `TRACKER_DELIVERED_TAB`, `TRACKER_MATERIAL_TAB`); the panels' Close-out column (`TRACKER_LV_CLOSEOUT_TAB`) — their sheet has no Delivered column.
Whoever has one off reads the monthly, weekly and LV sheets without it, and the page does not read it for them (`app/tracker/page.tsx`).
**An order's quantity and its priority flag follow the order's own line** (`linePermKey(line, "qty" | "priority")`): `tracker.qty` and `tracker.priority` for a transformer, `lv.qty` and `lv.priority` for a panel — set from the order's menu on the LV Plan Tracker, the Orders Registry's held-back quantities and the assistant alike.
When the lines were set apart (migration `20261118150000_lv_tracker_access`) every account kept what it had: a tracker screen or column hidden stayed hidden on both lines, and a holder of the shared key got the panels' key too.
An open page redraws its bar when the owner changes its account's access (`components/AccessRefresh.tsx`), with no reload by hand.

**Meter boxes part by part** (`lib/domain/meterBox.ts`, tested).
A Double (product DMB…) or Single (SMB…) meter box of the meter boxes' plan is eight parts — Box assy, Main doors, Bottom cover assy, Inner top / bottom door assy, Hinge cover, Door glass holder, Insulation cover — each punched, bent and painted on its own under its own ledger item code (`MB-BOX` … `MB-INS`; the transformers' monobloc box stays `MB`).
A box takes one of each, but three hinge covers and two door glass holders, Double and Single alike (`MB_PART_PER_BOX`, `partPerBox`).
A part is counted in its own pieces: its order is the boxes times what one box takes (`MbPartState.state.required`, `lvUnitRequired`), so a hinge cover's row on 2000 boxes is for 6000, and it wears ×3 beside its name (`components/PartPerBoxTag.tsx`, `mbPartNameCounted` on the worklists, the machine cards and the peek, `lvItemLabelCounted` on the Floor pages).
A whole-box row counts for as many pieces of each part as one box takes, and the box stands at the whole boxes its slowest part's pieces make (`mbBoxState`, `lvUnitCaps`, `mbBoxesClosed`, `lvBoxTotalFromItems`, `lvLedgerKeys`' `times`).
The rows recorded on the two parts while they were counted one a box were sets: each was multiplied by 3 or 2, its note keeping the figure it was recorded as (migration `20261119045400_meter_box_parts_per_box`).
The box stands where its slowest part does and is delivered whole (`PNL`, Delivered).
A `PNL` row on such an order is the whole box — every part at once — so what was recorded before the split counts for each part, and the tracker's box row and a merged BOM row still record that way.
The tracker opens a box (DM ×8 / SM ×8) into its parts, the stage worklists list each part, the chain guard (`lvUnitChainError`, `lvUnitViolation`, read through `lib/server/lvUnit.ts`) judges each part and the box, and the panels' output and hours count a box's worth of a part as an eighth of a box — a hinge cover a third of that, a door glass holder half (`lvUnitQty`).
The planner can set an order Double, Single or one piece from the tracker's right-click menu (`MasterOrder.mbKind`); an order whose parts carry records cannot go back to one piece.
**The press** (`MB_PRESS_PARTS`, `LV_PRESS` in `lib/domain/lv.ts`): the Box assy and the Bottom cover assy are pressed after their punch, so punching is two steps on them — the punch, then the press — and their chain reads bent ≤ pressed ≤ punched ≤ order.
Their state carries both figures (`LvState.punched` the punched, `punch` the pressed — what bending can take), and on the tracker they carry a figure in Punch and one in the Press column beside it, each typed on its own under the punching key (`lv.punching`); every other row is hatched in Press.
The two halves are drawn as two boxes of their own (`.stage-split`, `.stage-half` in `app/globals.css`): each step's name on a head strip in the table head's colours, its figure under it — a 0 while there is none — and a firm rule between them, so a total is never typed into the wrong step.
The pair sits in one frame of its own in the cell (`.stage-split-grid`, in the page's accent colour), on the tracker and on the trace.
The press is a `Pressing` row on the part in the ledger — never on a whole box, a panel or another part (`pressRefusal`); a whole-box Punching row punches and presses (`lvStageCaps`, `lvStageChainError`).
The Punching worklist lists such a part twice, its punch and its press (`LvWorklistRow.step`); the press is typed on the tracker, by the assistant (`record_lv_totals`, stage Pressing) or corrected on the Daily log.
On the figures of what was made such a part counts at punching once it is pressed (`lvCountedStage`): the panels' KPIs, stage table, productivity and earned hours.
The Punching rows recorded on the two parts before the press was its own step each got a Pressing twin of the same day and quantity (source `split`, migration `20261116051000_meter_box_press`), so no figure moved.
A **USS panel** of the panels' plan is made the same way, of two parts — `USS-SKID` and `USS-CASE` (`USS_PARTS`, `partsOf("U")`), each half a panel on the output and hours; an LSS panel stays one piece.

**Excel and PDF of any table.** Every filter bar ends with two small icons (`components/TableExport.tsx`):
Excel writes the tables drawn after that bar — up to the next bar that has its own — as the screen shows them: their filters, folded runs and the columns hidden from the table head's chooser, one sheet a table in the house style (`screenSheet` in `lib/domain/screenExport.ts`, over `tableSheetRows`: figures as numbers, codes as text).
A table whose head has bands — a first-row cell over several columns, as the Plan Tracker's components over their stages — goes on the sheet as it prints: a row of bands over the heads, each merged across its columns (a component's or a product's in its colour), each column's own name under its band, every value centred (`lib/domain/sheetBands.ts`).
PDF is the page's own print, saved as PDF from the print dialog.
A table opts out with `data-no-export`; a bar with no table after it shows no icons.
A page whose sheet carries more than its screen (Material used: an entry's every line) hands its own rows to the Excel icon (`FilterBar` `exportRows`).
