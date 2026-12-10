Closes #

## What / why

## Lines
TR / LV / MB each handled, or why a line has nothing here (ADR 0026):

## Checklist
- [ ] Tests with a real factory case; number / screen / Excel locks green (a RULE PR: locks re-taken + its ADR)
- [ ] `npm run check:premerge` passes (types, lint, tests, guards, engine budget, AI evaluations; the planner suites when `planner/` changed)
- [ ] `/code-review`, then `/simplify`
- [ ] UI: screenshots desktop + phone, light + dark; `a11y-enforcer`; kit components only (`docs/design-system.md`)
- [ ] Logic in its one place (`docs/architecture.md`); figures from the engine's result by name
- [ ] Permissions: every new action checks access (`docs/permissions.md`); new keys tickable in Admin
- [ ] Audit: every new write audited (`docs/audit-log.md`); recorded rows voided, never deleted (ADR 0007)
- [ ] Glossary terms (`docs/naming.md`); figures through `lib/domain/format.ts` (`docs/formatting.md`); errors as `docs/errors.md`
- [ ] AI tools and guides updated; a new table GRANTed to `ai_reader` or listed private
- [ ] Migration expand / contract; a destructive one marked `-- approved-destructive: #<issue>` + a backup note on the deploy issue
- [ ] Feature flag (`docs/feature-flags.md`), or "none needed"
- [ ] `CHANGELOG.md` Unreleased; an ADR if a rule or the architecture changed; `CLAUDE.md` updated
