# One access matrix: an action is a screen + a key + lines, `can(who, action, line)` everywhere

#272 (Standard 5 of the 10-12 review). Access was checked eleven ways: `requirePerm`, `hasPerm`, `canSeePath`, `seesMaterial`, `mayRecordPapers`, `canTypeAtt`, a tool's `tabs`, … each entry point picking its own mix, so a write could pass on its key alone with its screen hidden, and the assistant could read what the screens hid. Now every server action, route and assistant tool asks one question: `can(who, action, line)` in `lib/domain/access.ts`. An **action** is the screen it lives on (or a rule of sight where one screen cannot say it, as the material's: its tab or the 🧱), the key it needs (one key, or one per line) and the lines it applies to (TR, LV, MB). `who` is the account's hidden screens and the keys it holds (`lib/server/access.ts` `whoOf`); `requireCan(action, line)` is the gate a server action or a route starts with (401 `auth` / 403 `forbidden`, a fixed sentence each, `{ error, code }` from a route), `userCan` shows or hides a button, and a tool declares `access: action` (closed when its place is not seen; an approved card is checked again). docs/permissions.md shows the matrix, written from the code (`npm run access:doc`, a test keeps it equal).

Existing entry points move onto it in batches; `tests/guards/access.test.ts` counts per file the old gates and the entry points off the matrix, and either may only go down, so a new entry point starts on it. The first batch: the 🧱's actions, the drawing & nesting mark, Read papers' rights and reading route, the papers kept, and the assistant's material and production-report tools.

## Considered Options

- Keep the gates and add a lint rule: rejected; a rule cannot see that two gates mean the same right, nor a write missing its screen.
- Roles (supervisor, clerk, …) instead of keys: rejected; the owner ticks each account (no roles, `lib/domain/accessAreas.ts`), and the matrix reads those ticks as they are.
- The matrix in `lib/server`: rejected; it is a pure rule (the screens hide their buttons by it too), so it lives in `lib/domain` with the tabs and the keys it reads.

## Addendum (#392, Beda 11-12): routes only the planner calls

A route the planner calls server to server has no person signed in, so the people matrix cannot apply. It is gated by the planner's shared key (`planningKeyOk`, `lib/server/planningKey.ts`: `X-Planning-Key` = `PLANNING_SHARED_KEY`, constant-time), and `tests/guards/access.test.ts` counts that as a gate of its own for a route under `app/api/planning/` only. Such a route serves the planner only, reads only, and is never reached through a browser (the `/planning` proxy never forwards a browser's `X-Planning-Key`). Beda approved this 11-12 for `GET /api/planning/order-parts` (Free nesting from orders); the planner's older routes (`actuals`, `machines`, `weekly-plan`) already worked this way and left the baseline with it.
