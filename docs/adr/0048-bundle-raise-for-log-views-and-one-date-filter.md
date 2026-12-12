# The bundle baseline raised for the Log's views and the one date filter

Beda, 12-12 (thread "Show part-level records and machine output", #453-#456). Two asks of his grow first-load JS on routes that were already exceptions over the 250 kB budget (`tests/guards/baseline/bundleBudget.json`, ADR 0037):

- The Log became a page with three views in the menu (Recorded, Machine output, MTR; #454, #456): the shared layout carries the two new entries and one icon, about 0.9 kB gzip on every route (`/` 216.4 → 217.3 kB). That moves the exceptions that only follow the layout: /admin/history 253.6, /ai 309.8, /closeout 256.4, /dashboards/closeout 251.3, /inbox 297.7, /orders 261.4, /shifts 268.9 kB.
- The Log takes the one date filter (`DateSlicer`, quick picks + drag bar, #455) in place of its day box: /log 257.3 → 261.3 kB.

No engine code reaches a client chunk (checked by the same script). These figures are re-taken as they stood on this change's build; every other route keeps its figure, and the rule stays: an exception may only shrink, a later raise needs its own ADR (docs/performance.md 5).

## Considered Options

- Load the timeline panel of `DateSlicer` only when opened (next/dynamic): saves about 1 kB on the date routes but not the layout's 0.9 kB, and adds a fetch on the first open of every filter. Left for a layout-wide trim in its own PR.
- Drop the menu entries and link the views from the Log only: rejected; every screen is reached from the menu (CLAUDE.md, Look).

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build` (`npm run check:premerge`), which reads the baseline this ADR re-took._
