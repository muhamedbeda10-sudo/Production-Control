# The screens' looks are data, changed through the API with no release

**Partly superseded by ADR 0137 (24-12):** a table's look is kept in Hadi's own store on the account; the table views and colour limits below are gone.

Beda (15-12, #875, part of the redesign #859): like the reports (ADR 0107), how a table opens and when a share turns red / amber / green change through the API, not a release. One store `ViewSetting` (key -> JSON, audited, readable by `ai_reader`): `table:<id>` = a table's opening sort and column filters and its **saved views**; `colours` = the progress colour limits (under `low` red, from `high` green). One checker, `lib/domain/viewSettings.ts` (the catalogue `VIEW_TABLES` names each table and the columns its `useSheet` sorts and filters by; `tests/viewSettings.test.ts` holds them equal), runs on every write and read; a row it refuses is left out and the table opens plain. The app shell reads the store once a request (`lib/server/viewSettings.ts`) and hands it down (`components/ViewSettings.tsx`): `useSheet(rows, cols, id)` opens with the view, `TableFrame` offers the saved views as one **View** pick beside the page's actions, and `progressTone` is the one rule the rings, the trackers' achievement, the Summary's progress and a report meter with no tone of its own colour by.

A table's column order and hidden columns stay the account's own layout (the one a column head's drag keeps, `lib/domain/columnOrder.ts`); the API sets it on the account too. Cards: `get_view_settings`, `propose_table_view`, `propose_colour_limits`, `propose_table_layout`; right `views.define`, the owner only.

## Considered Options
- Column order as data for every table: each hand-drawn table would have to draw its columns from a list (about 30 tables rebuilt); the existing per-account layout already moves and hides any table's columns, so the API writes that instead.
- Engine limits (at risk in 3 working days, stuck after 2 recorded days) as data: they are rules of the figures (a RULE change with its ADR and number lock), not looks; out of this store.
