# Testing

1. Every calculation rule has an ADR and a test titled "ADR NNNN: <rule>" on the real fixture (`lib/tracking/engine/rules.test.ts`).
2. A rule test covers TR, LV and MB, or says `// line n/a: why`.
3. A refactor keeps the locks green (number, screen; ADR 0003); a bug fix lands with a test that failed before it.
4. Tests sit beside the code (`*.test.ts`) or in `tests/`; a guard over the whole codebase sits in `tests/guards/`.
5. A test that needs the database uses `TRACKING_TEST_DATABASE_URL` and skips without it; never the server's database. The release check (`ci.yml`) gives it a throwaway PostgreSQL and fails when it is missing (`tests/guards/dbTests.test.ts`, ADR 0133). The files named `tests/*Db.test.ts` share that one database and empty its tables first, so `vitest.config.mts` runs them one at a time (project "db"); a new one keeps the name.
6. Before a merge: the light checks in `CLAUDE.md` (How work is done): types, lint, build and the tests of the changed area; the locks when the engine or a calculation changed. `npm run check:premerge` is the full run, for a release.

## Guards (ratchets)

A ratchet stores today's count per file in `tests/guards/baseline/<name>.json` and fails when a count rises or a new file brings the old pattern. When you lower a count, the test lowers the baseline in your working tree: commit it. In CI (`CI=true`) a baseline that is higher than the code fails, so it is never left loose.

## Enforced by

- `tests/guards/adrCoverage.test.ts`: every ADR that states a rule is named by a test, or sits in the baseline (which may only shrink); every planner `test_*.py` has a `def test_*` (or `Test*` class) pytest collects, so no check sits only in a script's `main()` (#350).
