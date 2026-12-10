# Material

**Material** (`/material`, `components/MaterialLogClient.tsx`, `getMaterialLog`) — every quantity recorded with the material it took (the closings recorded before, and the entries typed by hand before them):
**Entries** lists them newest first — when, the MO, its BOM and SOI, the part, the units, then one row a code — what the units took in all and per unit against the BOM's per unit and the % off it — and who closed it on which part MO, the first 150 drawn and the rest on **Show more** (all of them when printed) — searchable and filtered by source, part, period and person.
**Source** opens on *Closed*; *Typed by hand (before)* shows the entries made before the figures per order, kept as history (removed ones on request), and with **Material — remove an entry** (`material.remove`) a mistaken one is removed there — a closing never is.
A row's 🧱 opens the order's window.
**On the engine (10-12):** the orders an entry, the 🧱 window and the Plan Tracker's 🧱 marks read are the Plan Tracker's transformer orders (the tracking engine's TX plan; the order registry is empty since 09-12): their BOM and SOI, the **Plan** each component asks (Required less what is bought in) and the units **Cut** of it to date — the Plan Tracker's Fab column, beside the quantities closed. A figure set on an MO the Plan Tracker does not hold is refused.
**Both lines:** the LV panels and meter boxes have no material entries (they consume as their BOM says); the page says so.
**By material** adds the entries shown up code by code against the BOM (`materialTotals`: what the lines with a BOM figure used against it, and the lines off the BOM).
Export and print follow the filters.
The old **nesting project tracker** — the planner's Nesting Project Tracker sheet, filed month by month, exactly its columns:
BOM Ref · Quantity of Units · Part Code · Part Name · Codes · Material · Thickness · Sheet Size · Sheets in BOM for one Unit / for Job · Actual Nesting for one Unit / for Job · Difference · Notes.
The sheet is the tab's **only source**: nothing is typed, edited or deleted on the tab (nor by the assistant) — uploading the sheet again is how a line changes, its figures replacing what the line held (a blank note aside), and "upload and remove the rows no longer in the file" (confirmed first) drops every line the file no longer carries, those typed in by hand before included.
The tab is the **transformers' only**: the LV panels consume as their BOM says, so there is no panels' sheet, no line switch and no LV material key (`lv.material` is gone).
**The sheet is no longer uploaded** (Nov 2026): the tab keeps the lines the earlier uploads recorded and their History, with no upload, no Parent MO look-up and no `material.edit` key (the assistant's MATERIAL import and parent look-up went with them).
The panels' old lines, uploads and their history were removed (`20261104170000_drop_lv_material`).
The sheets nested **for the job** are computed on import as the sheet's own **Actual Nesting for one Unit × Quantity of Units**, not read from its "for Job" column: that column is a figure somebody left behind — change the job size and it keeps the old answer (one row of the tracker says 17.6 sheets where 90 units at 0.568 a unit is 51.1).
A sheet with no per-unit rate still falls back to its job column, and the import says how many rows were stale.
A **Batch** column splits one MO × part nested in runs on different material (Batch 1 on 5 mm, Batch 2 on 6 mm): each batch its own lines, the runs end to end — Fabrication may cut them added up; a line with no batch covers every piece.
Import the sheet (re-importing adds new lines and updates changed ones; the same BOM's tank and top-cover lines stay apart), filter by **Plan month** — the monthly plan the line's order is in on the Plan Tracker, found by its MO, else its **Parent MO** — the order the line's part MO was made under, as the earlier uploads recorded it (no longer looked up) — else its SOI and BOM together, else its SOI (a line with neither MO nor SOI goes by its BOM; "Not in a plan" lists the lines none finds — a mistyped MO or SOI is never guessed at through the BOM).
And by part, material, thickness, sheet size, status (nested / not nested / over BOM / within BOM) or a search across BOM, SOI, part, code and note.
A strip above the table adds up what is shown (orders, BOM vs actual for the job, actual weight, the difference and the lines over their BOM), and the Total row follows the filter.
**Actual for job** is the nesting the sheet plans.
The sheet files the transformer's MO (PF01/…) in its MO column, never the part's.
The arrows on the band over the headers fold a run of columns (Order, Job, Part, Sheet, Per unit, For the job) and open it again, kept on each person's account, as on the Plan Tracker.
**History** (only for whoever holds "Material — history & earlier sheets", `material.history`) lists every upload that changed a figure, with who uploaded it, when, and how many lines it added, changed and removed.
An upload that changes nothing (the same sheet again, or only rows moved) is not kept.
The file is kept as it was uploaded and can be downloaded again (the same bytes are stored once).
For each line the upload touched it shows each figure before → after, or what an added or removed line carried.
You can search by MO, BOM, part, material or person (`MaterialImport` / `MaterialRevision`, `lib/domain/materialHistory.ts`).
A line that only moved in the sheet is not counted as a change.
The assistant reads the same history (`get_material_history`), for that right's holders only.
