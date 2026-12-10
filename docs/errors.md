# Validation and errors

1. Every server action validates its input before it touches data; never trust a field because the screen checks it.
2. Today: `UserError` and `userMessage` (`lib/server/errors.ts`) turn anything unexpected into one sentence. Target: every action is `action(schema, access, fn)` with a zod schema and returns `Result<T> = { ok: true, data } | { ok: false, error, code, fields? }` (#288).
3. Never return `null` for "refused"; never throw to the client.
4. One sentence for the person, the full error to the server log; fixed texts for auth, forbidden, stale, conflict (`SAVE_UNCONFIRMED` in `components/ui.tsx`).
5. The driver's or Prisma's own words and the database host never reach a screen.
6. The UI shows an error with `role="alert"`; a field's error sits beside the field with `aria-invalid`.

## Enforced by

- `tests/errors.test.ts`; target: a ratchet that every `"use server"` export is built by `action()` (#288).
