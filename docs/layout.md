# Layout

- `lib/domain/*` — pure, unit-tested ports (no I/O).
  `*.test.ts` alongside.
- `lib/server/*` — Prisma-backed data access feeding the pure functions (`server-only`).
  `lib/db.ts` is the one database client: it names who makes each write to an audited table, for the audit log the database keeps (see [Audit log](features/15-audit-log.md)).
  `loads.ts` holds the request-cached loads of the tables every screen reads (orders registry, schedules, the daily log, holidays, plans, settings): the first caller in a request pays for the query, every later one shares the rows.
- Heavy browser code loads on demand: the charts (`components/LazyCharts.tsx`) and SheetJS (only when an Export is pressed — the Floor's worklists and the assistant's answer tables) stay out of every page's first load;
  `app/loading.tsx` paints a skeleton the instant a tab is clicked while the page streams in.
  three.js loads only on the 3D Floor (`components/Floor3D.tsx`, through `next/dynamic`, no SSR; `components/webgl.ts` stays clear of three.js; `components/floorScene.ts` builds the 3D floor's plant and pieces, `components/floorMovers.ts` what moves in it, both fetched with its scene).
- `app/*` — pages + server actions.
  `components/*` — shared UI + client widgets.
  A large screen keeps its own pieces in files beside it: the Plan Tracker's stage-cell keyboard (`TrackerCellNav.tsx`), held plan quantities (`TrackerPendingQty.tsx`) and what both lines' sheets share (`TrackerColumns.tsx`); the chat's disc, order chip and attachment (`ChatParts.tsx`).
  A form field's label over its control is `Field` in `components/primitives.tsx`.
  Figures per item that are also the list's filter are `ItemCards` / `ItemCard` in `components/ItemCards.tsx` — a Floor page's pieces waiting per component.
- **Column order, every table** (`components/ColumnOrder.tsx`, `components/columnOrderEngine.ts`, `lib/domain/columnOrder.ts`): drag a column head sideways to move the column, or right-click (hold, on a phone) a head for Move left / right / to the start / to the end and Reset column order;
  Ctrl+Shift+← → on a focused head.
  The order is kept per page and table on the person's account, one `UserPref` a table (`tables:order:<page>|<columns>`).
  The tables know nothing of it: their cells are moved after React draws them, each cell's place in React's own order remembered, so added or redrawn rows land in the chosen order before paint and every cell stays under its own head.
  A move that would split a merged cell (a band, a Total spanning the labels) is refused, a pinned `.stick` column stays put, and a table opts out with `data-no-reorder` (the charts' zoom frame and the efficiency heatmap do).
  Export files keep the table's own column order.
- **Hidden columns, every table** (the same three files): a right-click on any column's head opens its menu, whose **Choose columns…** lists every column with a tick (there is no columns button on the head — it sat on the enlarge button); the menu also has Hide column and Show for each hidden one;
  Ctrl / Shift + click picks several heads to hide together.
  A hidden column's cells wear `data-col-hidden` (`display: none`), so the others take its room; a merged cell hides only once all its columns are.
  A column hidden stays hidden in every shape of its table on the page (another department picked on the Plan Tracker, a component folded), and Show brings it back in all of them: `hiddenFor` and `spreadHidden` in `lib/domain/columnOrder.ts`.
  A head under a band names its column with `data-col` (`CF:Delivered`, `TC:Cut`), so a column keeps its name whatever columns sit beside it; a layout saved under the heads' text is renamed once (`renameColumns`).
  Pinned columns always show and one column always stays.
  Kept in the same `UserPref` as the order (`{ o: order, h: hidden }`).
- `components/DataTable.tsx` `TableFrame` — the box every table sits in: it scrolls inside its own frame with the header pinned (a share of the window, or down to its foot for the page's last table — `components/TableFill`; a Plan Tracker pins its view to the window and its table takes all the view has left — `.view-pinned` in `app/globals.css`), so the page itself stays short.
  The button in the frame's top corner enlarges the table to fill the window (`dt-max-on`: under the popups and menus, over the page and its bar); Esc or the button again puts it back.
  A popup's table and a table of a few fixed rows (`enlarge={false}`) have no button.
- **The Cascade, every table whose rows open into rows under them** (`casc-head`, `casc-row`, `casc-end` in `app/globals.css`): the Plan Trackers' BOMs (TR and LV, monthly and weekly), the Material sheet's SOIs, a Floor line's orders, Physical stock's groups and a consumable's limits look the same.
  The head row is tinted apart and bold; opened (`is-open`), a frame in the brand colour runs round the head and every row under it, those rows tinted, so where a group starts and ends reads at a glance.
  A row under a head starts with a `CornerDownRight` mark where it has no code of its own to show.
  The frame is the rows' own borders, so it holds on paper and on a row turned into a card; an order opened into its parts is framed again inside it (`row-frame`, `part-row`).
  A new grouped table takes these classes, not a frame or tint of its own.
- `scripts/*` — seed + validation/diagnostic scripts.
  `reference/*` — original VBA + workbook.
