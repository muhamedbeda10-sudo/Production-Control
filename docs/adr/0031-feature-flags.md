# Feature flags: a FeatureFlag row per registered key, off → owner → chosen accounts → everyone

Beda, 10-12 (#290, Standard 13 of the 10-12 review). A part of the app that goes out step by step, and a lasting switch the plant keeps, is a **feature flag**: a `FeatureFlag` row (`key`, `state` = `off | owner | users | all`, `userIds`, `note`), set by the owner on Admin → Feature flags and audited like any other table (Change history names who and why). A key is read only when it is registered in `lib/domain/flags.ts` with its issue and its kind: a **rollout** carries the day it must be gone by (`tests/flags.test.ts` fails once that day has passed, until the flag is taken out and its code kept or dropped); a **switch** has no end day. The server asks `flag(user, key)` (`lib/server/flags.ts`, the rows read once per request); the layout hands the client every flag resolved for the account (`useFlag`), only to hide what is off; the server decides again on every write. No row = off. The owner is in from `owner` up.

The first key is `aiImports`, which was `AI_IMPORTS=1` on the server: the migration stores it on for everyone, as production ran. `Settings.machinePlanning`, a switch nothing reads, goes in a later migration once no running image selects it.

## Considered Options

- Environment variables (the old `AI_IMPORTS`): rejected; a change needs a redeploy, it cannot be on for one account first, and it leaves no trace of who turned it.
- A hosted flag service: rejected; one factory, one owner, and the app already has audited tables and an owner-only admin.
- A column per switch on `Settings` (as `machinePlanning` was): rejected; nothing says why it exists or when it goes, so dead switches stay (`machinePlanning` was read by nothing).
