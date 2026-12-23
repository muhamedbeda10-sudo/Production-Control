# Navigation

The app is **five pages and a Setup button** (ADR 0130; the model is `lib/domain/appNav.ts`, tested: the top bar, the phone's bar and the search all draw it).

| Page | Address | Answers | Its views |
| --- | --- | --- | --- |
| **Today** | `/today` | What is left to do on the day, where the work is waiting, what is late | |
| **Orders** | `/orders` | Every open order by the station it waits at | Grouped by station, BoM, week or due day (`?by=`); Weekly plan `?view=week`, Delay record `?view=delays` (ADR 0132) |
| **Records** | `/records` | The papers of the day and the rows to check | Attendance `?view=attendance`, Stops `?view=stops` |
| **Handover** | `/handover` | From painted, to Area 2, to closed on the ERP | `?step=logged`, `?step=closed`, `?step=mtr` (the MTR's own rows and pulls) |
| **Report** | `/reports/<slug>` | What to check before the report goes out, and the report as Excel opens it | Data quality `/reports/checks` |

**One order** is `/trace?mo=` (or `?bom=`): it lights Orders. **Setup** (the button at the end of the bar): Parts maps, Factory settings, Forms, Users, Change history, then the account (photo, light or dark, sign out). A new page or view needs the owner.

**The top bar** (`components/AppNav.tsx`) holds what the whole app shares and nothing else: the pages with their counts of the day (late orders, missing papers, rows to log: `components/flow/TopCounts.tsx`), the day and the shift (`components/flow/DayBar.tsx`, drawn by the page into `#top-slot`), the search and Setup. A page's title, views, filters and actions stand in the page (`PageBar`, `PageActions` in `components/PageBar.tsx`; `PageHead`). Under 1024 px the five pages are a bar at the foot, and the day stays on top; the shift moves to the head of the page on a phone.

**The pages being built anew** (ADR 0134) stand under `/new` beside these, with the same rights, day, shift and line: `app/new/`, `components/new/` (`Frame` = the shell, `DayShift`, `LineSwitch`), which of them are made is `lib/domain/newPages.ts`. Setup has the one link to them.

**What travels in the address:** the day (`?day=`), the shift (`?shift=`), a period where a page reads one (`lib/domain/filterCarry.ts`, `dayHref`), the line (`?line=`), and every filter (`lib/domain/filterAddress.ts`). Nothing opens over a page that should have an address: details of a row are a side panel beside the list, a question or an edit form is a dialog (`docs/design-system.md`).

**The screens that left** (Dashboard, Plan Tracker, Log, Shifts, Closing, Closed dashboard) open their new place with the same day, line and search: `redirects()` in `next.config.ts`, `tests/redirects.test.ts`. `/shifts` stays only as the name of a right (Attendance and Stops), so an account's ticked screens keep their meaning.

**Search from anywhere** (`components/GlobalSearch.tsx`, `lib/domain/globalSearch.ts`, tested). Ctrl+K opens one box on any page: a few letters of an MO, a code (BoM), an SOI or a customer list the orders that hold them (`GET /api/search`), and the pages by their new and old names. An order opens on its line's Orders, searched for it; Ctrl+Enter opens its own page. With nothing typed it offers the last six results opened.

**An order's, a code's or a sales order's link** (`orderHref`, `orderLanding` in `lib/domain/links.ts`, `app/orders/find`, tested; drawn by `OrderLink` in `components/ui.tsx`) lands on `/orders/find?mo=` (or `?bom=`, `?soi=`), which reads the order's own line and whether closed orders are needed, sets the search and opens Orders in its place. What Orders has no row of (an MO only in the papers) opens on its own page.

**Product lines (TR / LV / MB, ADR 0026).** A page whose rows depend on the line carries the line switch first in its filters; a page that only narrows its rows by line has an All choice too. The line is in the address (`?line=LV`): the proxy copies it into a request header that `getActiveLine` (`lib/server/line.ts`) reads, so the page's loaders and its actions agree. With no line named, Orders opens on the person's own (`defaultLineOf`); its views that read no line carry the one left as `?on=`, so the way back opens it.

**Users and screens** (`lib/domain/accessAreas.ts`, `lib/domain/tabs.ts`, `lib/domain/permissions.ts`, tested). Each account has the keys it holds and the screens it sees, ticked on the account itself: there are no roles. The form is a card per part of the app (`ACCESS_AREAS`), and every screen and key sits in exactly one. The screens' ids are the ones the accounts were ticked with (`tracker`, `log`, `shifts`, `closeout`…); only their names and addresses follow the five pages.

**Meter boxes part by part** (`lib/domain/meterBox.ts`, tested).
A Double (product DMB…) or Single (SMB…) meter box of the meter boxes' plan is eight parts — Box assy, Main doors, Bottom cover assy, Inner top / bottom door assy, Hinge cover, Door glass holder, Insulation cover — each punched, bent and painted on its own under its own ledger item code (`MB-BOX` … `MB-INS`; the transformers' monobloc box stays `MB`).
A box takes one of each, but three hinge covers and two door glass holders; a Single box takes one door glass holder (`lib/domain/rules/meterBoxPieces.ts`).
A part is counted in its own pieces: its order is the boxes times what one box takes (`MbPartState.state.required`), so a hinge cover's row on 2000 boxes is for 6000, and it wears ×3 beside its name (`components/PartPerBoxTag.tsx`).
A whole-box row counts for as many pieces of each part as one box takes, and the box stands at the whole boxes its slowest part's pieces make; the engine counts it (`lib/tracking/engine/`).
The rows recorded on the two parts while they were counted one a box were sets: each was multiplied by 3 or 2, its note keeping the figure it was recorded as (migration `20261119045400_meter_box_parts_per_box`).
The box stands where its slowest part does and is delivered whole (`PNL`, Delivered).
A `PNL` row on such an order is the whole box — every part at once — so what was recorded before the split counts for each part, and the tracker's box row and a merged BOM row still record that way.
The tracker opens a box (DM ×8 / SM ×8) into its parts, and the panels' output and hours count a box's worth of a part as an eighth of a box — a hinge cover a third of that, a door glass holder half.
The planner can set an order Double, Single or one piece from the tracker's right-click menu (`mbKind`); an order whose parts carry records cannot go back to one piece.
**The press** (`LV_PRESS` in `lib/domain/lv.ts`): the Box assy and the Bottom cover assy are pressed after their punch, so punching is two steps on them — the punch, then the press — and their chain reads bent ≤ pressed ≤ punched ≤ order.
Their state carries both figures (`LvState.punched` the punched, `punch` the pressed — what bending can take), and on the tracker they carry a figure in Punch and one in the Press column beside it; every other row is hatched in Press.
The two halves are drawn as two boxes of their own (`.stage-split`, `.stage-half` in `app/(now)/globals.css`): each step's name on a head strip in the table head's colours, its figure under it — a 0 while there is none — and a firm rule between them, so a total is never typed into the wrong step.
The pair sits in one frame of its own in the cell (`.stage-split-grid`, in the page's accent colour), on the tracker and on the trace.
The press is a `Pressing` row on the part in the ledger — never on a whole box, a panel or another part; a whole-box Punching row punches and presses.
The Punching rows recorded on the two parts before the press was its own step each got a Pressing twin of the same day and quantity (source `split`, migration `20261116051000_meter_box_press`), so no figure moved.
A **USS panel** of the panels' plan is made the same way, of two parts — `USS-SKID` and `USS-CASE` (`USS_PARTS`), each half a panel on the output and hours; an LSS panel stays one piece.

**Excel and PDF of any table.** Every filter bar ends with two small icons (`components/TableExport.tsx`):
Excel writes the tables drawn after that bar — up to the next bar that has its own — as the screen shows them: their filters, folded runs and the columns hidden from the table head's chooser, one sheet a table in the house style (`screenSheet` in `lib/domain/screenExport.ts`, over `tableSheetRows`: figures as numbers, codes as text).
A table whose head has bands — a first-row cell over several columns, as the Plan Tracker's components over their stages — goes on the sheet as it prints: a row of bands over the heads, each merged across its columns (a component's or a product's in its colour), each column's own name under its band, every value centred (`lib/domain/sheetBands.ts`).
PDF is the page's own print, saved as PDF from the print dialog.
A table opts out with `data-no-export`; a bar with no table after it shows no icons.
A page whose sheet carries more than its screen hands its own rows to the Excel icon (`FilterBar` `exportRows`).
