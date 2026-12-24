<!-- The release PR (dev -> master, after Beda's "انشر"); work lands on dev straight, no PR per issue. -->
Issues in this release: #

## What / why

## Lines
TR / LV / MB each handled, or why a line has nothing here (ADR 0026):

## Checklist
- [ ] Tests with a real factory case; number / screen locks green (a RULE PR: locks re-taken + its ADR)
- [ ] Checks pass: `tsc`, lint, build, the tests of the changed area (the planner suite when `planner/` changed); the number lock + W50 before / after only when the engine or a calculation changed
- [ ] Each piece reviewed on `dev` by a reader who did not build it (Hadi, station 8); what no review saw yet is read here; findings fixed on `dev`
- [ ] UI: every changed view looked at, a wide screen and a phone, light and dark; kit components only (`docs/design-system.md`)
- [ ] Logic in its one place (`docs/architecture.md`); figures from the engine's result by name
- [ ] Access: every new action goes through `requireCan` as the guards ask (`docs/permissions.md`); no per-user permission or filtering work (Beda is the only user)
- [ ] Audit: every new write audited (`docs/audit-log.md`); recorded rows voided, never deleted (ADR 0007)
- [ ] Glossary terms (`docs/naming.md`); figures through `lib/domain/format.ts` (`docs/formatting.md`); errors as `docs/errors.md`
- [ ] AI tools and guides updated; a new table GRANTed to `ai_reader` or listed private
- [ ] Migration expand / contract; a destructive one marked `-- approved-destructive: #<issue>` + a backup note on the deploy issue
- [ ] `CHANGELOG.md` Unreleased; an ADR only if an architecture decision (or an engine rule) changed; `GLOSSARY.md` only for a new term; `CLAUDE.md` updated
