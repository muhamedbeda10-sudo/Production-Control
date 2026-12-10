# Validation and errors

1. Every server action validates its input before it touches data; never trust a field because the screen checks it.
2. Every server action is `export const x = action(schema, access, fn, what)` (`lib/server/action.ts`, ADR 0035): a zod schema from `lib/schemas/` parses its input (an object or a form's `FormData`), `access` is the matrix's `{ can }` (or `"owner"` / `"admin"` / `{ perm }` / `"signedIn"` / `"public"`), and it answers `Result<T> = { ok: true, data } | { ok: false, error, code, fields? }` (`lib/domain/result.ts`). A refusal written for the person is a `UserError` thrown in `fn` (with its code); a refusal that carries what the screen shows beside its sentence (a plan file's issues, Read papers' flags) is `return refuse(error, detail)`, answered as `{ ok: false, error, code, detail }`; anything else becomes one sentence through `userMessage` (`lib/server/errors.ts`). A route answers with `routeResult()`.
3. Never return `null` for "refused"; never throw to the client.
4. One sentence for the person, the full error to the server log; fixed texts for auth (`NOT_SIGNED_IN`), forbidden, stale, conflict (`SAVE_UNCONFIRMED` in `components/ui.tsx`); the codes: `auth`, `forbidden`, `invalid`, `stale`, `conflict`, `error`.
5. The driver's or Prisma's own words and the database host never reach a screen.
6. The UI shows an action's refusal with `<FormError>` (`components/primitives.tsx`, `role="alert"`); a field the refusal names gets `aria-invalid` (`fieldError`, `lib/domain/result.ts`). A form's save runs through `useAction` (`components/FormAction.tsx`) and shows what it left with `ActionNote` (both in `components/FormAction.tsx`): a success as a note, a refusal as the `FormError`.
7. A field a form may leave out (an unticked box, a section the form has not) is read with `z.preprocess` (`formText`, `formList`, `formTick` in `lib/schemas/common.ts`), never `z.unknown().transform`: zod refuses a missing key before a transform runs.

## Enforced by

- `tests/errors.test.ts`, `tests/serverAction.test.ts` (the wrapper, ADR 0035).
- `tests/guards/actions.test.ts`: a ratchet; each `"use server"` file's count of exports not built by `action()` may only go down; none is left (`tests/guards/baseline/actions.json` is empty), so a new hand-written export fails.
