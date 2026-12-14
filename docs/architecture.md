# Where logic lives

One rule, one place; screens only show. Each layer imports only the layers below it.

| Layer | Holds | May import |
| --- | --- | --- |
| `lib/tracking/engine` | every figure, status, due, delay, placement, attendance count | itself only, and the pure rules moved to `lib/domain/rules/` (which import nothing: `meterBoxPieces.ts`, #276; `calendar.ts`, the one epoch and month names, #287; `nextUnit.ts`, the parts that hold the next unit back and the pieces short, #404; `cancelledOrder.ts`, a quantity of 0 cancels an order, ADR 0081) |
| `lib/domain` | pure rules and registries: `dates.ts`, `lines.ts`, `meterBox.ts`, `permissions.ts`, `access.ts`, `format.ts`, `fieldNames.ts`, `mo.ts`, `terms.ts` | `lib/domain` only; never `lib/server`, Prisma or the engine |
| `lib/tracking` (feeds) | reshape `out.result` for one screen; sums and filters only | the engine (by name), `lib/domain` |
| `lib/schemas` | the zod schemas of the server actions' inputs (ADR 0035) | `lib/domain`, `lib/tracking` (its pure checks and types), zod |
| `lib/server` | database (`lib/db.ts`), files, guards, locks, transactions; `action()` builds every server action | everything above |
| `app`, `components` | display and input | server actions, feeds, `lib/domain`; never Prisma, `lib/db` or engine values (engine types are fine) |

## Rules

1. A figure is read from `out.result` by name; never from `logIJ`, `det`, `PLAN` or a cell position.
2. New arithmetic goes into the engine (RULE PR + ADR + re-taken lock, ADR 0003), never into a feed or a screen.
3. Stored tables are read through the column maps of `lib/tracking/engine/inputs/tables.ts` only.
4. A line is a `PRODUCT_LINES` entry (`lib/domain/lines.ts`); no new `"TR" | "LV"` unions, no TX/TR mapping by hand.
5. Every write path checks the same field with the same check (`lib/tracking/intake.ts`).
6. Every `TrackRow` reader counts through `COUNTED` / `fromRows` (`lib/tracking/inputs.ts`).
7. A change to the layers or to a rule's home starts with an ADR (`docs/adr/`).

## Today and next

- One home each (#287): dates and the factory clock `lib/domain/dates.ts` (on `rules/calendar.ts`), figures `format.ts`, MOs `mo.ts`, stage words `terms.ts`, a stored cell's text `lib/tracking/cells.ts`, a stored table's columns `engine/inputs/tables.ts`. The access matrix `access.ts` (#272, ADR 0034) is in; the entry points move onto it in batches.
- About 15 rules are still worked out outside the engine (#277, #295); the Weekly view's Balance reads the engine's `weeklyBalance` since #628 phase 2.

## Enforced by

- `eslint.config.mjs`: layer boundaries as warnings (`@typescript-eslint/no-restricted-imports`); a `"use client"` file importing an engine value is an error.
- `tests/guards/architecture.test.ts` (`engine-run-in-client-bundle`): no client file reaches the engine's entry or core through `lib/` (docs/performance.md 3).
- `tests/guards/architecture.test.ts`: a ratchet; each file's count of an old pattern may only go down.
- `tests/trackRowReaders.test.ts`, the number, screen and Excel locks (ADR 0003).
