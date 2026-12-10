# Feature flags

1. A risky change ships behind a flag registered in `lib/domain/flags.ts` with its issue and a `removeBy` date (<= 30 days).
2. States off -> owner -> users -> all, switched in Admin without a deploy; every switch audited.
3. Read with `flag(user, key)` on the server; the engine and the locks are never flagged.
4. At "all" for 7 days: remove the flag and the old path in one PR.
5. Flags are not permissions: permissions say who may and live for years; flags say who sees the new version and die within 30 days.
6. Today: environment variables only (`AI_IMPORTS`); the FeatureFlag table comes with #290.

## Enforced by

- Target: `tests/flags.test.ts` fails on a flag past its `removeBy` (#290).
