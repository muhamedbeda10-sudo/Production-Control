# The bundle baseline re-taken for /log and /shifts when dev met master's #688 (15-12 release)

Beda, 15-12 ("انشر", thread "Release dev to the factory"). `dev` took its first-load JS baseline (`tests/guards/baseline/bundleBudget.json`) with #783 (one Dashboard, #782); the Reports preview (#786, #787) merged after it, and #688 (Plans share the workspace toolbar, its search box in the planner bar) went straight into `master` beside them. Each side passed alone (master: /log 249.8, /shifts 253.2 kB gzip); merged in the release branch the shared layout grows about 0.3 kB (`/` 202.0 → 202.3) and two routes pass their limit by 0.6 kB: /log 250.6 (over the 250 kB budget, so it becomes an exception) and /shifts 253.8 (an exception at 253.2). No engine code reaches a client chunk (checked by the same script). These two figures are re-taken as they stand on the release build; every other route keeps its figure, and the rule stays: an exception may only shrink, and a later raise needs its own ADR (docs/performance.md 5).

## Considered Options

- Trim the growth back first: rejected for these 0.6 kB in a release, as in ADR 0037; the shared layout (about 202 kB) is where a real saving is, in its own PR.
- Hold the release until a trim lands: rejected; the growth is the reviewed code of the four PRs.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build` (`npm run check:premerge`), which reads the baseline this ADR re-took._
