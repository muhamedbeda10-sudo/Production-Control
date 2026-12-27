# Layout

- `lib/domain/*` — pure, unit-tested ports (no I/O).
  `*.test.ts` alongside.
- `lib/server/*` — Prisma-backed data access feeding the pure functions (`server-only`).
  `lib/db.ts` is the one database client: it names who makes each write to an audited table, for the audit log the database keeps (see [Audit log](features/15-audit-log.md)).
  `data.ts` holds the request-cached loads of the weekly plans and the settings: the first caller in a request pays for the query, every later one shares the rows.
- Heavy browser code loads on demand: the charts (`components/LazyCharts.tsx`) and the Excel writer, ExcelJS (only when an Export is pressed — the assistant's answer tables) stay out of every page's first load;
  a page opens through `opened` (`components/pages/opened.tsx`), whole when it is ready within 200 ms (docs/performance.md, 7).
- `app/*` — pages + server actions.
  `components/pages/*` — each page's parts, built on `hadi-ui`; `components/*` — what is no page's own (the paper, the charts, the downloads).
- **A table's columns** (order, hidden, widths, saved views) are Hadi's own, kept on the account under `new:` keys (`components/pages/keptStore.ts`, `lib/domain/userPrefs.ts`); the API reads and sets them (`get_table_looks`, `propose_table_look`).
- `scripts/*` — the server clock, the owner account and the engine's lock script.
