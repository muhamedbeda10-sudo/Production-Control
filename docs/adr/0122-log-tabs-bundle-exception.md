# /log and /shifts take a bundle exception for the one Log

Beda, 16-12 (#1003): the Log is one menu entry with the tabs Production | Attendance | Stops (`components/LogTabs.tsx`: counts, the paper's own counts, Ctrl / Shift + ← →, the missing papers line), the extra work inside the production rows with a Counted? and a Paper column, a "Day reviewed" button, one search over every column on each tab. `next build` + `scripts/bundle-budget.mjs` measures /log at 252.0 kB and /shifts at 251.3 kB (with the Log › Delays view of #1006 merged) gzip first-load JS, over the 250 kB budget. The figures are taken as the routes' exceptions (they may only shrink, docs/performance.md 5), as ADR 0117, ADR 0109 and ADR 0121 did for the same routes.

## Considered Options

- The tabs as one client page switching without a server round trip: rejected; Attendance and Stops keep their own pages and bundles (the attendance typing and the stops' form stay where they are), and the tab row is a row of links.
- Load the tab row lazily: rejected; it is the first row a person reads and would draw late.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build`, which reads the baseline this ADR re-took._

## Re-taken 16-12 (the paper's own rows on every tab)

Beda 16-12: with a paper open, each tab counts and adds that paper's rows (an attendance row added to the paper, a stop added to it), the attendance strip above the production rows left. /shifts measures 252.6 kB (the add row and the open paper shared with the tab row); /log 252.4 kB, below its figure. The /shifts figure is taken as its exception on the same terms.
