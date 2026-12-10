# Feature flags

1. A risky change ships behind a **rollout** flag registered in `lib/domain/flags.ts` with its issue and a `removeBy` date (<= 30 days).
2. States off -> owner -> users -> all, switched on Admin → Feature flags (the owner's) without a deploy; every switch audited (Change history names who and the note).
3. Read with `flag(user, key)` on the server (`lib/server/flags.ts`, once per request); a client part hides itself with `useFlag(key)` and the server decides again. The engine and the locks are never flagged.
4. At "all" for 7 days: remove the rollout flag and the old path in one PR.
5. Flags are not permissions: permissions say who may and live for years; a rollout flag says who sees the new version and dies within 30 days.
6. A lasting on/off the plant keeps is a **switch** flag (no `removeBy`), never a new environment variable: `aiImports` ("AI reads files") replaced `AI_IMPORTS=1` (ADR 0031).

## Enforced by

- `tests/flags.test.ts`: fails on a rollout past its `removeBy`, on a flag with no issue, and on a flag a migration stores that is not registered (#290).
