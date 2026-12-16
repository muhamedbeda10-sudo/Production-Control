# /log takes a bundle exception for the Log worked as in Excel

Beda, 16-12 (#931): the Log's rows are worked as in Excel (picking rows, the right-click menu, cells edited in place, the bulk fix and the review strip). `next build` + `scripts/bundle-budget.mjs` measures /log at 250.2 kB gzip first-load JS (baseline 246.3), 0.2 kB over the 250 kB budget. The figure is taken as the route's exception (it may only shrink, docs/performance.md 5), as ADR 0109 did for the same route.

## Considered Options

- Trim the Log first: rejected for 0.2 kB; the new code is the screen's own (no library added) and a real saving is in moving the Fix popup to a lazy chunk, in its own PR.
- Load the row menu and the bulk fix lazily now: rejected for this PR; the popup is the heavier part and it is one change on its own.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build`, which reads the baseline this ADR re-took._
