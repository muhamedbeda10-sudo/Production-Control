# The bundle baseline re-taken once on dev after the parallel merges of 10-12

Beda, 10-12 (card in the group 9 thread). The first-load JS baseline (`tests/guards/baseline/bundleBudget.json`, #291) was taken on #291's branch before #287 (registries), #288 (one server action shape) and #289 (audit reason and line on Change history) merged into `dev` beside it. Merged together they left three routes 0.6 kB over their recorded figure (/log 260.5 → 261.1, /orders 263.6 → 264.2, /tracker 310.8 → 311.4 kB gzip), all three already exceptions over the 250 / 300 kB budget. No engine code or schema library reached a client chunk (checked); the growth is the reviewed code of those PRs. These three figures are re-taken as they stand on `dev` `dda28ae`; every other route keeps its figure, and the rule stays: an exception may only shrink, and a later raise needs its own ADR (docs/performance.md 5).

## Considered Options

- Trim the growth back first: rejected for these 0.6 kB; the shared layout (about 218 kB) is where a real saving is, in its own PR.
- Leave `dev` failing the check: rejected; every later merge would carry a failure that is not its own.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build` (`npm run check:premerge`), which reads the baseline this ADR re-took._
