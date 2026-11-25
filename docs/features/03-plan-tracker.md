# Plan Tracker

**Plan Tracker** (`/tracker`) — one row per BOM (MOs merged), per-item stages and Achievement % (completion = MIN over the needed components' final stage).
**Neither Plan Tracker records anything: both only read.** Every transformer stage — Fab, Weld, SHB, Paint and Delivered — is recorded on its own Floor page (Floor → Fabrication, Welding, Shot Blast, Painting, Delivered), each behind its department's key; every cell says where it is recorded, and the actions refuse a total sent from the tracker (`floorOnlyRefusal`). The transformers' "Read a photo" moved to their Floor pages, each department's own.
**Hide finished** (the eye beside the Dept filter) leaves out the orders done in full at the picked departments — every component the order needs through each of them, its outsourced share left out, the core frame never asked to be painted; with no department picked, the orders finished in full (painted, the core shot blasted). It is `masterDoneAt` in `lib/domain/trackerSummary.ts`, and it is one more filter kept while the tab is open.
The panels' sheet carries the same **Dept filter** (Punch — with its Press — Bend, Paint, and Closed as one more pick; `lvStagesOf`) and the same **Hide finished**: an order through every picked stage in full — a meter box as far as its slowest part — or, with none picked, painted in full (`lvDoneAt`).
**The LV Plan Tracker likewise only reads.** Every panel stage is recorded on its own Floor page — Floor → LV Punching (with a pressed part's Press), LV Bending, LV Painting — each behind its key (`lv.punching`, `lv.bending`, `lv.painting`); every cell says where it is recorded, and the actions refuse a total sent from the tracker (`lvFloorOnlyRefusal`). Its "Read a photo" moved to the panels' Floor pages, each stage's own.
Fabrication is recorded on its Floor page as well (Floor → Fabrication, the lines the weekly plan asks of it by today — see [Daily worklists](04-daily-worklists.md)): the same figure, whichever screen it is typed on.
Weld, SHB and Paint only read on the transformers' tracker, each cell saying where it is recorded: every department after the first records on its **Floor page**, on the lines the department before handed over (see [Daily worklists](04-daily-worklists.md)).
The actions refuse such a total typed on the tracker (`floorOnlyRefusal`, `lvFloorOnlyRefusal`); the Floor sends the same total behind the same department key (`source` "floor"), and the assistant records a later department the Floor's way.
A cell takes the NEW total; the difference lands in today's Daily log on the MO, a lower total is a correction (on a closing the order's own rows are lowered, `takeBackRecorded`).
A merged row's total fills what the **weekly plans** still ask of each MO first — the **oldest weekly plan first**, then the newer ones, each in the fill order (a plan listing an order again asks for the same pieces, not more) — then the rest up to each MO's room (`spreadWeeksFirst`, `getWeekPlansAsking`, `trackerWeekNeed`) — the cell previews which MO takes what.
The panels' tracker records punching and bending the same way, each on its own key (`recordLvTotal`, `recordLvGroupTotal`).
The panels' Plan Tracker is a screen of its own, switched on and off apart from the transformers' (see [Navigation](../navigation.md)); it has no Delivered column.
An LV order's menu (right-click) flags it as priority (`lv.priority` — a priority order comes first on the panels' Floor pages and carries a star beside its MO) behind the panels' own key; a merged code's menu flags all its open orders. Its Required quantity (`lv.qty`) is changed in **Edit order** — from the menu, or a click on the Required figure.
A panel is punched, bent and painted: **the panels' welding stage left the app** — its column, its Floor page, its key (`lv.welding`), its shift-log department and its records (migration `20261118120000_drop_lv_welding`), and the chain reads delivered ≤ painted ≤ bent ≤ punched ≤ order.
The panels' sheet has a **Press** column right after Punch: only a meter box's Box assy and Bottom cover assy are pressed after their punch, and their pressed figure reads there, recorded on Floor → LV Punching (`LV_PRESS`; the rule is under **Meter boxes part by part** in `docs/navigation.md`). Every other row — a panel, a whole box, a merged code and every part that is not pressed — shows its Press cell hatched (`.na-cell`).
**What belongs together is framed** on both sheets (the Cascade, `casc-head` / `casc-row` in `app/globals.css` — the same look as every grouped table, see `docs/layout.md`): an opened BOM is framed in the brand colour with its MOs tinted under it, and on the panels' sheet an order opened into its parts is framed again, a few pixels in, in the info colour with its parts tinted (`row-frame`, `part-row`) — on its own or inside its BOM's frame.
The weekly view frames the same way: a project opened into its MOs sits with them in one frame in the brand colour, its MOs tinted (the same Cascade).
The transformers' sheet has no rows under an MO (its components are columns), so there the frame is the BOM's.
The weekly view reads only.
On the weekly view the **core frame has no finishing column**: it is never painted, so its columns are Req, Fab, Weld, SHB and Dlvd, and it is finished by its shot blast (`weeklyStagesFor` in `lib/domain/weeklyPlanView.ts`).
With only Painting picked in the Dept filter, the core frame shows its SHB column in its place.
**Hide finished** on the weekly view leaves out what the measured stage has finished (`filterWeeklyDays`): the rows it finished, and in the rows left the components it finished (`weeklyCellDone`) — their cells read blank, and a component no row of the day still owes loses its columns.
A project opened into its MOs hides its finished MOs the same way, and the day's totals, the component cards and each row's Done and monthly plan count only what is left on show.
It opens on **this week's plan** — the plan of the week today falls in (`currentPlanNo` in `lib/domain/findPlan.ts`: the latest plan that has begun, the one that begins soonest before any has); next week's plan, imported early, is picked from the Week list ("latest") until its own week begins.
The home dashboard's TR plan, the fabrication board and the assistant's weekly sheet read the same plan when none is named.
The order settings (specs, hold, priority, components, plan qty, close) stay on the tracker.
An urgent order and an order on hold carry an icon beside their code (`RowMark` in `components/TrackerColumns.tsx`: a lightning, a pause), on the transformers' sheet and the panels' alike; the hold's reason, who held it and since when are the icon's tooltip, and a merged BOM row shows how many of its orders carry each.
**Nothing is recorded on an order on hold until it is released** (`holdRefusal` in `lib/domain/hold.ts`), on the transformers and the panels alike.
Its stage cells do not open on either tracker, and a worklist or machine card's record is refused with the same sentence (`recordOutput`, `recordTrackerTotal`, `recordLvTotal`).
A merged BOM row leaves its held MOs out of the spread (`HELD_ROOM` in `lib/domain/groupSpread.ts`): the pieces go on, and a correction comes off, the other MOs only, and a row whose every MO is on hold does not open.
The chain guard refuses the same for every other write (`checkOutputChain` in `lib/server/outputGuard.ts`): whatever would leave more on a held order than the ledger holds now.
An admin's correction on the Daily log that only lowers a figure, deletes a row or moves its date still goes through.
Delivered is held like every other stage: its cell does not open on an order on hold.
A release also lifts the hold of an order closed since (`setOrderHold`), so no order stays locked.
A floor record must name its MO (`recordOutput`), and the Daily log adds no transformer row by hand (`addHandover` takes panels only), so no new MO-less output appears.
An MO or a code clicked on any other screen opens here, searched for it; the Trace opens from this sheet's own links only (see [Navigation](../navigation.md)).
Every number is click-through-traceable (`/trace`) to handover rows.
The trace (`components/TraceView.tsx`) counts **sets and items, never pieces added up across items**: one bar (what is traced, the search, refresh, back, the details toggle), a strip of figures in sets (Ordered · Complete · Delivered · Remaining, and Open issues when there are any), then **Progress** — a row an item and a cell a stage (Fab · Weld · Shot blast · Paint · Delivered) with a first **Sets** row: the sets through each stage, per order the least among the items it needs (`setsThrough`, `stageSets`).
Under it the records show one at a time from an icon switch — Ledger, Material, Plan orders — and a link that names one (`#material`) opens on it.
The details beside them are the order's own (BOM, SOI, KVA, rating, plan months, family), a code's orders with their complete sets, and the open issues and remarks when there are any.
The panels' trace (`components/LvTraceView.tsx`) has the same bar and strip, in panels, and one row of the panels through each stage.
Under it, the trace's **Material** shows the order's (or the code's) material by the figures per order (`TraceMoMaterial`, `partMaterialRows`): one row a part and code — the BOM's quantity for a unit as last read, the figure set now ("mixed" when the code's orders differ), the units of the recorded closings with it, what they took and that against the BOM — a chip a part with its units closed of planned, and **Material window** opening the 🧱 window to read.
Under that, only when the earlier nesting sheet carries the order, **Nesting sheet** shows the order's (or the code's) lines of the nesting sheet — the MATERIAL tab's columns as the person keeps them, with what they add up to and **Open in Material** — by its MO, its code under its SOI, or its SOI on a code no order of it carries (`traceMaterialMatch`).
The panels' trace has no Material: the LV panels consume as their BOM says and keep no material sheet.
Only for whoever may open the MATERIAL tab.
No ETA, Complete or Left columns — forecasting every order made the sheet heavy.
The sheet (both lines) opens on open orders: closed ones are sent only when **Status** is Closed or All (the table adds `?closed=1`), since they pile up month after month.
Recording on a MERGED BOM row fills its MOs **one at a time**: the first order is closed to its own chain limit before the second is touched, then the third — never spread evenly — and a correction comes back off the LAST MOs first.
The cell says which MOs the number will land on, in fill order, **before** it is saved; the preview and the write are the same functions (`lib/domain/groupSpread.ts`), so they cannot disagree.
Nobody closes the delivered orders in bulk: the Close N delivered button is gone from both trackers and from the assistant.
## The plan's week (both lines)

Each order carries the week of its month the plan puts it in (the monthly sheet's WEEK column — see Plan import). The monthly Plan Tracker's bar has a **Week** filter on both lines, offered once any order carries a week: a single week takes the orders planned in it **and** those spread over a range covering it (`WEEK 1-3` shows under Week 1, 2 and 3), a label such as `DEC` matches itself, and **No week** the orders with none (`planWeekMatches`, shared with the assistant's `get_tracker_summary` filter `week`). The LV sheet also shows a **Week** column (folded with Product and SEC Item behind Required's arrow); a merged BOM row lists its orders' weeks. The transformers keep their day-by-day weekly plan (the Weekly view) beside it.

## Drawing & nesting (per BOM, both lines)

A BOM's drawing and nesting are marked on the Plan Tracker — the transformers' monthly sheet and the LV sheet — once for every MO of the BOM (`lib/domain/bomPrep.ts`).
The marks run in order: **Not ready → Drawing ready (DWG, amber) → Drawing & nesting ready (DWG+NEST, green)**; nesting is never marked without its drawing, and a step back is a mark like any other.
The tag sits beside the BOM (the merged BOM row, or a lone MO's row); a click — or **Drawing & nesting…** in a row's right-click menu — opens the BOM's popup: what is ready now, a new mark with **the day it was ready** (not after today) and an optional note, and the **history**: every mark, the newest first, with who marked it and when.
Every mark is a new row of `BomPrepEvent`, never changed or deleted; the BOM's state is its newest row.
Marking needs **Drawing & nesting — mark** (`tracker.prep`) on the transformers and **LV drawing & nesting — mark** (`lv.prep`) on the panels; anyone signed in reads the tags and the history. Without the key, a BOM with no mark shows no tag.
The sheets' **Drawing** filter shows the orders whose BOM is Not ready, Drawing only, Drawing & nesting, or Nesting not ready.
The tag is read only on the weekly view, on **Floor → Fabrication** and on **Floor → LV Punching** — the first stage, where the cutting waits on the nesting.

## Editing an order (Edit order — the one place)

**An order's own data is changed in one place, on both lines: Edit order** (`components/OrderEditModal.tsx`) — from a row's right-click menu on the monthly sheet, the panels' sheet and the weekly view, from a click on its Required quantity or a spec cell, and from the pencil on the Orders Registry.
It holds the MO, BOM, SOI, customer, FG code, **Required qty** and urgent; a transformer's kVA, rating, colour, fins, CRC size and SFM and **which components it needs**; a panel's product, SEC item, colour and OSP encloser; the remarks; and the **Closed on Odoo** quantities (per component on a transformer, one figure on a panel order — feature 7).
Nothing of it is typed in place on the sheets any more: the Required cell, the spec cells, a BOM group's spec and Fins total, the Required components popup, the panels' "Change required quantity" and the registry's row editor all lead here.

**Each part is open by its own key** (`lib/server/orderEditRights.ts`): an admin every field, the MO included, with the Required quantity and the specs; the line's order-quantity key (`tracker.qty` / `lv.qty`) the Required quantity, and on a transformer its specs; `tracker.components` which components it needs; the line's Close-out key (`closeout.edit` / `lv.closeout`) the Closed quantities — these two follow the account's ticks, an admin's too. A part the account may not change is shown greyed and keeps what the order holds, whatever the form sent.
A Required quantity below what is already recorded is asked first (`lowerQtyWarning`), a negative or fractional one refused; a spec can be put on every MO of the BOM in the same save (Fins stays each MO's own).
**History** in the popup's foot opens the order's history — who changed what, when, the old value and the new — and every Closed quantity typed here is a row of its own in it and on the Daily log.
The order is read fresh when the popup opens (`getOrderForEdit`) and the save (`editOrder` in `app/orders/actions.ts`) writes only what differs, only on the row as it was read: someone else's save in between wins, and this one is told. The Closed quantities are written in the same transaction and taken back with it.
**A new MO renames the order**, asked first: every record filed under the old MO moves with it in the same transaction — its Daily log rows, weekly plans, worklist lines, returns, notes, nesting and cut records, reminders, 🧱 material, the Closed column's baseline and the Closing rows kept for it (`lib/server/orderRename.ts`).
The rename is refused, nothing written, when anything is already filed under the new MO, and the popup names what holds it; the ERP's own numbers (a Closing row's MO#, a material line's MO) are not touched.
The order's History follows its own row by its id, so its changes from before the rename stay in it.
A monthly sheet re-imported with the old MO adds it back as a new order.

An order is closed and reopened by hand, from an order's or a BOM's right-click menu (Close order, Reopen) — nothing closes an order by itself.
The **Status** cell holds no button: it reads Open or Closed (a merged row, how many are still open), and Open says in its tooltip to right-click the row to close it (`StatusCell` in `components/TrackerColumns.tsx`).
A merged row's cell records exactly the figure it shows (the same eligible orders, the same capped totals), and an order whose quantity was lowered below what is already recorded is refused with a message instead of being written around.
An order that closed by itself before (`MasterOrder.autoClosedAt`, `autoCloseOff`) keeps the stamp; closing or reopening it by hand clears both.
A lower total typed on the Paint cell of an LV panel made in one piece — or on a merged BOM row's — is taken off the order's own painting records, newest first (`recordDelta` in `app/lv/actions.ts`, `takeBackRecorded` as the transformers').
On an order made part by part the correction is written as its own row, as on every other stage.
The grid is coloured by COMPONENT, not by stage: all four of an item's stage columns wear one wash, so twenty-four numbers read as six components instead of one field.
The hues are ordered to separate NEIGHBOURING components best (every adjacent pair ≥ 8 ΔE OKLab in both themes; non-adjacent ones never touch).
Colour is never the only cue — the item's header spans its columns and a strong divider closes each block, which is what carries the grouping where green and orange converge under colour blindness.
The orders read in the FILL ORDER (`lib/domain/sheetOrder.ts`), the order a total typed on a BOM's merged row fills its MOs in: first the MO the weekly plans promised earliest (its first delivery date in any weekly plan;
MOs no weekly plan promises come after), then the monthly plan sheet's own order (`MasterOrder.sheetMonth` / `sheetRow`, set by the monthly import) — the oldest plan month first, a carried MO keeping its row in the month that first listed it — then the sheet's rows.
On the Plan Tracker a BOM's merged row fills what the newest weekly plan still asks of each MO first, in that order, and only then the rest up to each MO's room (`spreadWeekFirst`) — pieces past the week count on the monthly plan and fill the MOs' next weekly plan.
Each weekly row also shows the monthly plan beside it:
**Month req** (the orders' quantity — on a project's row every order its month's plan lists) and **Left** at the measured stage, over the whole order.
A closed order counts in Month req and leaves nothing in Left, whatever its stages recorded.
Recording more on ONE transformer MO while an MO ahead of it in that order still has room is refused with the MOs ahead (`aheadInFillOrder`, `RecordResult.outOfOrder`) until the person confirms (`useFillOrderGuard`) — on the machine cards and the tracker's cells — and the Daily log row then carries a note naming what it jumped over.
Daily log rows of a BOM with no MO (the Daily log's form has no MO field) count on no order: the tracker lists the BOMs carrying them since their open orders came in (read-only there), and "Spread over its MOs" — on the Daily log, and the assistant's (`spreadLooseBomOutput`, `lib/domain/looseOutput.ts`) — puts them on the open MOs in the fill order within each MO's chain room — splitting a row when it must, never touching tank rows.
Four spec columns ride along, all four **typed by the planner (in Edit order) and never imported**, so a re-import of the monthly plan can't blank or overwrite what the planner wrote:
**Color** (RAL), **CRC** and **SFM** beside KVA, and **Fins** immediately before the Core Frame — it is a component welded onto the tank, not a spec, and it carries its own rose down the whole column (the one hue the stage tints, the status pills and the brand green leave free) so the eye finds it without counting across.
Click a cell to open the order's Edit order, where it is typed (a merged BOM row's cells only read — open one of its MOs).
A merged BOM row shows a spec only when its MOs agree on it, "…" when they differ.
All four export with the rest.
**Delivered (Dlvd) is recorded on Floor → Delivered** (`/worklist/delivered`, the transformers' alone) behind `tracker.delivered`: its lines are what each component finished — its painting, the core frame's shot blast — and was not handed on yet, recorded as a Daily log row like any other stage; the tracker's Dlvd column only reads. The panels' sheet has no Delivered column; their Delivered rows already recorded stay on the Daily log, the 3D Floor and the trace.
An admin edits, re-dates or deletes a Delivered row on the Daily log.
The chain guard is unchanged: Delivered never passes the finish (painting, shot blast for a core frame, the panels' painting) and the order's quantity.
The Delivered rows once entered from the transfer notes (`source` "mtr") stay as ordinary rows; where they stand ahead of the finish, the chain guard refuses only a change that widens it — Delivered raised or the finish lowered (`widensDeliveryLead` in `lib/server/outputGuard.ts`) — and the finish is recorded after it as usual.
An account that held the older Delivered key holds `tracker.delivered` now (`LEGACY`).

**The Close-out column** shows, per order and component, how much is closed on the ERP — the rows ticked Done on the Closing page or typed in Edit order (feature 7) — against the order's quantity, on the transformers' monthly sheet, the panels' sheet and the weekly plan.
It sits after the making stages and before Delivered, in plum (`.closeout-col`), full when everything is closed (`.closeout-full`).
Only the orders planned from October 2026 on are counted exactly (`isCloseoutExactOrder`, `CLOSEOUT_EXACT_FROM`); an older order reads "—".
A merged row shows the sum over its counted MOs, and the Dept filter has a close-out pick that narrows the sheet to it.
On the monthly sheet the cell links to the Closing page searched for the MO (what of it still waits), for an account that sees the page.
The column is switched off like a screen, each line apart (`TRACKER_CLOSEOUT_TAB`, `TRACKER_LV_CLOSEOUT_TAB`).
On the tracker each component reads Fab · Weld · SHB · Paint · **Dlvd**: made, then moved.

**An empty sheet offers its first step** (both lines): with no order at all, a button to the monthly import on the Orders Registry, for an admin (`PageLink` in `components/PageLink.tsx` leaves itself out for an account that cannot open the page);
with every order closed, a line pointing at **Status**; with filters hiding every row, **Clear the filters**.

**Two people recording at once never count twice** (`lockOrder`, `lockOrders`, `recheckChainLocked` in `lib/server/outputGuard.ts`, tested).
Every ledger row a person writes — a tracker cell, a merged BOM row, a worklist or machine card, the Daily log, the BOM's loose output put on its orders — waits on its order's lock inside its transaction, on both lines.
Under the lock the totals the change was measured from are read again and the chain is judged again: a cell whose total moved meanwhile saves nothing and says so, with the figure it reads now.
A merged row holds every member order, always in the same order, reads them again and spreads the change over what they hold then; it saves nothing when the group's total moved or the pieces no longer fit.

**Read a photo** (the bar's camera button, on the transformers' sheet and the LV panels' alike, `components/PhotoOutputReader.tsx`) records departments' production sheets from photos: up to eight photos at once, shrunk in the browser, each read as a sheet of its own (side by side) by the AI on **Claude Opus** (`PHOTO_READ_MODEL`, `app/api/ai/read-output/route.ts`, `?line=LV` for the panels) against the line's open orders, and nothing is recorded by the read itself.
The popup shows the photo beside the rows; a click opens it large inside the app (`components/PhotoViewer.tsx`): turned a quarter at a time, zoomed with the wheel towards the pointer, the buttons or two fingers, dragged when zoomed, stepped through when there are several.
Each sheet's rows sit under its own header, where its **department** (the panels' **stage**) and its **day** are set once for all of them — so one upload can carry several departments' sheets (`sheetDept`); the day opens on the sheet's own date when the AI reads one, the department on the one most of its rows name, and a photo the AI could not read says why in its header while the others stand.
Each row's **MO / BOM** is what the AI read, as it read it, coloured by how it matches (`resolvePhotoTarget`, `photoMatch` in `lib/domain/photoOutput.ts`, tested): **green** an open MO or BOM read clearly, **yellow** matched but hard to read, **red** nothing open — typed over (with the open codes suggested) to correct it; a typed code counts as sure.
The row also takes its component (transformers) and its pieces; a row can be removed or added by hand.
Save records each row on its own, on the picked day, behind the department's (stage's) own key (`savePhotoOutput`, `source` "photo", the Daily log's note saying it was read from a photo):
a row naming an **MO** goes on that order — on the transformers through the Floor's write (`recordOutput`: the hold, the chain, the order's lock, and the fill order asked about first — **Record it anyway** ticks past it);
a row naming a **BOM** is spread over the BOM's open orders exactly as the merged row spreads them — on the transformers the **weekly plans' MOs first, the oldest week first**, in the fill order, then the rest up to each MO's room (`recordGroupOutput` with `source` "photo"), on the panels down the plan sheet, each to its own room (`recordLvPhotoOutput`) — the orders on hold left out, refused whole when the pieces do not fit.
A refused row keeps its reason while the others stand.
The button shows for whoever records one of the line's departments (stages) and may use the AI assistant; the read is checked against the assistant's caps and counted on the person like a question (`AiUsage`, "📷 Production photo read").

**A file is never counted twice** (the daily report's Excel and a sheet's photo, both lines; `lib/domain/importGuard.ts`, `lib/server/importFiles.ts`, tested):
Every file saved from is kept by the SHA-256 of its bytes with who saved from it, when, what as and how many lines (`ImportFile`; a photo is hashed in the browser before it is shrunk).
A file picked again says so at the top of the popup — who saved from it and when — before anything is saved (`components/ImportGuardNote.tsx`).
A line only brings its day's total up to the report's figure: what the Daily log already holds on that day for the line's order (or BOM), item and stage is taken off first, whether it came from a file or was typed on the Floor — so the same report saved twice adds nothing, the same figures in another file add nothing, and a report half saved is finished from the same file.
The row says what the day already holds, and the Save button counts only the lines that add something.
The figure is judged again inside the write, under the order's lock (`assertDayHolds`): two people saving the same report at once add once, and the other is told someone recorded meanwhile.
**Add on top instead** counts the pieces again on purpose; on a file already saved from it is an admin's alone, and the row kept says so (`ImportFile.again`, the Daily log's note).
A report's attendance lines replace the department's day, so on a file already saved from they start left out.

## Meter boxes on the plant's Daily Production Report

The plant's Daily Production Report lists a meter box's parts (SM and DM: box assy, main doors, bottom cover, inner top and bottom doors, hinge cover, glass holder, insulation cover, accessories, top plate; the CT meter box's assemblies) against seven stages: **Punching · Laser GF Cutting · Laser Blanking / Coil Cutting · Pressing · Bending · Welding · Painting**.
The app keeps its own stages and the report's quantities are recorded through them as usual:
- **Punching, Laser GF Cutting and Laser Blanking / Coil Cutting** are the cutting of the part: recorded on Floor → LV Punching.
- **Pressing** is recorded on Floor → LV Punching, on the Box assy's and the Bottom cover assy's press lines; every other part is hatched in the tracker's Press column.
- **Bending** and **Painting** are recorded on Floor → LV Bending and Floor → LV Painting.
- **Welding** has no stage on the LV line (dropped in migration `20261118120000_drop_lv_welding`).
