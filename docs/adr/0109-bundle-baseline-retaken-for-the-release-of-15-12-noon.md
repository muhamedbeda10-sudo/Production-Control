# The bundle baseline re-taken for /log and /shifts at the 15-12 noon release

Beda, 15-12 ("انشر", thread "Release dev to the factory"). On the release pin (dev `9ed733d`: #799, #801, #803, #807, #809, #811) `next build` + `scripts/bundle-budget.mjs` finds two routes past their limits: /log 250.2 kB gzip (baseline 249.8, over the 250 kB budget, so it becomes an exception) and /shifts 253.3 kB (an exception at 252.7 + 0.5 noise). Both routes grew by a few hundred bytes with the release's PRs while the shared layout shrank (`/` 202.0 → 201.7). No engine code reaches a client chunk (checked by the same script). These two figures are re-taken as they stand on the release build; every other route keeps its figure, and the rule stays: an exception may only shrink, and a later raise needs its own ADR (docs/performance.md 5).

## Considered Options

- Trim the growth back first: rejected for 0.4-0.6 kB in a release, as in ADR 0037 and ADR 0103; a real saving is in the Log's shared views, in its own PR.
- Hold the release until a trim lands: rejected; the growth is the reviewed code of the release's PRs.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build` (`npm run check:premerge`), which reads the baseline this ADR re-took._
