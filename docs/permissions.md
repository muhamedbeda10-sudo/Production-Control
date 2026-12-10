# Permissions

1. Every server action and API route checks access first: `requirePerm(key)` or `guardTab(path, line)` (`lib/server/auth.ts`); papers through `lib/server/paperRights.ts`. Target: one `can(user, action, line)` / `requireCan` in `lib/domain/access.ts` over one matrix screen x key x lines (#272).
2. An action = the screen it lives on + its key + the lines it applies to (TR, LV, MB).
3. Every write needs the screen it lives on; every key is tickable in Admin (`lib/domain/permissions.ts`, `lib/domain/accessAreas.ts`).
4. Not signed in -> 401; not allowed -> 403; the same JSON `{ error, code }`.
5. AI tools declare the screen they read; a hidden screen or line closes the tool (`lib/domain/aiScreen.ts`).
6. Files (papers, notes) follow the action that shows them (`app/uploads`, `paperRights.ts`).
7. New accounts start with no screens; MB rights start empty (ADR 0009, ADR 0026).

## Enforced by

- Today: `tests/auth.test.ts`, `tests/uploadsAccess.test.ts`, `lib/domain/permissions.test.ts`.
- Target: `tests/accessGuard.test.ts` (every action and route calls it), `tests/permKeys.test.ts` (#272).
