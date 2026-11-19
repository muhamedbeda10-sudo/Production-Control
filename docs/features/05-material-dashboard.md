# Material dashboard

**Material dashboard** (`/dashboards/material`, the Material place of the Dashboards tab) — steel in sheets and tonnes on the current material sheet (**Now**), answering three questions: what the BOM needs, what the nesting took, and how much of it the data covers.
It has no period: the sheet is read whole, an MO nested last month just as nested today (an older link's `?view=`, `?from=`, `?to=`, `?all=` or `?days=` is read and ignored).
Filters in the address: material, thickness, size, part, MO, SOI.
The tiles:
BOM planned t (units × BOM sheets per unit × one sheet's weight), nested t, nesting variance t (nested − BOM on the SAME nested lines only) and weighted utilization (by nested tonnes of the lines whose utilization is known).
A sheet's weight is the sheet's own, else size × thickness × density, else unknown — counted in sheets, never as zero.
A **Data coverage** strip says the lines with a known weight and the nested tonnes with a known utilization, and which sheet copies were read: one copy of each MO — the living sheet, else the newest month that carries it — so an older month's MOs stay in and no MO counts twice.
What needs a look (lines with no weight, rate or utilization, the worst overrun) opens from the **Needs a look** button in the bar, as a popup.
Then actual nesting vs BOM by part, the BOM planned by thickness / material / size, the MOs most over their BOM, and the detail by MO and part, whose totals equal the tiles.
Every tile and bar opens the rows behind it and keeps the choices; every chart folds out its numbers as a table; the Excel comes from the assistant (`make_excel` → `material_dashboard`), and `get_material_dashboard` gives it the same figures.
The dashboard counts no consumption: the machines' sheets are on the Floor, the store's count in Material → Physical.
Transformers only: the LV panels consume as their BOM says and keep no material sheet, so the page has no line switch.
