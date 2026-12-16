# /shifts bundle exception re-taken for the one Excel theme

Beda, 16-12 (#1103): every Excel file the app writes takes one theme (his reference file), and the report screens' tables follow it. The browser's Excel button code (`lib/domain/sheetStyle.ts`, `lib/excel/workbook.ts`) now reads the theme from `lib/domain/excelTheme.ts` (no imports, so the reports' code stays out of the browser), and `components/TableAlign` reads a cell's `data-kind`.

`next build` + `scripts/bundle-budget.mjs`: /shifts 250.8 kB gzip against its 250.7 kB limit (master before the change: 250.6). Every other route stays inside its budget. The exception is re-taken at 250.8; the rule stays: an exception may only shrink, and a later raise needs its own ADR (docs/performance.md 5).

## Considered Options

- **Keep the green theme's colours typed again in `sheetStyle.ts`:** rejected, a second copy of the theme.
- **Import the report look module in the browser:** measured larger (250.9 kB), it pulls the product lines' module in.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build`, which reads the baseline this ADR re-took._
