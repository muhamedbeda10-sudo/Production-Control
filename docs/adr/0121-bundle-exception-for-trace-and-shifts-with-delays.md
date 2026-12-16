# /trace and /shifts become bundle exceptions with the Delays record

Beda, 16-12 (#1006: "a record of its own, apart from the reports"). The Delays record adds:
- a Log view (one more entry in the nav model that every page loads);
- an MO's delay history on Trace (the shared row table, its filters and the delay-note form).

`next build` + `scripts/bundle-budget.mjs` on the branch measure:

| Route | Now | Budget | Baseline (11 days old) |
|---|---|---|---|
| /trace | 250.9 kB gzip | 250 kB | 223.4 |
| /shifts | 250.1 kB gzip | 250 kB | 247 |

Most of the growth since the baseline came from earlier merges into `dev`. Nothing runs the budget on `dev`, so those merges were never measured. On /shifts, this change adds the nav entry only. No engine code reaches a client chunk (the same script checks it). Both figures are taken as exceptions as they stand. The rule stays: an exception may only shrink, and a later raise needs its own ADR (docs/performance.md 5).

## Considered Options

- **Load Trace's delay block in its own chunk** (`next/dynamic` from the server page): measured 251.7 kB. The loader cost more than it saved, so it was rejected.
- **A plain server-drawn table on Trace:** rejected. Every table sorts and filters from its heads, and a note is typed from the same rows.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build` (`npm run check:premerge`), which reads the baseline this ADR re-took._
